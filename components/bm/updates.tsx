import React from "react";
import { ActivityIndicator, Alert, Platform, Pressable, View } from "react-native";
import * as Application from "expo-application";
import { recentFunctionActivity } from "~/lib/bm/diagnostics";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { Card, Eyebrow, Heading, Page, Text, formatDay } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { UPDATES } from "~/lib/bm/updates";

/** /updates (Preferences → What's new): release notes and private APK update controls. */
export function UpdatesScreen() {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version;
  const nativeBuild = Application.nativeBuildVersion ?? "Not available";
  const { isUpdatePending, isStartupProcedureRunning, isChecking, isDownloading } = Updates.useUpdates();
  const [activity, setActivity] = React.useState(recentFunctionActivity);
  const [checking, setChecking] = React.useState(false);
  const [updateAvailable, setUpdateAvailable] = React.useState(false);
  const [status, setStatus] = React.useState("Brazen.Scott checks for compatible updates when it opens.");

  const checkForUpdate = React.useCallback(async (quiet = false) => {
    if (__DEV__ || Platform.OS === "web" || !Updates.isEnabled) {
      setStatus("Update checks work in an installed release APK, not the development preview.");
      return;
    }
    if (checking || isStartupProcedureRunning || isChecking || isDownloading) return;
    setChecking(true);
    try {
      const result = await Updates.checkForUpdateAsync();
      setUpdateAvailable(result.isAvailable);
      setStatus(result.isAvailable ? "A new version is ready to download." : "You're up to date.");
      if (!quiet && !result.isAvailable) {
        Alert.alert("You're up to date", "There isn't a newer Brazen.Scott update right now.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please try again when you're online.";
      setStatus("Couldn't check right now. " + message);
      if (!quiet) Alert.alert("Update check failed", message);
    } finally {
      setChecking(false);
    }
  }, [checking, isStartupProcedureRunning, isChecking, isDownloading]);

  React.useEffect(() => {
    const timer = setInterval(() => setActivity(recentFunctionActivity()), 3000);
    return () => clearInterval(timer);
  }, []);

  async function installUpdate() {
    if (checking || isStartupProcedureRunning || isChecking || isDownloading) return;
    setChecking(true);
    try {
      if (!isUpdatePending) await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please try again when you're online.";
      setStatus("Couldn't install the update. " + message);
      Alert.alert("Update couldn't be installed", message);
    } finally {
      setChecking(false);
    }
  }

  const ready = updateAvailable || isUpdatePending;
  const busy = checking || isStartupProcedureRunning || isChecking || isDownloading;
  return (
    <Page>
      <Heading
        title="What's new"
        subtitle={"Every change you'll notice, newest first." + (version ? " Version " + version + "." : "")}
      />
      <Card>
        <Eyebrow>APP UPDATES</Eyebrow>
        <Text className="text-body leading-6">{isUpdatePending ? "An update is downloaded. Restart the app or install now." : status}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ready ? "Update now" : "Check for updates"}
          disabled={busy}
          onPress={() => void (ready ? installUpdate() : checkForUpdate())}
          className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3"
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <LucideIcon name={ready ? "Download" : "RefreshCw"} className="h-4 w-4 text-primary-foreground" />
          )}
          <Text className="font-semibold text-primary-foreground">
            {busy ? "Checking…" : ready ? "Update now" : "Check for updates"}
          </Text>
        </Pressable>
        <Text className="text-caption text-muted-foreground">
          Compatible screen and code changes install here. Bluetooth, permissions and other native changes need a new APK.
        </Text>
      </Card>
      <Card>
        <Eyebrow>INSTALLED VERSION</Eyebrow>
        <Text className="text-body">App: {version ?? "Unknown"} · Build: {nativeBuild}</Text>
        <Text className="text-caption text-muted-foreground">SDK: {Constants.expoConfig?.sdkVersion ?? "Not reported"}</Text>
        <Text className="text-caption text-muted-foreground">Runtime: {Updates.runtimeVersion ?? "Unavailable"}</Text>
        <Text className="text-caption text-muted-foreground">Channel: {Updates.channel ?? "Unavailable"}</Text>
        <Text className="text-caption text-muted-foreground">Update: {Updates.updateId ?? "Embedded / local"}</Text>
        <Text className="text-caption text-muted-foreground">Published: {Updates.createdAt?.toISOString() ?? "Unavailable"}</Text>
      </Card>
      <Card>
        <Eyebrow>FUNCTION ACTIVITY · THIS SESSION</Eyebrow>
        <Text className="text-caption text-muted-foreground">Recent calls from this device only. No request contents, credentials or personal records.</Text>
        {activity.length === 0 ? <Text className="text-body">No calls recorded yet.</Text> : [...activity].reverse().map((entry, i) => (
          <View key={entry.at + ":" + i} className="gap-1">
            <Text className="text-body">{entry.name} · {entry.status || "Offline"}</Text>
            <Text className="text-caption text-muted-foreground">{entry.at} · {entry.durationMs} ms</Text>
          </View>
        ))}
      </Card>
      {UPDATES.map((u) => (
        <Card key={u.date}>
          <Eyebrow>{formatDay(u.date)}</Eyebrow>
          <View className="gap-2.5">
            {u.items.map((item) => (
              <View key={item} className="flex-row items-start gap-2.5">
                <LucideIcon name="Sparkle" className="mt-1 h-3.5 w-3.5 text-tertiary" />
                <Text className="flex-1 text-body leading-6">{item}</Text>
              </View>
            ))}
          </View>
        </Card>
      ))}
    </Page>
  );
}
