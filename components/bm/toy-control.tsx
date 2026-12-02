import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import { router } from "expo-router";
import { Text } from "~/components/ui/text";
import LucideIcon from "~/lib/icons/LucideIcon";
import { CODES, askPermissions, sendCode, stopToy } from "~/lib/loveSpouse";
import { Action, Card, ErrorBox, Heading, Hint, Page } from "./ui";
import { R } from "~/lib/bm/routes";

const LEVELS = [
  { label: "Low", code: CODES.all.s1 },
  { label: "Medium", code: CODES.all.s2 },
  { label: "High", code: CODES.all.s3 },
] as const;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error ?? "Something went wrong.");

/** Love Spouse / MuSe broadcast controls (Android only), reached from the Live lobby. */
export function ToyControlScreen() {
  const android = Platform.OS === "android";
  const [granted, setGranted] = useState<boolean | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  // Read by the cleanup/AppState handlers, which outlive the render they were created in.
  const grantedRef = useRef(false);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const safeStop = async () => {
      if (!grantedRef.current) return;
      try {
        await stopToy();
      } catch (e) {
        setError(errorText(e));
      }
    };
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") void safeStop();
    });
    return () => {
      sub.remove();
      void safeStop();
    };
  }, []);

  const allow = async () => {
    setError("");
    try {
      const ok = await askPermissions();
      grantedRef.current = ok;
      setGranted(ok);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const send = async (label: string, code: string) => {
    setError("");
    try {
      await sendCode(code);
      setStatus("Sending " + label);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const stop = async () => {
    setError("");
    try {
      await stopToy();
      setStatus("Stopped");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Page>
      <Heading
        eyebrow="Live"
        icon="Vibrate"
        title="Toy Control"
        subtitle="Sends Love Spouse commands from this phone. Every compatible toy nearby responds."
      />

      {!android ? (
        <Card>
          <Text className="text-h5 text-foreground">Android only</Text>
          <Hint>
            Love Spouse broadcast needs an Android phone. On this device, connect your toy through
            Intiface in a Live session instead — it works on iPhone, Android and desktop.
          </Hint>
          <Action label="Go to Live" icon="Radio" onPress={() => router.push(R.live)} />
        </Card>
      ) : (
        <>
          <Card>
            <Action label="Allow Bluetooth" icon="Bluetooth" secondary onPress={allow} />
            <Text className="text-body text-foreground">
              {granted === null
                ? "Bluetooth not asked yet"
                : granted
                  ? "Bluetooth allowed"
                  : "Bluetooth not allowed"}
            </Text>
          </Card>

          <Card>
            <View className="flex-row gap-2">
              {LEVELS.map((level) => (
                <View key={level.label} className="flex-1">
                  <Action
                    label={level.label}
                    disabled={!granted}
                    onPress={() => void send(level.label, level.code)}
                  />
                </View>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop"
              accessibilityState={{ disabled: !granted }}
              disabled={!granted}
              onPress={() => void stop()}
              className={
                "h-24 flex-row items-center justify-center gap-3 rounded-full bg-destructive active:opacity-80" +
                (granted ? "" : " opacity-40")
              }
            >
              <LucideIcon name="OctagonX" className="h-8 w-8 text-destructive-foreground" />
              <Text className="text-h2 text-destructive-foreground">Stop</Text>
            </Pressable>
            {!!status && <Hint>{status}</Hint>}
          </Card>
        </>
      )}

      <ErrorBox message={error} />
    </Page>
  );
}
