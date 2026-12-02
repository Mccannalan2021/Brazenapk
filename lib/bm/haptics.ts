import { Platform } from "react-native";

/**
 * A light buzz on phones (never on the web). expo-haptics is loaded on first use, so a phone
 * build made before it was added simply stays still instead of failing to open the screen.
 */
type Haptics = typeof import("expo-haptics");
let haptics: Haptics | null | undefined;
const load = (): Haptics | null => {
  if (haptics !== undefined) return haptics;
  try {
    haptics = require("expo-haptics") as Haptics;
  } catch {
    haptics = null;
  }
  return haptics;
};

/** "tap": a light touch (a heart, a ribbon). "success": a little celebration (a match, a crown). */
export function buzz(kind: "tap" | "success" = "tap") {
  if (Platform.OS === "web") return;
  const h = load();
  if (!h) return;
  try {
    const done =
      kind === "success"
        ? h.notificationAsync(h.NotificationFeedbackType.Success)
        : h.impactAsync(h.ImpactFeedbackStyle.Light);
    void done.catch(() => undefined);
  } catch {
    // No vibration motor or no native module: stay still.
  }
}
