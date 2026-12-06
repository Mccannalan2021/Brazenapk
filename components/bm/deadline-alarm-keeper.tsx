import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useQuery } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { coupleSettingsKey, loadCoupleSettings } from "~/lib/bm/couple-experience";

function isQuiet(now: Date, start: string, end: string) {
  const parse = (v: string) => {
    const [h, m] = v.split(":").map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
  };
  const a = parse(start), b = parse(end);
  if (a < 0 || b < 0 || a === b) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  return a < b ? t >= a && t < b : t >= a || t < b;
}

export function DeadlineAlarmKeeper() {
  const bm = useBM();
  const tasks = useData("currentTasks");
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const [refreshTick, setRefreshTick] = useState(0);
  const queue = useRef(Promise.resolve());
  const settings = useQuery({
    queryKey: coupleSettingsKey(rid, uid),
    enabled: !!uid && !!rid,
    queryFn: () => loadCoupleSettings(rid, uid),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setRefreshTick((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!uid || !rid || !tasks.ready || settings.data === undefined) return;
    const raw = settings.data;
    const prefs = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
    let alive = true;
    queue.current = queue.current.then(async () => {
      try {
        if (!alive) return;
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        if (!alive) return;
        const existingDeadlineNotices = scheduled.filter((n) => (n.content.data as Record<string, unknown> | undefined)?.kind === "deadline_warning");
        if (prefs?.deadlineWarningsEnabled === false) {
          await Promise.all(existingDeadlineNotices.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
          return;
        }
        const warnings = Array.isArray(prefs?.deadlineWarnings)
          ? prefs.deadlineWarnings.filter((n): n is number => typeof n === "number" && n >= 0 && n <= 1440)
          : [180, 120, 60, 0];
        const start = typeof prefs?.quietStart === "string" ? prefs.quietStart : "22:00";
        const end = typeof prefs?.quietEnd === "string" ? prefs.quietEnd : "07:00";

        if (Platform.OS === "android") {
          await Notifications.setNotificationChannelAsync("deadline-alerts", {
            name: "Deadline alarms",
            importance: Notifications.AndroidImportance.MAX,
            sound: "default",
            vibrationPattern: [0, 700, 250, 700],
            enableVibrate: true,
          });
        }
        const granted = (await Notifications.getPermissionsAsync()).status === "granted";
        if (!granted || !alive) return;
        const keys = new Set(existingDeadlineNotices.flatMap((n) => {
          const d = n.content.data as Record<string, unknown> | undefined;
          return d?.kind === "deadline_warning" ? [String(d.key)] : [];
        }));
        const habits = new Map(tasks.habits.map((h) => [h.id, h]));
        const desiredKeys = new Set<string>();
        for (const occurrence of tasks.occurrences) {
          const habit = habits.get(occurrence.habit_id);
          if (!habit || !habit.deadline_enabled || occurrence.completed_at || (occurrence.assigned_to && occurrence.assigned_to !== uid)) continue;
          const due = new Date(occurrence.due_at).getTime();
          if (!Number.isFinite(due)) continue;
          for (const minutes of warnings) {
            const fireAt = due - minutes * 60_000;
            if (fireAt <= Date.now()) continue;
            if (isQuiet(new Date(fireAt), start, end)) continue;
            const key = occurrence.id + ":" + due + ":" + minutes;
            desiredKeys.add(key);
            if (keys.has(key)) continue;
            if (!alive) return;
            await Notifications.scheduleNotificationAsync({
              content: {
                title: minutes === 0 ? "Deadline reached" : "Deadline approaching",
                body: minutes === 0 ? "A task deadline has arrived." : `A task is due in ${minutes / 60} hour${minutes === 60 ? "" : "s"}.`,
                sound: "default",
                data: { kind: "deadline_warning", key, occurrenceId: occurrence.id, minutesBefore: minutes, url: "/tasks" },
              },
              trigger: Platform.OS === "android"
                ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt), channelId: "deadline-alerts" }
                : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt) },
            });
          }
        }
        if (!alive) return;
        await Promise.all(existingDeadlineNotices.filter((n) => {
          const data = n.content.data as Record<string, unknown> | undefined;
          return !desiredKeys.has(String(data?.key ?? ""));
        }).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
      } catch {
        // Reminders are best-effort; the task list remains available if OS permissions are off.
      }
    });
    return () => { alive = false; };
  }, [uid, rid, tasks.ready, tasks.habits, tasks.occurrences, settings.data, refreshTick]);

  return null;
}
