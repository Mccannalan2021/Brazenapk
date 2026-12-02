import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Card, Meta, SmallButton, Text, formatDay } from "./ui";
import { useTheme } from "~/theming/ThemeProvider";
import type { CycleStatus } from "~/lib/bm/family";
import { getBirthFacts } from "~/lib/bm/baby-names-catalog";

/* ───────────────────────────── Geometry helpers ───────────────────────────── */

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const sweep = Math.max(2, endDeg - startDeg);
  const start = polar(cx, cy, r, startDeg);
  const end = polar(cx, cy, r, startDeg + sweep);
  const large = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/* ───────────────────────────── Interactive Cycle Wheel ───────────────────────────── */

type PhaseKey = "period" | "follicular" | "fertile" | "ovulation" | "luteal";

export function CycleWheel({
  status,
  onInspectToday,
}: {
  status: CycleStatus;
  onInspectToday: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const length = Math.max(21, Math.min(45, status.cycleLength || 28));
  const periodLen = Math.max(2, Math.min(9, status.periodLength || 5));
  const ovuDay = Math.max(periodLen + 2, Math.min(length - 8, length - 14));
  const fertileStart = Math.max(periodLen + 1, ovuDay - 4);
  const fertileEnd = Math.min(length, ovuDay + 1);

  const defaultPhase: PhaseKey =
    status.status === "on_period"
      ? "period"
      : status.status === "ovulation_day"
        ? "ovulation"
        : status.status === "fertile_window"
          ? "fertile"
          : (status.cycleDay ?? 1) <= periodLen
            ? "period"
            : (status.cycleDay ?? 1) > fertileEnd
              ? "luteal"
              : "follicular";

  const [selected, setSelected] = useState<PhaseKey>(defaultPhase);

  const dayToDeg = (day: number) => ((Math.max(1, Math.min(length, day)) - 1) / length) * 360;
  const spanToDeg = (days: number) => (days / length) * 360;

  const phases: {
    key: PhaseKey;
    label: string;
    days: string;
    color: string;
    summary: string;
  }[] = [
    {
      key: "period",
      label: "Period",
      days: `Days 1–${periodLen}`,
      color: c.primary,
      summary: "Menstrual flow days — track flow intensity, cramps, and comfort notes together.",
    },
    {
      key: "follicular",
      label: "Follicular",
      days: `Days ${periodLen + 1}–${Math.max(periodLen + 1, fertileStart - 1)}`,
      color: c.chart1,
      summary: "Energy typically rises as a new follicle matures ahead of the fertile window.",
    },
    {
      key: "fertile",
      label: "Fertile window",
      days: `Days ${fertileStart}–${fertileEnd}`,
      color: c.tertiary,
      summary: "Peak conception window leading up to ovulation — highlighted for both partners.",
    },
    {
      key: "ovulation",
      label: "Ovulation",
      days: `~Day ${ovuDay}`,
      color: c.warning,
      summary: "Estimated ovulation day. Positive LH tests or mittelschmerz update this marker.",
    },
    {
      key: "luteal",
      label: "Luteal",
      days: `Days ${fertileEnd + 1}–${length}`,
      color: c.chart5,
      summary: "Post-ovulation phase until the next cycle begins, typically ~12–14 days.",
    },
  ];

  const activeInfo = phases.find((p) => p.key === selected) ?? phases[0];
  const currentDay = status.cycleDay ? Math.max(1, Math.min(length, status.cycleDay)) : null;
  const needlePos = currentDay !== null ? polar(110, 110, 82, dayToDeg(currentDay) + 360 / length / 2) : null;
  const ovuPos = polar(110, 110, 82, dayToDeg(ovuDay) + 360 / length / 2);

  const periodStartDeg = 0;
  const periodSweep = spanToDeg(periodLen);
  const follStartDeg = periodStartDeg + periodSweep;
  const follSweep = Math.max(6, dayToDeg(fertileStart) - follStartDeg);
  const fertileStartDeg = dayToDeg(fertileStart);
  const fertileSweep = spanToDeg(fertileEnd - fertileStart + 1);
  const lutealStartDeg = fertileStartDeg + fertileSweep;
  const lutealSweep = Math.max(12, 360 - lutealStartDeg);

  return (
    <Card glow>
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Text className="text-caption uppercase tracking-[1.4px] text-tertiary">Interactive cycle dial</Text>
          <Text className="text-h3">
            {currentDay ? `Day ${currentDay} of ${length}` : `${length}-day cycle model`}
          </Text>
        </View>
        <SmallButton icon="CalendarDays" label="Today" onPress={onInspectToday} />
      </View>

      <View className="items-center py-1">
        <View
          accessibilityRole="image"
          accessibilityLabel={`Cycle dial showing ${length} days, ${periodLen} period days, fertile days ${fertileStart} to ${fertileEnd}${currentDay ? `, currently day ${currentDay}` : ""}`}
        >
          <Svg width={220} height={220} viewBox="0 0 220 220">
            <Defs>
              <LinearGradient id="fertileGlow" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor={c.tertiary} stopOpacity="1" />
                <Stop offset="100%" stopColor={c.warning} stopOpacity="0.85" />
              </LinearGradient>
            </Defs>

            {/* Track base */}
            <Circle cx={110} cy={110} r={82} stroke={c.muted} strokeWidth={18} fill="none" />

            {/* Follicular */}
            <Path
              d={arcPath(110, 110, 82, follStartDeg + 2, follStartDeg + follSweep - 2)}
              stroke={c.chart1}
              strokeWidth={selected === "follicular" ? 22 : 16}
              strokeLinecap="round"
              opacity={selected === "follicular" ? 1 : 0.45}
              fill="none"
            />
            {/* Luteal */}
            <Path
              d={arcPath(110, 110, 82, lutealStartDeg + 2, lutealStartDeg + lutealSweep - 2)}
              stroke={c.chart5}
              strokeWidth={selected === "luteal" ? 22 : 16}
              strokeLinecap="round"
              opacity={selected === "luteal" ? 1 : 0.45}
              fill="none"
            />
            {/* Fertile Window */}
            <Path
              d={arcPath(110, 110, 82, fertileStartDeg + 2, fertileStartDeg + fertileSweep - 2)}
              stroke="url(#fertileGlow)"
              strokeWidth={selected === "fertile" || selected === "ovulation" ? 24 : 18}
              strokeLinecap="round"
              opacity={selected === "fertile" || selected === "ovulation" ? 1 : 0.85}
              fill="none"
            />
            {/* Period */}
            <Path
              d={arcPath(110, 110, 82, periodStartDeg + 2, periodStartDeg + periodSweep - 2)}
              stroke={c.primary}
              strokeWidth={selected === "period" ? 24 : 18}
              strokeLinecap="round"
              opacity={selected === "period" ? 1 : 0.9}
              fill="none"
            />

            {/* Ovulation marker */}
            <Circle cx={ovuPos.x} cy={ovuPos.y} r={7.5} fill={c.background} stroke={c.warning} strokeWidth={3} />

            {/* Today marker */}
            {needlePos && (
              <G>
                <Circle cx={needlePos.x} cy={needlePos.y} r={10} fill={c.foreground} opacity={0.22} />
                <Circle cx={needlePos.x} cy={needlePos.y} r={6} fill={c.foreground} stroke={c.background} strokeWidth={2} />
              </G>
            )}

            {/* Inner ring accent */}
            <Circle cx={110} cy={110} r={60} fill={c.card} stroke={c.border} strokeWidth={1.5} />
          </Svg>
        </View>
        <View className="pointer-events-none absolute inset-0 items-center justify-center">
          <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">
            {activeInfo.label}
          </Text>
          <Text className="text-h3 text-foreground">{activeInfo.days}</Text>
          {status.predictedStart ? (
            <Text className="text-caption text-muted-foreground">
              {"Next ~" + formatDay(status.predictedStart)}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Interactive Phase Selector Pills */}
      <View className="flex-row flex-wrap justify-center gap-1.5">
        {phases.map((p) => {
          const on = p.key === selected;
          return (
            <Pressable
              key={p.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setSelected(p.key)}
              className={
                "flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 active:opacity-80 " +
                (on ? "border-tertiary bg-background" : "border-border bg-background/40")
              }
            >
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
              <Text className={"text-caption " + (on ? "text-foreground" : "text-muted-foreground")}>
                {p.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="rounded-2xl border border-border bg-background/50 px-3.5 py-2.5">
        <Text className="text-caption leading-5 text-muted-foreground">{activeInfo.summary}</Text>
      </View>
    </Card>
  );
}

/* ───────────────────────────── Cycle Length Trend Chart ───────────────────────────── */

export function CycleTrendChart({
  cycles,
  onSelectStart,
}: {
  cycles: CycleStatus["cycles"];
  onSelectStart: (start: string) => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const recent = useMemo(() => cycles.slice(-6), [cycles]);
  const [picked, setPicked] = useState<number>(Math.max(0, recent.length - 1));
  if (!recent.length) return null;

  const active = recent[Math.min(picked, recent.length - 1)] ?? recent[recent.length - 1];
  const maxLen = Math.max(35, ...recent.map((x) => x.length ?? x.periodDays + 14));
  const chartW = 288;
  const chartH = 92;
  const barW = Math.min(32, Math.floor((chartW - 24) / Math.max(1, recent.length)) - 10);

  return (
    <Card>
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 gap-0.5">
          <Text className="text-h5">Cycle & period rhythm</Text>
          <Text className="text-caption text-muted-foreground">Tap any bar to inspect that cycle</Text>
        </View>
        <SmallButton
          icon="CalendarDays"
          label={formatDay(active.start)}
          onPress={() => onSelectStart(active.start)}
        />
      </View>

      <View className="items-center py-1">
        <View
          accessibilityRole="image"
          accessibilityLabel={`Bar chart of last ${recent.length} cycles`}
        >
          <Svg width={chartW} height={chartH} viewBox={`0 0 ${chartW} ${chartH}`}>
            <Line x1={8} y1={chartH - 14} x2={chartW - 8} y2={chartH - 14} stroke={c.chartGrid} strokeWidth={1} />
            <Line x1={8} y1={24} x2={chartW - 8} y2={24} stroke={c.chartGrid} strokeDasharray="3,4" strokeWidth={1} />
            {recent.map((item, idx) => {
              const step = (chartW - 24) / recent.length;
              const x = 12 + idx * step + (step - barW) / 2;
              const lenVal = item.length ?? Math.max(24, item.periodDays + 18);
              const totalH = Math.max(18, Math.round((lenVal / maxLen) * (chartH - 28)));
              const bleedH = Math.max(8, Math.round((item.periodDays / maxLen) * (chartH - 28)));
              const topY = chartH - 14 - totalH;
              const isSel = idx === Math.min(picked, recent.length - 1);
              return (
                <G key={item.start}>
                  <Rect
                    x={x}
                    y={topY}
                    width={barW}
                    height={totalH}
                    rx={6}
                    fill={isSel ? c.tertiary : c.muted}
                    opacity={item.length ? (isSel ? 0.45 : 0.75) : 0.35}
                  />
                  <Rect
                    x={x}
                    y={chartH - 14 - bleedH}
                    width={barW}
                    height={bleedH}
                    rx={6}
                    fill={c.primary}
                    opacity={isSel ? 1 : 0.85}
                  />
                </G>
              );
            })}
          </Svg>
        </View>
      </View>

      <View className="flex-row flex-wrap gap-1.5">
        {recent.map((item, idx) => {
          const on = idx === Math.min(picked, recent.length - 1);
          return (
            <Pressable
              key={item.start}
              accessibilityRole="button"
              onPress={() => setPicked(idx)}
              className={
                "rounded-full border px-2.5 py-1 " +
                (on ? "border-tertiary bg-secondary" : "border-border bg-background/40")
              }
            >
              <Text className={"text-caption " + (on ? "text-foreground" : "text-muted-foreground")}>
                {item.start.slice(5)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="flex-row flex-wrap gap-2">
        <Meta icon="Droplet" text={`${active.periodDays} day period`} />
        <Meta
          icon="Repeat"
          tone="gold"
          text={active.length ? `${active.length} day cycle` : "Current cycle"}
        />
        {active.ovulation ? <Meta icon="Egg" text={`Ovulated ${formatDay(active.ovulation)}`} /> : null}
      </View>
    </Card>
  );
}

/* ───────────────────────────── Pregnancy Progress Arc & Test Visual ───────────────────────────── */

export function PregnancyArc({
  week,
  dueDate,
  status,
}: {
  week: number;
  dueDate: string;
  status: string;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const clamped = Math.max(1, Math.min(40, week));
  const pct = clamped / 40;
  const trimester = clamped <= 13 ? "1st trimester" : clamped <= 27 ? "2nd trimester" : "3rd trimester";
  const weeksLeft = Math.max(0, 40 - clamped);
  const birth = getBirthFacts(dueDate);

  const sweep = Math.max(8, pct * 180);
  const endAngle = -90 + sweep;
  const start = polar(120, 110, 86, -90);
  const end = polar(120, 110, 86, endAngle);
  const dProg = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A 86 86 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  const dTrack = `M 34 110 A 86 86 0 0 1 206 110`;

  return (
    <Card glow>
      <View className="items-center gap-2">
        <View
          accessibilityRole="image"
          accessibilityLabel={`Pregnancy progress: week ${clamped} of 40, ${trimester}`}
        >
          <Svg width={240} height={126} viewBox="0 0 240 126">
            <Path d={dTrack} stroke={c.muted} strokeWidth={16} strokeLinecap="round" fill="none" />
            <Path d={dProg} stroke={c.tertiary} strokeWidth={16} strokeLinecap="round" fill="none" />
            <Circle cx={end.x} cy={end.y} r={8} fill={c.primary} stroke={c.background} strokeWidth={2.5} />
          </Svg>
        </View>
        <View className="-mt-14 items-center gap-0.5">
          <Text className="text-caption uppercase tracking-[1.4px] text-tertiary">{trimester}</Text>
          <Text className="text-h1 text-foreground">{`Week ${clamped}`}</Text>
          <Text className="text-caption text-muted-foreground">
            {weeksLeft === 0 ? "Right around the due date" : `${weeksLeft} weeks to go`}
            {status === "paused" ? " · Paused" : ""}
          </Text>
        </View>
      </View>

      {birth && (
        <View className="mt-2 flex-row flex-wrap justify-center gap-2">
          <Meta icon="Gem" tone="gold" text={`${birth.month} · ${birth.birthstone}`} />
          <Meta icon="Flower2" text={birth.flower} />
          <Meta icon="Star" text={`${birth.zodiac} ${birth.zodiac_symbol}`} />
        </View>
      )}
    </Card>
  );
}

export function TestStripVisual({ result }: { result: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const isPos = result === "positive";
  const isFaint = result === "faint";
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`Test strip showing ${result}`}
      className="items-center justify-center"
    >
      <Svg width={44} height={18} viewBox="0 0 44 18">
        <Rect x={1} y={2} width={42} height={14} rx={7} fill={c.muted} stroke={c.border} strokeWidth={1} />
        <Rect x={12} y={4} width={20} height={10} rx={3} fill={c.background} />
        {/* Control line */}
        <Line x1={18} y1={5.5} x2={18} y2={12.5} stroke={c.primary} strokeWidth={2} strokeLinecap="round" />
        {/* Test line */}
        {(isPos || isFaint) && (
          <Line
            x1={25}
            y1={5.5}
            x2={25}
            y2={12.5}
            stroke={c.primary}
            strokeWidth={2}
            strokeLinecap="round"
            opacity={isFaint ? 0.42 : 1}
          />
        )}
      </Svg>
    </View>
  );
}
