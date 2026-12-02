import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useNavigation } from "expo-router";

/**
 * Polling pace. Every Supabase answer is reported here (lib/bm/client.ts). While the server is
 * failing or overloaded (no answer, timeouts, 5xx), every poller waits longer between reads, up to
 * 2 minutes, so open phones don't keep a struggling database down; healthy answers bring the normal
 * pace back. Screens poll only while they're in front (usePoll).
 */
const MAX_DELAY = 2 * 60_000;
let strikes = 0;

/** One answer from the server; status 0 means none arrived (network error). */
export function noteStatus(status: number) {
  const failing = status === 0 || status === 408 || status === 429 || status >= 500;
  strikes = failing ? Math.min(strikes + 1, 4) : Math.floor(strikes / 2);
}

/** Recent answers say the server is struggling: retries wait for the next (slower) poll. */
export function serverStruggling() {
  return strikes >= 2;
}

/** How long a poller that normally waits `base` ms should wait now. */
export function pollDelay(base: number) {
  return Math.max(base, Math.min(base * 2 ** strikes, MAX_DELAY));
}

/** The app is on screen (native: active; web: its tab is visible). */
export function appInFront() {
  if (AppState.currentState !== "active") return false;
  return Platform.OS !== "web" || globalThis.document?.visibilityState !== "hidden";
}

/**
 * refetchInterval for a screen's reads: `base` (slower while the server struggles) while its
 * screen is in front, paused while another tab or a pushed screen covers it. `onFront` runs when
 * it comes back to the front, to catch up. Outside a screen (the layouts' hosts) it always polls.
 */
export function usePoll(base: number, onFront?: () => void) {
  const navigation = useNavigation();
  const [front, setFront] = useState(() => navigation.isFocused());
  const catchUp = useRef(onFront);
  useEffect(() => {
    catchUp.current = onFront;
  });
  useEffect(() => {
    if (!navigation) return;
    setFront(navigation.isFocused());
    const offFocus = navigation.addListener("focus", () => {
      setFront(true);
      catchUp.current?.();
    });
    const offBlur = navigation.addListener("blur", () => setFront(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);
  return useMemo(() => (front ? () => pollDelay(base) : (false as const)), [front, base]);
}
