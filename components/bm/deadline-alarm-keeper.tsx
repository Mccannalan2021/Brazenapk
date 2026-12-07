import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { loadCoupleSettings } from "~/lib/bm/couple-experience";
import { penanceState } from "~/lib/bm/submissions";
import { authStorage } from "~/lib/bm/storage";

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
  const tasks = useData("tasks");
  const penances = useData("penance", "records");
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setRefreshTick((value) => value + 1), 60_000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setRefreshTick((value) => value + 1);
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  useEffect(() => {
    if (Platform.OS === "web" || !bm.ready || (uid && !bm.loaded)) return;
    let alive = true;
    void (async () => {
      try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        if (!alive) return;
        const isDeadlineNotice = (n: (typeof scheduled)[number]) => {
          const data = n.content.data as Record<string, unknown> | undefined;
          return data?.kind === "deadline_warning" || data?.kind === "deadline_overdue_alarm";
        };
        if (!uid || !rid) {
          await Promise.all(scheduled.filter(isDeadlineNotice).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
          return;
        }
        const isCurrentContext = (n: (typeof scheduled)[number]) => {
          const data = n.content.data as Record<string, unknown> | undefined;
          return data?.relationshipId === rid && data?.userId === uid;
        };
        const staleNotices = scheduled.filter((n) => isDeadlineNotice(n) && !isCurrentContext(n));
        await Promise.all(staleNotices.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
        if (!alive || !tasks.ready || !penances.ready) return;
        const prefs = await loadCoupleSettings(rid, uid) as Record<string, unknown> | null;
        if (!alive) return;
        const alarmStateKey = "bm-deadline-overdue:" + rid + ":" + uid;
        const existingDeadlineNotices = scheduled.filter((n) => {
          const data = n.content.data as Record<string, unknown> | undefined;
          return data?.kind === "deadline_warning" && isCurrentContext(n);
        });
        const existingOverdueAlarms = scheduled.filter((n) => {
          const data = n.content.data as Record<string, unknown> | undefined;
          return data?.kind === "deadline_overdue_alarm" && isCurrentContext(n);
        });
        if (prefs?.deadlineWarningsEnabled === false) {
          await Promise.all([...existingDeadlineNotices, ...existingOverdueAlarms].map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
          await authStorage.removeItem(alarmStateKey);
          return;
        }
        const warnings = Array.isArray(prefs?.deadlineWarnings)
          ? (prefs!.deadlineWarnings as unknown[]).filter((n): n is number => typeof n === "number" && n >= 0 && n <= 1440)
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
        if (!alive) return;
        if (!granted) {
          await Promise.all([...existingDeadlineNotices, ...existingOverdueAlarms].map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
          await authStorage.removeItem(alarmStateKey);
          return;
        }
        const keys = new Set(existingDeadlineNotices.flatMap((n) => {
          const d = n.content.data as Record<string, unknown> | undefined;
          return d?.kind === "deadline_warning" ? [String(d.key)] : [];
        }));
        const habits = new Map(tasks.habits.map((h) => [h.id, h]));
        const wifeId = bm.relationship?.members?.find((m) => m.role === "wife")?.user_id ?? "";
        const husbandId = bm.relationship?.members?.find((m) => m.role === "husband")?.user_id ?? "";
        const desiredKeys = new Set<string>();
        const overdueKeys = new Set(existingOverdueAlarms.flatMap((n) => {
          const d = n.content.data as Record<string, unknown> | undefined;
          return d?.kind === "deadline_overdue_alarm" ? [String(d.key)] : [];
        }));
        let persistedOverdueKeys = new Set<string>();
        try {
          const saved = await authStorage.getItem(alarmStateKey);
          if (!alive) return;
          const parsed: unknown = saved ? JSON.parse(saved) : [];
          if (Array.isArray(parsed)) persistedOverdueKeys = new Set(parsed.filter((x): x is string => typeof x === "string"));
        } catch { persistedOverdueKeys = new Set(); }
        for (const key of overdueKeys) persistedOverdueKeys.add(key);
        const desiredOverdueKeys = new Set<string>();
        for (const occurrence of tasks.occurrences) {
          if (!alive) return;
          const habit = habits.get(occurrence.habit_id);
          if (!habit || !habit.deadline_enabled || occurrence.completed_at || (occurrence.assigned_to && occurrence.assigned_to !== uid)) continue;
          const due = new Date(occurrence.due_at).getTime();
          if (!Number.isFinite(due)) continue;
          if (due <= Date.now()) {
            const overdueKey = occurrence.id + ":" + due;
            desiredOverdueKeys.add(overdueKey);
            if (!persistedOverdueKeys.has(overdueKey)) {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: "Deadline passed",
                  body: "An assigned deadline has passed. Open BrazenAPK to review its status.",
                  sound: "default",
                  data: { kind: "deadline_overdue_alarm", key: overdueKey, occurrenceId: occurrence.id, relationshipId: rid, userId: uid, url: "/tasks" },
                },
                trigger: null,
              });
              persistedOverdueKeys.add(overdueKey);
            }
          }
          for (const minutes of warnings) {
            const fireAt = due - minutes * 60_000;
            if (fireAt <= Date.now()) continue;
            if (isQuiet(new Date(fireAt), start, end)) continue;
            const key = occurrence.id + ":" + due + ":" + minutes;
            desiredKeys.add(key);
            if (keys.has(key)) continue;
            await Notifications.scheduleNotificationAsync({
              content: {
                title: minutes === 0 ? "Deadline reached" : "Deadline approaching",
                body: minutes === 0 ? "A task deadline has arrived." : `A task is due in ${minutes / 60} hour${minutes === 60 ? "" : "s"}.`,
                sound: "default",
                data: { kind: "deadline_warning", key, occurrenceId: occurrence.id, minutesBefore: minutes, relationshipId: rid, userId: uid, url: "/tasks" },
              },
              trigger: Platform.OS === "android"
                ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt), channelId: "deadline-alerts" }
                : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt) },
            });
          }
        }

        // Penance alerts follow the same due-time schedule. Payment alone is not enough:
        // the husband's latest verdict must be accepted before the penance is considered clear.
        if (uid === wifeId) {
          for (const punishment of penances.punishments) {
            if (!alive) return;
            if (!punishment.active || punishment.assigned_to !== uid || !punishment.due_at) continue;
            const completed = penances.completions.some((row) => row.punishment_id === punishment.id);
            const state = penanceState(penances.notes, punishment.id, completed, { wifeId, husbandId }).state;
            if (state === "accepted") continue;
            const due = new Date(punishment.due_at).getTime();
            if (!Number.isFinite(due)) continue;
            if (due <= Date.now()) {
              const overdueKey = "penance:" + punishment.id + ":" + due;
              desiredOverdueKeys.add(overdueKey);
              if (!persistedOverdueKeys.has(overdueKey)) {
                await Notifications.scheduleNotificationAsync({
                  content: {
                    title: "Penance deadline passed",
                    body: "An assigned deadline has passed and is awaiting completion or approval.",
                    sound: "default",
                    data: { kind: "deadline_overdue_alarm", key: overdueKey, punishmentId: punishment.id, relationshipId: rid, userId: uid, url: "/punishments" },
                  },
                  trigger: null,
                });
                persistedOverdueKeys.add(overdueKey);
              }
            }
            for (const minutes of warnings) {
              const fireAt = due - minutes * 60_000;
              if (fireAt <= Date.now()) continue;
              if (isQuiet(new Date(fireAt), start, end)) continue;
              const key = "penance:" + punishment.id + ":" + due + ":" + minutes;
              desiredKeys.add(key);
              if (keys.has(key)) continue;
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: minutes === 0 ? "Penance deadline reached" : "Penance deadline approaching",
                  body: minutes === 0 ? "A penance deadline has arrived." : "An agreed penance deadline is approaching.",
                  sound: "default",
                  data: { kind: "deadline_warning", key, punishmentId: punishment.id, minutesBefore: minutes, relationshipId: rid, userId: uid, url: "/punishments" },
                },
                trigger: Platform.OS === "android"
                  ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt), channelId: "deadline-alerts" }
                  : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt) },
              });
            }
          }
        }
        if (!alive) return;
        persistedOverdueKeys = new Set([...persistedOverdueKeys].filter((key) => desiredOverdueKeys.has(key)));
        await authStorage.setItem(alarmStateKey, JSON.stringify([...persistedOverdueKeys]));
        await Promise.all([
          ...existingDeadlineNotices.filter((n) => {
            const data = n.content.data as Record<string, unknown> | undefined;
            return !desiredKeys.has(String(data?.key ?? ""));
          }),
          ...existingOverdueAlarms.filter((n) => {
            const data = n.content.data as Record<string, unknown> | undefined;
            return !desiredOverdueKeys.has(String(data?.key ?? ""));
          }),
        ].map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
      } catch {
        // Reminders are best-effort; the task list remains available if OS permissions are off.
      }
    })();
    return () => { alive = false; };
  }, [uid, rid, bm.ready, bm.loaded, tasks.ready, tasks.habits, tasks.occurrences, penances.ready, penances.punishments, penances.completions, penances.notes, bm.relationship?.members, refreshTick]);

  return null;
}
