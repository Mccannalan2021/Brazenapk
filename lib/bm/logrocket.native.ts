import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";

const APP_ID = "y4pvdt/brazen";
let attempted = false;

// One deliberately enabled Android QA session per process. Never enable on a
// personal account or a device with real relationship data.
export function useLogRocketTest(uid: string | undefined): void {
  useEffect(() => {
    const testUid = process.env.EXPO_PUBLIC_BRAZEN_LOGROCKET_TEST_UID;
    if (
      Platform.OS !== "android" ||
      Constants.executionEnvironment === "storeClient" ||
      Constants.expoConfig?.extra?.logRocketTestEnabled !== true ||
      !testUid ||
      uid !== testUid ||
      attempted
    ) return;

    let disposed = false;
    let stop: (() => void) | undefined;
    void import("@logrocket/react-native").then(({ default: sdk }) => {
      if (disposed || attempted) return;
      attempted = true;
      let subscription: ReturnType<typeof AppState.addEventListener> | undefined;
      stop = () => {
        subscription?.remove();
        // Best effort: QA must use synthetic data even if shutdown fails.
        try { sdk.pauseViewCapture(); } catch { /* no private error payloads */ }
        try { void Promise.resolve(sdk.shutdown()).catch(() => {}); } catch { /* fail closed on next launch */ }
      };
      try {
        sdk.init(APP_ID, {
          updateId: Updates.isEmbeddedLaunch ? null : Updates.updateId,
          expoChannel: Updates.channel,
          network: { isEnabled: false },
          console: { isEnabled: false },
          captureRedactedViewTouches: false,
          enableAutomaticLifecycleCapture: false,
        });
        // Disable visual capture pending a comprehensive device redaction audit.
        // The SDK may finish an in-flight capture, so synthetic accounts only.
        sdk.pauseViewCapture();
        sdk.identify("brazen-synthetic-qa");
        sdk.track("BrazenDiagnosticsStarted");
        let previous = AppState.currentState;
        subscription = AppState.addEventListener("change", (next) => {
          if (disposed || next === previous) return;
          previous = next;
          try {
            if (next === "active") sdk.track("BrazenAppForegrounded");
            if (next === "background") sdk.track("BrazenAppBackgrounded");
          } catch { /* telemetry must never break the app */ }
        });
      } catch {
        stop();
        stop = undefined;
      }
    }).catch(() => {});
    return () => {
      disposed = true;
      stop?.();
    };
  }, [uid]);
}
