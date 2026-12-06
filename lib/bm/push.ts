import { useEffect } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router, type Href } from "expo-router";
import { assertResult, saveOwnProfile, supabase } from "./client";
import { isAppLink } from "./routes";

/**
 * Phone push for the inbox (Supabase Backend: bm_register_push_token / bm_unregister_push_token and the
 * send-push Edge Function). The backend pushes every unread inbox item while the account's
 * bm_profiles.push_notifications is on, discreetly: "You have a private update.", unread count as the badge,
 * data.url "/notifications". Needs a real phone running a native build; the web app keeps the inbox only.
 */
const androidRemotePushDisabled =
  Platform.OS === "android" && Constants.expoConfig?.extra?.androidRemotePushDisabled === true;
const isNativePhone = Platform.OS !== "web" && Device.isDevice;
export const pushSupported = isNativePhone && !androidRemotePushDisabled;

// The Expo token registered for this phone in this session, so sign-out can remove it.
let currentToken: string | null = null;

if (Platform.OS !== "web") {
  // While the app is open the inbox refreshes itself: update the list and badge, no banner over the screen.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: true,
    }),
  });
}

async function deviceToken(ask: boolean): Promise<string | null> {
  if (androidRemotePushDisabled && ask)
    throw new Error("Phone push notifications are not configured for this Android test build.");
  if (!pushSupported) return null;
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("default", {
      name: "Private updates",
      importance: Notifications.AndroidImportance.HIGH,
    });
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted" && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") {
    if (!ask) return null;
    throw new Error(
      "Notifications are off for Scott.AI. Turn them on in your phone’s Settings → Notifications → Scott.AI, then try again.",
    );
  }
  const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
  if (!projectId)
    throw new Error("Push isn’t set up in this build yet. Publish a new app build and try again.");
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

async function register(token: string) {
  assertResult(
    await supabase.rpc("bm_register_push_token", {
      token,
      platform: Platform.OS === "android" ? "android" : "ios",
    }),
  );
  currentToken = token;
  // Lets the backend learn its own address in this environment; delivery doesn't depend on the answer.
  void supabase.functions.invoke("send-push", { body: {} }).catch(() => undefined);
}

/** Settings switch on: asks permission, registers this phone, then turns push on for the account. */
export async function enablePush(userId: string) {
  const token = await deviceToken(true);
  if (!token)
    throw new Error("Phone notifications work in the iPhone and Android app, not the browser.");
  await register(token);
  await saveOwnProfile(userId, { push_notifications: true });
}

/** Settings switch off: stops pushes for the account and forgets this phone. */
export async function disablePush(userId: string) {
  await saveOwnProfile(userId, { push_notifications: false });
  await unregisterThisDevice();
}

/** Call before signing out so this phone stops receiving the account's pushes. Never throws. */
export async function unregisterThisDevice() {
  const token = currentToken ?? (await deviceToken(false).catch(() => null));
  currentToken = null;
  if (!token) return;
  await supabase.rpc("bm_unregister_push_token", { token }).then(
    () => undefined,
    () => undefined,
  );
}

/** True when this phone already allows notifications, so the switch can show its real state. Never prompts. */
export async function pushAllowedOnThisDevice() {
  if (!pushSupported) return false;
  return !!(await deviceToken(false).catch(() => null));
}

/** While push is on, re-registers on app start (tokens can change). Never prompts. */
export async function syncPushRegistration() {
  const token = await deviceToken(false).catch(() => null);
  if (token) await register(token).catch(() => undefined);
}

export function setUnreadBadge(count: number) {
  if (isNativePhone) void Notifications.setBadgeCountAsync(count).catch(() => false);
}

function usePushTapsNative() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = response?.notification?.request?.content?.data?.url;
    if (
      response?.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER &&
      isAppLink(url)
    )
      router.push(url as Href);
  }, [response]);
}

/** Opens the inbox when a push is tapped, including when the tap launched the app. */
export const usePushTaps = Platform.OS === "web" ? () => undefined : usePushTapsNative;
