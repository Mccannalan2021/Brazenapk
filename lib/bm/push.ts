import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router, useRootNavigationState, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { dataKey } from "./query";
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
  // Discreet foreground banners and local reminder alarms remain enabled.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

async function deviceToken(ask: boolean): Promise<string | null> {
  if (androidRemotePushDisabled && ask)
    throw new Error("Phone push notifications are not configured for this Android test build.");
  if (!pushSupported) return null;
  // Android 13+ needs a notification channel before the permission prompt.
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Private updates",
      importance: Notifications.AndroidImportance.HIGH,
    });
    // The worker uses this channel for partner attention. The OS default sound is
    // used on builds without a bundled custom sound.
    await Notifications.setNotificationChannelAsync("partner-attention", {
      name: "Partner attention",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [0, 200, 120, 200],
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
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
  lastRegistration = null;
  if (!token) return;
  await supabase.rpc("bm_unregister_push_token", { token }).then(
    () => undefined,
    () => undefined,
  );
}

/** True when this phone already allows notifications, so the switch can show its real state. Never prompts. */
export async function pushAllowedOnThisDevice() {
  if (!pushSupported) return false;
  // Checking the switch must not perform a network-dependent Expo token registration.
  return await Notifications.getPermissionsAsync().then((p) => p.granted).catch(() => false);
}

/** While push is on, re-registers on app start (tokens can change). Never prompts. */
let registration: Promise<void> | null = null;
let lastRegistration: { uid: string; at: number } | null = null;
export async function syncPushRegistration(uid: string) {
  if (!pushSupported || !uid) return;
  if (registration) return registration;
  if (lastRegistration?.uid === uid && Date.now() - lastRegistration.at < 60_000) return;
  const work = (async () => {
    const token = await deviceToken(false).catch(() => null);
    const session = (await supabase.auth.getSession()).data.session;
    if (session?.user.id !== uid || !token) return;
    await register(token);
    lastRegistration = { uid, at: Date.now() };
  })();
  registration = work;
  try { await work; } catch { /* Retry on the next foreground event. */ }
  finally { if (registration === work) registration = null; }
}

export function setUnreadBadge(count: number) {
  if (isNativePhone) void Notifications.setBadgeCountAsync(count).catch(() => false);
}

type PushScope = { ready: boolean; uid?: string; rid?: string };
function usePushTapsNative({ ready, uid, rid }: PushScope) {
  const response = Notifications.useLastNotificationResponse();
  const navigation = useRootNavigationState();
  const qc = useQueryClient();
  const handled = useRef("");
  useEffect(() => {
    if (!uid || !rid) return;
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: dataKey(uid, rid, "notifications") });
      void qc.invalidateQueries({ queryKey: dataKey(uid, rid, "unread") });
    };
    const received = Notifications.addNotificationReceivedListener(refresh);
    const dropped = Notifications.addNotificationsDroppedListener(refresh);
    return () => { received.remove(); dropped.remove(); };
  }, [qc, uid, rid]);
  useEffect(() => {
    if (!response || !ready || !navigation?.key) return;
    const request = response.notification.request;
    const key = request.identifier + ":" + response.actionIdentifier;
    if (handled.current === key) return;
    handled.current = key;
    const data = request.content.data ?? {};
    const scoped = (!data.userId || data.userId === uid) &&
      (!data.relationshipId || data.relationshipId === rid);
    if (uid && rid && scoped && response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER &&
        isAppLink(data.url)) {
      router.push(data.url as Href);
      void qc.invalidateQueries({ queryKey: dataKey(uid, rid, "notifications") });
      void qc.invalidateQueries({ queryKey: dataKey(uid, rid, "unread") });
    }
    // Never replay a previously consumed notification on remount or sign-in.
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  }, [response, ready, navigation?.key, uid, rid, qc]);
}

/** Opens a notification only after the navigation tree and current account are ready. */
export const usePushTaps: (scope: PushScope) => void =
  Platform.OS === "web" ? () => undefined : usePushTapsNative;
