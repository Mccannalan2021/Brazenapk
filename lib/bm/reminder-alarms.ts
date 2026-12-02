import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { authStorage } from "./storage";
import { type DailyReminder, validTime } from "./reminders";
import { dayKey } from "./calendar";
import { R } from "./routes";

/**
 * Phone alarms for daily reminders: local notifications scheduled on this device only (no server).
 * Opt-in per device (`bm-reminder-alarms`). Every sync cancels our earlier ones (identifier prefix
 * `bm-reminder-`) and reschedules the user's active, timed reminders. Text stays discreet.
 */
export const alarmsSupported = Platform.OS !== "web" && Device.isDevice;
const KEY = "bm-reminder-alarms";
const PREFIX = "bm-reminder-";

export async function alarmsOn() {
  if (!alarmsSupported) return false;
  return (await authStorage.getItem(KEY).catch(() => null)) === "on";
}

/** Turn alarms on (asks permission) or off (cancels everything we scheduled). */
export async function setAlarms(on: boolean, reminders: DailyReminder[]) {
  if (!alarmsSupported) return;
  if (on) {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted")
      throw new Error(
        "Notifications are off for Scott.AI. Turn them on in your phone’s Settings, then try again.",
      );
    await authStorage.setItem(KEY, "on");
    await syncAlarms(reminders);
  } else {
    await authStorage.removeItem(KEY);
    await cancelOurs();
  }
}

async function cancelOurs() {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all
      .filter((n) => n.identifier.startsWith(PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/** Reschedule from the current list. Silent no-op unless alarms are on and permitted. */
export async function syncAlarms(reminders: DailyReminder[]) {
  if (!(await alarmsOn())) return;
  if ((await Notifications.getPermissionsAsync()).status !== "granted") return;
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("reminders", {
      name: "Daily reminders",
      importance: Notifications.AndroidImportance.HIGH,
    });
  await cancelOurs();
  const today = dayKey(new Date());
  let n = 0;
  for (const r of reminders) {
    if (r.status !== "active" || !validTime(r.time)) continue;
    const [hour, minute] = r.time.split(":").map(Number);
    const content = {
      title: "A little reminder",
      body: r.title,
      data: { url: R.reminders },
    };
    const channelId = "reminders";
    const schedule = (trigger: Notifications.NotificationTriggerInput) =>
      Notifications.scheduleNotificationAsync({
        identifier: PREFIX + n++,
        content,
        trigger,
      });
    if (r.repeat === "once") {
      if (r.date !== today) continue;
      const at = new Date();
      at.setHours(hour, minute, 0, 0);
      if (at.getTime() <= Date.now()) continue;
      await schedule({ type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId });
    } else if (r.repeat === "daily") {
      await schedule({
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
        channelId,
      });
    } else {
      // Expo weekdays: 1 = Sunday … 7 = Saturday.
      const days = r.repeat === "weekdays" ? [2, 3, 4, 5, 6] : [1, 7];
      for (const weekday of days)
        await schedule({
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday,
          hour,
          minute,
          channelId,
        });
    }
  }
}
