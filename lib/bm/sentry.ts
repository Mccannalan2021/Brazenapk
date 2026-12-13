import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { supabase } from "./client";

export type SentryState = {
  phase: "off" | "interrupted" | "placement" | "armed" | "pending" | "alarm" | "test";
  pinReady: boolean;
  paired: boolean;
  stopBoth: boolean;
  strobe: boolean;
  flash: boolean;
  notifications: boolean;
  fullScreen: boolean;
  motion: boolean;
  wakeSensor: boolean;
  charging: boolean;
  alarmVolume: number;
  lastTrigger: string | null;
  lastTime: number;
  partnerStatus: string | null;
};

type SentryNative = {
  state(): SentryState;
  selectOwner(owner: string): Promise<void>;
  clearOwner(): Promise<void>;
  prepareAccount(uid: string): Promise<void>;
  screenVisible(visible: boolean): void;
  setStrobe(enabled: boolean): void;
  pinScreen(setup: boolean): Promise<void>;
  arm(strobe: boolean): Promise<void>;
  testAlarm(strobe: boolean, partner: boolean): Promise<void>;
  settings(target: "fullScreen" | "battery" | "notifications" | "sound" | "dnd"): Promise<void>;
  pair(
    url: string,
    key: string,
    jwt: string,
    relationship: string,
    token: string,
    stopBoth: boolean,
    owner: string,
  ): Promise<boolean>;
  partnerReady(): Promise<boolean>;
  unpair(): Promise<void>;
  checkPartner(): Promise<void>;
};

export const sentry =
  Platform.OS === "android" && Number(Platform.Version) >= 26
    ? requireOptionalNativeModule<SentryNative>("BrazenSentry")
    : null;

export const sentryScope = (uid: string, rid: string) => uid + ":" + rid;
export function prepareSentryAccount(uid: string | null) {
  if (!sentry) return;
  void (uid ? sentry.prepareAccount(uid) : sentry.clearOwner()).catch(() => undefined);
}
export function selectSentryAccount(owner: string | null, rid = "") {
  if (!sentry) return;
  const update = owner ? sentry.selectOwner(sentryScope(owner, rid)) : sentry.clearOwner();
  void update.catch(() => undefined);
}

export async function requestSentryNotifications() {
  if (!sentry) return;
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) await Notifications.requestPermissionsAsync();
  if (!sentry.state().notifications) await sentry.settings("notifications");
}

export async function pairSentry(relationship: string, owner: string, stopBoth: boolean) {
  if (!sentry || Constants.expoConfig?.extra?.androidRemotePushDisabled === true)
    throw new Error("Partner alarms require a Firebase-enabled Android build.");
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!url || !key || !projectId) throw new Error("Partner alarms are unavailable in this build.");

  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted) throw new Error("Allow Sentry alarm notifications before pairing.");
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== owner) throw new Error("Sign in again to connect this phone.");
  return sentry.pair(url, key, data.session.access_token, relationship, token, stopBoth, sentryScope(owner, relationship));
}
