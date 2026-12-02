import React, { useEffect, useState } from "react";
import { View } from "react-native";
import LucideIcon from "~/lib/icons/LucideIcon";
import { Meta, Text, formatDay, formatWhen } from "./ui";

const HOUR = 3600000;
const pad = (n: number) => String(n).padStart(2, "0");

/** "Tomorrow by midnight" for a midnight deadline; day and time for one he moved. */
export function deadlineText(at: Date) {
  if (at.getHours() === 0 && at.getMinutes() === 0)
    return formatDay(new Date(at.getTime() - 60000).toISOString()) + " by midnight";
  const when = formatWhen(at.toISOString());
  // formatWhen drops the time past tomorrow; a moved deadline keeps it.
  return /^(Today|Tomorrow|Yesterday) /.test(when)
    ? when
    : when + " " + at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "5h 12m left", then "42m 08s left" in the last hour. */
function left(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? h + "h " + pad(m) + "m left" : m + "m " + pad(s % 60) + "s left";
}

/**
 * A task's deadline: a live countdown while it runs out today (the last 24 hours), otherwise
 * when it's due. Ticks every second in the last hour, every 30 seconds before that (a screen
 * clock only — it reads nothing from the server).
 */
export function DeadlineMeta({ at }: { at: Date | string }) {
  const end = new Date(at).getTime();
  const [now, setNow] = useState(() => Date.now());
  const remaining = end - now;
  const live = remaining <= 24 * HOUR;
  const urgent = remaining < HOUR;
  useEffect(() => {
    if (remaining <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), urgent ? 1000 : 30000);
    return () => clearTimeout(t);
  }, [now, remaining, urgent]);
  if (!Number.isFinite(end)) return null;
  // Before its last day, or once it has run out (the card says Overdue), just say when.
  if (!live || remaining <= 0) return <Meta icon="Clock" text={deadlineText(new Date(end))} />;
  const color = urgent ? "text-primary" : "text-tertiary";
  return (
    <View
      accessible
      accessibilityLabel={"Expires " + deadlineText(new Date(end)) + ", " + left(remaining)}
      className={
        "flex-row items-center gap-1.5 rounded-full px-2.5 py-1 " +
        (urgent ? "bg-primary/15" : "bg-muted")
      }
    >
      <LucideIcon name="Hourglass" className={"h-3.5 w-3.5 " + color} />
      <Text className={"text-caption font-semibold tabular-nums " + color}>
        {left(remaining)}
      </Text>
    </View>
  );
}
