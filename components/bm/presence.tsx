import React, { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Card, Eyebrow, Text } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM, memberName } from "~/lib/bm/provider";
import { ACTIVE_NOW_MS, elapsed, usePartnerSeen, usePresenceBeacon } from "~/lib/bm/presence";

/** Mounted once in the root layout: stamps my last-active time while the app is open. */
export function PresenceBeacon() {
  usePresenceBeacon();
  return null;
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = (state: string | null) => {
      clearInterval(timer);
      if (state === "active") {
        setNow(Date.now());
        timer = setInterval(() => setNow(Date.now()), 1000);
      }
    };
    sync(AppState.currentState);
    const sub = AppState.addEventListener("change", sync);
    return () => { clearInterval(timer); sub.remove(); };
  }, [focused]);
  return now;
}

function stamp(d: Date) {
  return d.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * The partner's last activity, ticking every second: "Active now", or how long ago
 * (days/hours/minutes/seconds) plus the exact date and time.
 */
export function PartnerLastActive({ variant = "line" }: { variant?: "line" | "card" }) {
  const bm = useBM();
  const me = bm.session?.user.id;
  const partnerId = bm.relationship?.members.find((m) => m.user_id !== me)?.user_id ?? null;
  const name = memberName(bm.relationship, partnerId);
  const { seen, ready } = usePartnerSeen();
  const now = useNow();
  if (!bm.relationship?.partner_joined || !ready) return null;
  const ago = seen ? now - seen.getTime() : null;
  const online = ago !== null && ago < ACTIVE_NOW_MS;
  const headline = online
    ? name + " is active now"
    : seen
      ? name + " was last active " + elapsed(ago ?? 0) + " ago"
      : name + " hasn’t been seen here yet";
  const detail = seen ? (online ? "Seen " : "") + stamp(seen) : "Shows once they open the app";
  const dot = (
    <View
      className={"h-2.5 w-2.5 rounded-full " + (online ? "bg-success" : "bg-muted-foreground")}
    />
  );
  if (variant === "card")
    return (
      <Card>
        <View accessibilityLiveRegion="polite" className="flex-row items-center gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-full bg-secondary">
            <LucideIcon name="Clock" className="h-5 w-5 text-secondary-foreground" />
          </View>
          <View className="flex-1 gap-0.5">
            <View className="flex-row items-center gap-2">
              {dot}
              <Eyebrow>Last active</Eyebrow>
            </View>
            <Text className="text-h5">{headline}</Text>
            <Text className="text-caption text-muted-foreground">{detail}</Text>
          </View>
        </View>
      </Card>
    );
  return (
    <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2">
      {dot}
      <Text className="flex-1 text-caption text-muted-foreground" numberOfLines={2}>
        {headline + (seen && !online ? " · " + stamp(seen) : "")}
      </Text>
    </View>
  );
}
