import React from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { Card, Eyebrow, Heading, Page, Text, formatDay } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { UPDATES } from "~/lib/bm/updates";

/** /updates (Preferences → What's new): release notes and private APK update controls. */
export function UpdatesScreen() {
  const version = Constants.expoConfig?.version;
  const [checking, setChecking] = React.useState(false);
  const [updateAvailable, setUpdateAvailable] = React.useState(false);
  const [status, setStatus] = React.useState("Brazen.Scott checks for compatible updates when it opens.");

  const checkForUpdate = React.useCallback(async (quiet = false) => {
    if (__DEV__) {
      setStatus("Update checks work in an installed release APK, not the development preview.");
      return;
    }
    if (checking) return;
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
  }, [checking]);

  React.useEffect(() => {
    void checkForUpdate(true);
    // Native Expo Updates also checks on launch; this adds a check when the page is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function installUpdate() {
    if (checking) return;
    setChecking(true);
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please try again when you're online.";
      setStatus("Couldn't install the update. " + message);
      Alert.alert("Update couldn't be installed", message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Page>
      <Heading
        title="What's new"
        subtitle={"Every change you'll notice, newest first." + (version ? " Version " + version + "." : "")}
      />
      <Card>
        <Eyebrow>APP UPDATES</Eyebrow>
        <Text className="text-body leading-6">{status}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={updateAvailable ? "Update now" : "Check for updates"}
          disabled={checking}
          onPress={() => void (updateAvailable ? installUpdate() : checkForUpdate())}
          className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3"
        >
          {checking ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <LucideIcon name={updateAvailable ? "Download" : "RefreshCw"} className="h-4 w-4 text-primary-foreground" />
          )}
          <Text className="font-semibold text-primary-foreground">
            {checking ? "Checking…" : updateAvailable ? "Update now" : "Check for updates"}
          </Text>
        </Pressable>
        <Text className="text-caption text-muted-foreground">
          Compatible screen and code changes install here. Bluetooth, permissions and other native changes need a new APK.
        </Text>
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
