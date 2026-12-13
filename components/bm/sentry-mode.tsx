import { useFocusEffect } from "expo-router";
import React, { useCallback, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { Action, Card, ErrorBox, Heading, Hint, Page, Section, Text, Toggle } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { pairSentry, requestSentryNotifications, sentry, sentryScope, type SentryState } from "~/lib/bm/sentry";

const PHASE: Record<SentryState["phase"], string> = {
  off: "Disarmed",
  interrupted: "Protection interrupted",
  placement: "Arming in 15 seconds",
  armed: "Armed",
  pending: "Alarm countdown",
  alarm: "Alarm sounding",
  test: "Test alarm sounding",
};

const TRIGGER: Record<string, string> = {
  motion: "Movement",
  wake: "Phone woke",
  charger: "Charger disconnected",
  button: "Button press",
  touch: "Screen touch",
  test: "Readiness test",
  missed: "Missed partner alarm",
};

export function SentryScreen() {
  const { session, relationship, loaded } = useBM();
  const owner = session?.user.id;
  if (!loaded || !owner) return <Page><Heading title="Sentry Mode"/><Hint>Checking your account and relationship…</Hint></Page>;
  return <ScopedSentry key={sentryScope(owner, relationship?.relationship_id ?? "")}/>;
}
function ScopedSentry() {
  const { session, relationship } = useBM();
  const [state, setState] = useState<SentryState | null>(null);
  const [working, setWorking] = useState(false);
  const actionLock = useRef(false);
  const [peerReady, setPeerReady] = useState<boolean | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const owner = session?.user.id;
  const rid = relationship?.relationship_id;

  const refresh = useCallback(() => {
    if (sentry && AppState.currentState === "active") setState(sentry.state());
  }, []);

  useFocusEffect(
    useCallback(() => {
      const native = sentry;
      if (!native || !owner) return undefined;
      let live = true;
      native.screenVisible(true);
      const check = () => {
        refresh();
        if (AppState.currentState !== "active") return;
        if (native.state().paired) {
          void native.partnerReady().then(
            (ready) => {
              if (live) setPeerReady(ready);
            },
            () => {
              if (live) setPeerReady(null);
            },
          );
          void native.checkPartner().catch(() => undefined);
        }
      };
      let scopeReady = false;
      void native
        .selectOwner(sentryScope(owner, rid ?? ""))
        .then(() => { if (live) { scopeReady = true; check(); } })
        .catch(() => { if (live) setError("Could not initialize this phone’s Sentry settings. Reopen the screen to retry."); });
      const subscription = AppState.addEventListener("change", (next) => {
        if (next === "active" && scopeReady) check();
      });
      const interval = setInterval(() => { if (scopeReady) refresh(); }, 750);
      return () => {
        live = false;
        native.screenVisible(false);
        subscription.remove();
        clearInterval(interval);
      };
    }, [owner, rid, refresh]),
  );

  async function run(action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      await action();
      refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not update Sentry Mode.");
    } finally {
      actionLock.current = false;
      setWorking(false);
    }
  }

  const native = sentry;
  if (!native) {
    return (
      <Page>
        <Heading title="Sentry Mode" />
        <Card>
          <Text>
            {Platform.OS === "android"
              ? "Sentry Mode requires Android 8 or newer and a Sentry-enabled build."
              : "Sentry Mode is available on Android."}
          </Text>
        </Card>
      </Page>
    );
  }

  const idle = state?.phase === "off" || state?.phase === "interrupted";
  const flashEnabled = state?.strobe ?? false;
  const stopTogether = state?.stopBoth ?? false;
  const usable = Boolean(state?.pinReady && state.notifications && state.alarmVolume > 0);
  const savePair = async (sharedStop: boolean) => {
    if (!rid || !owner) return;
    const ready = await pairSentry(rid, owner, sharedStop);
    setPeerReady(ready);
    setMessage(
      ready
        ? "Both phones are registered for partner alarms."
        : "This phone is connected. Enable partner alarms on the other phone too.",
    );
  };

  return (
    <Page>
      <Heading
        title="Sentry Mode"
        subtitle="Overnight alarm for your phone and your partner’s phone."
      />
      <Card>
        <Text accessibilityLiveRegion="polite" className="text-h4">
          {state ? PHASE[state.phase] : "Checking this phone…"}
        </Text>
        {state?.phase === "interrupted" && <Hint>Protection ended or was interrupted. Re-arm it or enter your PIN to clear the interrupted state.</Hint>}
        {!state?.pinReady && state && (
          <Action
            label="Set six-digit PIN"
            onPress={() => void run(() => native.pinScreen(true))}
            disabled={working}
          />
        )}
        {idle && state?.pinReady && (
          <Action
            label="Arm Sentry"
            icon="Lock"
            disabled={working || !usable}
            onPress={() => void run(() => native.arm(flashEnabled))}
          />
        )}
        {state?.phase !== "off" && state?.pinReady && (
          <Action
            label="Enter PIN to disarm"
            icon="Lock"
            disabled={working}
            onPress={() => void run(() => native.pinScreen(false))}
          />
        )}
        {state?.lastTrigger && state.lastTime > 0 && (
          <Hint>
            {TRIGGER[state.lastTrigger] ?? "Sentry alert"} ·{" "}
            {new Date(state.lastTime).toLocaleString()}
          </Hint>
        )}
        {!!state?.partnerStatus && <Hint>{state.partnerStatus}</Hint>}
        <ErrorBox message={error} />
        {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
      </Card>

      {idle && state && (
        <Section title="Phone readiness">
          {!state.notifications && (
            <Action
              label="Allow alarm notifications"
              secondary
              onPress={() => void run(requestSentryNotifications)}
              disabled={working}
            />
          )}
          <Action
            label={
              state.alarmVolume === 0 ? "Turn up Android alarm volume" : "Android alarm volume"
            }
            secondary
            onPress={() => void run(() => native.settings("sound"))}
            disabled={working}
          />
          <Action
            label="Do Not Disturb settings"
            secondary
            onPress={() => void run(() => native.settings("dnd"))}
            disabled={working}
          />
          {!state.fullScreen && (
            <Action
              label="Lock-screen alarm settings"
              secondary
              onPress={() => void run(() => native.settings("fullScreen"))}
              disabled={working}
            />
          )}
          <Toggle
            label={state.flash ? "Flashlight strobe" : "Flashlight unavailable"}
            value={state.flash && flashEnabled}
            disabled={!state.flash || working}
            onPress={() => {
              native.setStrobe(!flashEnabled);
              refresh();
            }}
          />
          <Hint>Flashing light is optional and off by default. Use a comfortable alarm volume and keep the phone away from ears. Avoid flashing light around anyone sensitive to it. Android emergency access remains available.</Hint>
          <Hint>
            {state.wakeSensor
              ? "Wake-up motion sensor found."
              : state.motion
                ? "Test movement after the phone has been asleep. This phone relies on keeping its motion sensor awake."
                : "Motion sensor unavailable. Wake and charger triggers are available."}
          </Hint>
          <Hint>
            {state.charging
              ? "Charger connected. Disconnecting it while armed triggers the alarm."
              : "Connect your charger before arming if you want to trip the alarm by unplugging it."}
          </Hint>
          <Action
            label="Test full alarm on this phone"
            secondary
            disabled={working || !usable}
            onPress={() => void run(() => native.testAlarm(flashEnabled, false))}
          />
          <Action
            label="Android battery settings"
            secondary
            disabled={working}
            onPress={() => void run(() => native.settings("battery"))}
          />
          {state.pinReady && (
            <Action
              label="Manage or recover Sentry PIN"
              secondary
              disabled={working}
              onPress={() => void run(() => native.pinScreen(false))}
            />
          )}
        </Section>
      )}

      {idle && state && (
        <Section title="Partner alarm">
          <Hint>
            Each phone owner must enable partner alarms on their own phone. PINs may be different and are never shared by the app. Your own
            alarm works offline.
          </Hint>
          {state.paired && (
            <Text>
              {peerReady === true
                ? "Both phones registered"
                : peerReady === false
                  ? "Waiting for the other phone"
                  : "Partner connection unverified"}
            </Text>
          )}
          {state.paired && (
            <Toggle
              label="Allow either parent to stop both alarms"
              value={stopTogether}
              disabled={working}
              onPress={() => void run(() => savePair(!stopTogether))}
            />
          )}
          <Action
            label={
              state.paired ? "Refresh partner connection" : "Enable partner alarms on this phone"
            }
            secondary
            disabled={working || !usable || !relationship?.partner_joined}
            onPress={() => void run(() => savePair(stopTogether))}
          />
          {state.paired && (
            <Action
              label="Test both alarms"
              secondary
              disabled={working || !usable || peerReady !== true}
              onPress={() => void run(() => native.testAlarm(flashEnabled, true))}
            />
          )}
          {state.paired && (
            <Action
              label="Turn off partner alarms on this phone"
              secondary
              disabled={working}
              onPress={() =>
                void run(async () => {
                  await native.unpair();
                  setPeerReady(null);
                })
              }
            />
          )}
        </Section>
      )}

      <Section title="What triggers Sentry">
        <Hint>
          Movement, charger removal, phone wake, and presses or touches Android delivers to the
          visible Sentry screen start one three-second countdown. Setting the phone back down or
          reconnecting the charger leaves the countdown running. The overnight protection window is 12 hours; re-arm when needed.
        </Hint>
      </Section>
    </Page>
  );
}
