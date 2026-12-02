import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import Svg, { Circle, Ellipse, Path, Polygon, Rect } from "react-native-svg";
import { Action, ErrorBox, Hint, Sheet, Text, useThemeVars } from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { buzz } from "~/lib/bm/haptics";
import { type Gender, nameSize } from "~/lib/bm/baby-names";
import type { BabyNameDuel, DuelCandidate } from "~/lib/bm/baby-name-duels";

/** Ribbon colours as whole class names (Tailwind only sees full strings). */
export const RIBBON = {
  girl: {
    text: "text-ribbonGirl",
    fill: "bg-ribbonGirl",
    fg: "text-ribbonGirl-foreground",
    soft: "bg-ribbonGirl/15",
    wash: "bg-ribbonGirl/10",
    border: "border-ribbonGirl",
    edge: "border-ribbonGirl/45",
  },
  boy: {
    text: "text-ribbonBoy",
    fill: "bg-ribbonBoy",
    fg: "text-ribbonBoy-foreground",
    soft: "bg-ribbonBoy/15",
    wash: "bg-ribbonBoy/10",
    border: "border-ribbonBoy",
    edge: "border-ribbonBoy/45",
  },
} as const;

export function useRibbonColor(gender: Gender) {
  const { theme } = useTheme();
  return gender === "girl" ? theme.colors.ribbonGirl : theme.colors.ribbonBoy;
}

/** A tied bow in the name's ribbon colour: pink for girls, blue for boys. Decorative. */
export function Bow({ gender, size = 64 }: { gender: Gender; size?: number }) {
  const { theme } = useTheme();
  const fill = gender === "girl" ? theme.colors.ribbonGirl : theme.colors.ribbonBoy;
  const shade = theme.colors.overlay;
  const shine = theme.colors.primaryForeground;
  return (
    <View aria-hidden className="pointer-events-none">
      <Svg width={size} height={size * 0.6} viewBox="0 0 120 72">
        <Path d="M54 39 L35 67 L43.5 63.5 L47 72 L63 41 Z" fill={fill} />
        <Path d="M66 39 L85 67 L76.5 63.5 L73 72 L57 41 Z" fill={fill} />
        <Path d="M66 39 L85 67 L76.5 63.5 L73 72 L57 41 Z" fill={shade} opacity={0.16} />
        <Path d="M58 30 C46 10 14 0 10 18 C7 32 30 44 58 38 Z" fill={fill} />
        <Path d="M62 30 C74 10 106 0 110 18 C113 32 90 44 62 38 Z" fill={fill} />
        <Path d="M56 32 C45 21 27 15 23 22 C21 28 36 35 56 36 Z" fill={shade} opacity={0.26} />
        <Path d="M64 32 C75 21 93 15 97 22 C99 28 84 35 64 36 Z" fill={shade} opacity={0.26} />
        <Path
          d="M17 15 C22 8 32 7 40 11"
          stroke={shine}
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
          opacity={0.45}
        />
        <Path
          d="M80 11 C88 7 98 8 103 15"
          stroke={shine}
          strokeWidth={3}
          strokeLinecap="round"
          fill="none"
          opacity={0.28}
        />
        <Rect x={51} y={25} width={18} height={17} rx={6} fill={fill} />
        <Rect x={51} y={25} width={18} height={17} rx={6} fill={shade} opacity={0.14} />
        <Ellipse cx={56.5} cy={30} rx={3.2} ry={2} fill={shine} opacity={0.55} />
      </Svg>
    </View>
  );
}

/** Delicate corner SVG filigree flourish for baby name cards. Decorative. */
export function CardFiligree({ gender }: { gender: Gender }) {
  const { theme } = useTheme();
  const accent = gender === "girl" ? theme.colors.ribbonGirl : theme.colors.ribbonBoy;
  const gold = theme.colors.tertiary;
  return (
    <View aria-hidden style={styles.filigreeWrap} className="pointer-events-none">
      <Svg width="100%" height="100%" viewBox="0 0 320 340" preserveAspectRatio="none">
        {/* Top-left flourish */}
        <Path
          d="M 18 46 C 18 24 24 18 46 18"
          stroke={gold}
          strokeWidth={1.6}
          strokeLinecap="round"
          fill="none"
          opacity={0.55}
        />
        <Circle cx={18} cy={52} r={2} fill={accent} opacity={0.6} />
        {/* Top-right flourish */}
        <Path
          d="M 302 46 C 302 24 296 18 274 18"
          stroke={gold}
          strokeWidth={1.6}
          strokeLinecap="round"
          fill="none"
          opacity={0.55}
        />
        <Circle cx={302} cy={52} r={2} fill={accent} opacity={0.6} />
        {/* Bottom-left flourish */}
        <Path
          d="M 18 282 C 18 304 24 310 46 310"
          stroke={gold}
          strokeWidth={1.5}
          strokeLinecap="round"
          fill="none"
          opacity={0.4}
        />
        {/* Bottom-right flourish */}
        <Path
          d="M 302 282 C 302 304 296 310 274 310"
          stroke={gold}
          strokeWidth={1.5}
          strokeLinecap="round"
          fill="none"
          opacity={0.4}
        />
      </Svg>
    </View>
  );
}

/** Gold heirloom crest around a decided name's crown. Decorative. */
export function CrownCrest({ gender, size = 68 }: { gender: Gender; size?: number }) {
  const { theme } = useTheme();
  const gold = theme.colors.tertiary;
  const ribbon = gender === "girl" ? theme.colors.ribbonGirl : theme.colors.ribbonBoy;
  return (
    <View aria-hidden className="pointer-events-none items-center justify-center">
      <Svg width={size} height={size} viewBox="0 0 80 80">
        <Circle cx={40} cy={40} r={34} stroke={gold} strokeWidth={1.5} strokeDasharray="3,3" fill="none" opacity={0.7} />
        <Circle cx={40} cy={40} r={27} fill={gold} opacity={0.14} />
        <Polygon
          points="20,48 24,28 34,37 40,23 46,37 56,28 60,48"
          fill={gold}
          stroke={gold}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        <Rect x={20} y={51} width={40} height={5} rx={2.5} fill={ribbon} />
        <Circle cx={40} cy={21} r={2.8} fill={ribbon} />
        <Circle cx={24} cy={26} r={2.2} fill={gold} />
        <Circle cx={56} cy={26} r={2.2} fill={gold} />
      </Svg>
    </View>
  );
}

/** Faceted numerology gem medallion for name stones. Decorative. */
export function GemMedallion({ number, size = 44 }: { number: number; size?: number }) {
  const { theme } = useTheme();
  const gold = theme.colors.tertiary;
  return (
    <View className="items-center justify-center" style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Polygon
          points="24,3 42,14 42,34 24,45 6,34 6,14"
          fill={gold}
          opacity={0.16}
          stroke={gold}
          strokeWidth={1.8}
        />
        <Polygon
          points="24,8 37,16 37,32 24,40 11,32 11,16"
          fill="none"
          stroke={gold}
          strokeWidth={0.9}
          opacity={0.6}
        />
      </Svg>
      <View style={styles.gemCenter} className="pointer-events-none">
        <Text className="text-h5 text-tertiary">{String(number)}</Text>
      </View>
    </View>
  );
}

/** "Girl" / "Boy" on its own ribbon colour. */
export function RibbonTag({ gender, label }: { gender: Gender; label?: string }) {
  const r = RIBBON[gender];
  return (
    <View className={"flex-row items-center gap-1 rounded-full px-2.5 py-1 " + r.fill}>
      <Text className={"text-caption " + r.fg}>
        {label ?? (gender === "girl" ? "Girl" : "Boy")}
      </Text>
    </View>
  );
}

/** The name itself, set big in the headline face and sized to stay on one line. */
export function NameWord({
  name,
  gender,
  size,
  lines = 1,
  plain = false,
  center = true,
}: {
  name: string;
  gender: Gender;
  size?: number;
  lines?: 1 | 2;
  /** Foreground ink instead of the ribbon colour. */
  plain?: boolean;
  center?: boolean;
}) {
  const s = size ?? nameSize(name);
  return (
    <Text
      numberOfLines={lines}
      adjustsFontSizeToFit={lines === 1}
      minimumFontScale={0.5}
      className={
        "max-w-full text-h1 web:break-words " +
        (plain ? "text-foreground" : RIBBON[gender].text) +
        (center ? " text-center" : "")
      }
      style={{ fontSize: s, lineHeight: Math.round(s * 1.22) }}
    >
      {name}
    </Text>
  );
}

/** Respect the phone's "reduce motion" setting. */
export function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS === "web" && typeof globalThis.matchMedia === "function") {
      const preference = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => setReduce(preference.matches);
      update();
      preference.addEventListener("change", update);
      return () => preference.removeEventListener("change", update);
    }
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduce(v);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}

const NATIVE = Platform.OS !== "web";
type Particle = { dx: number; dy: number; rot: number; scale: number; heart: boolean };
const spread = (n: number, reach: number): Particle[] =>
  Array.from({ length: n }, (_, i) => {
    const angle = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const d = reach * (0.6 + Math.random() * 0.45);
    return {
      dx: Math.cos(angle) * d,
      dy: Math.sin(angle) * d * 0.85 - 12,
      rot: (Math.random() - 0.5) * 150,
      scale: 0.55 + Math.random() * 0.5,
      heart: i % 3 === 1,
    };
  });

/**
 * A burst of little bows and hearts in the ribbon's colour. Plays each time `trigger` goes up
 * (never on 0); stays still when the phone asks for less motion.
 */
export function RibbonBurst({
  gender,
  trigger,
  reach = 130,
}: {
  gender: Gender;
  trigger: number;
  reach?: number;
}) {
  const reduce = useReducedMotion();
  const p = useRef(new Animated.Value(0)).current;
  const color = useRibbonColor(gender);
  const [parts, setParts] = useState<Particle[]>([]);
  useEffect(() => {
    if (!trigger || reduce) return;
    setParts(spread(14, reach));
    p.setValue(0);
    const run = Animated.timing(p, {
      toValue: 1,
      duration: 1100,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE,
    });
    run.start(({ finished }) => {
      if (finished) setParts([]);
    });
    return () => run.stop();
  }, [trigger, reduce, reach, p]);
  if (!parts.length) return null;
  return (
    <View aria-hidden style={styles.burst}>
      {parts.map((q, i) => (
        <Animated.View
          key={trigger + ":" + i}
          style={[
            styles.particle,
            {
              opacity: p.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, q.dx] }) },
                {
                  translateY: p.interpolate({
                    inputRange: [0, 0.65, 1],
                    outputRange: [0, q.dy, q.dy + 26],
                  }),
                },
                {
                  rotate: p.interpolate({
                    inputRange: [0, 1],
                    outputRange: ["0deg", q.rot + "deg"],
                  }),
                },
                {
                  scale: p.interpolate({
                    inputRange: [0, 0.25, 1],
                    outputRange: [0.2, q.scale, q.scale * 0.85],
                  }),
                },
              ],
            },
          ]}
        >
          {q.heart ? (
            <LucideIcon name="Heart" size={16} color={color} fill={color} />
          ) : (
            <Bow gender={gender} size={30} />
          )}
        </Animated.View>
      ))}
    </View>
  );
}

/** A round icon button for the card deck. */
export function RoundButton({
  icon,
  label,
  caption,
  onPress,
  size = 56,
  tone = "outline",
  disabled = false,
}: {
  icon: IconName;
  label: string;
  caption: string;
  onPress: () => void;
  size?: number;
  tone?: "outline" | "primary" | "quiet";
  disabled?: boolean;
}) {
  const box =
    tone === "primary"
      ? "bg-primary border-primary"
      : tone === "quiet"
        ? "bg-muted border-border"
        : "bg-card border-border";
  const ink =
    tone === "primary"
      ? "text-primary-foreground"
      : tone === "quiet"
        ? "text-muted-foreground"
        : "text-foreground";
  const glyph = Math.round(size * 0.42);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      className={
        "items-center gap-1 rounded-xl px-1 active:opacity-80 web:hover:opacity-90 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-40" : "")
      }
    >
      <View
        className={"items-center justify-center rounded-full border-2 " + box}
        style={{ width: size, height: size }}
      >
        <LucideIcon name={icon} className={ink} size={glyph} />
      </View>
      <Text className="text-caption text-foreground">{caption}</Text>
    </Pressable>
  );
}

/** Two taps for things that are hard to undo: the first arms it for a few seconds. */
export function ConfirmAction({
  label,
  confirmLabel,
  onConfirm,
  icon,
  danger = false,
  disabled = false,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Action
      secondary={!danger}
      danger={danger}
      icon={icon}
      disabled={disabled}
      label={armed ? confirmLabel : label}
      onPress={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
    />
  );
}

export type Party = {
  kind: "match" | "decided";
  name: { id: string; name: string; gender: Gender };
  /** Other new matches that arrived together with this one. */
  more?: number;
};

/** "It's a match! 💞" and "It's decided! 👑", with a ribbon burst and a happy buzz. */
export function Celebration({
  party,
  onClose,
  onOpen,
}: {
  party: Party | null;
  onClose: () => void;
  /** Open the name's page. */
  onOpen: (id: string) => void;
}) {
  const themeVars = useThemeVars();
  const reduce = useReducedMotion();
  const [burst, setBurst] = useState(0);
  const pop = useRef(new Animated.Value(1)).current;
  const key = party ? party.kind + ":" + party.name.id : "";
  useEffect(() => {
    if (!key) return;
    setBurst((b) => b + 1);
    buzz("success");
    if (reduce) return;
    pop.setValue(0.84);
    Animated.spring(pop, {
      toValue: 1,
      friction: 5,
      tension: 140,
      useNativeDriver: NATIVE,
    }).start();
  }, [key, reduce, pop]);
  const last = useRef(party);
  if (party) last.current = party;
  const p = party ?? last.current;
  if (!p) return null;
  const decided = p.kind === "decided";
  return (
    <Modal visible={!!party} transparent animationType={reduce ? "none" : "fade"} onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/70 px-6" style={themeVars}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <Animated.View style={[styles.pop, { transform: [{ scale: pop }] }]}>
          <View
            accessibilityViewIsModal
            className={
              "w-full max-w-sm items-center gap-3 rounded-[32px] border-2 bg-background px-6 pb-6 pt-8 " +
              (decided ? "border-tertiary/60" : RIBBON[p.name.gender].edge)
            }
          >
            <RibbonBurst gender={p.name.gender} trigger={burst} reach={150} />
            {decided ? (
              <CrownCrest gender={p.name.gender} size={92} />
            ) : (
              <Bow gender={p.name.gender} size={108} />
            )}
            <Text accessibilityRole="header" className="text-center text-h2">
              {decided ? "It’s decided! 👑" : "It’s a match! 💞"}
            </Text>
            <NameWord name={p.name.name} gender={p.name.gender} size={nameSize(p.name.name, 48)} />
            <Text className="text-center text-body leading-6 text-muted-foreground">
              {decided
                ? "You both crowned " + p.name.name + ". That’s the one."
                : "You both hearted " + p.name.name + " — it’s in your catalog now."}
            </Text>
            {!!p.more && (
              <Hint>
                {"…and " + p.more + (p.more === 1 ? " more new match" : " more new matches") + "."}
              </Hint>
            )}
            <View className="w-full gap-2 pt-2">
              <Action
                icon={decided ? "Crown" : "BookOpen"}
                label={"Open " + p.name.name + "’s page"}
                onPress={() => onOpen(p.name.id)}
              />
              <Action secondary label="Keep playing" onPress={onClose} />
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** A shared, live head-to-head tournament. The first tap settles each round on both phones. */
export function DuelSheet({
  open,
  session,
  loading,
  remoteError,
  partner,
  onChoose,
  onRestart,
  onAbandon,
  onClose,
  onCrown,
}: {
  open: boolean;
  session: BabyNameDuel | null;
  loading: boolean;
  remoteError: string;
  partner: string;
  onChoose: (nameId: string, round: number) => Promise<unknown>;
  onRestart: (session: BabyNameDuel) => void;
  onAbandon: () => Promise<unknown>;
  onClose: () => void;
  onCrown?: (name: DuelCandidate) => Promise<void>;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const transitioning = useRef(false);
  const observed = useRef<{ id: string; version: number } | null>(null);
  const choiceMotion = useRef(new Animated.Value(0)).current;
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!session) return;
    if (observed.current?.id !== session.id) {
      observed.current = { id: session.id, version: session.version };
      return;
    }
    if (observed.current.version === session.version) return;
    observed.current.version = session.version;
    setPickedId(null);
    setBusy(false);
    setError("");
    transitioning.current = false;
    choiceMotion.stopAnimation();
    choiceMotion.setValue(0);
    if (session.status === "completed") buzz("success");
  }, [session, choiceMotion]);

  useEffect(() => () => choiceMotion.stopAnimation(), [choiceMotion]);

  const champion = session?.status === "completed" ? session.champion : null;
  const left = session?.status === "active" ? session.pool[0] : undefined;
  const right = session?.status === "active" ? session.pool[1] : undefined;
  const round = session?.round_number ?? 1;
  const poolSize = session?.pool.length ?? 0;
  const totalRounds = Math.max((session?.candidate_count ?? 2) - 1, 1);
  const roundsWon = champion ? totalRounds : Math.min(round - 1, totalRounds);
  const progress = Math.round((roundsWon / totalRounds) * 100);

  const pickWinner = async (winner: DuelCandidate) => {
    if (transitioning.current || busy || !session) return;
    transitioning.current = true;
    setPickedId(winner.id);
    setBusy(true);
    setError("");
    buzz("tap");
    const submit = async () => {
      try {
        await onChoose(winner.id, session.round_number);
      } catch (e) {
        setError(e instanceof Error ? e.message : "That pick didn’t land. Try again.");
        setPickedId(null);
        setBusy(false);
        transitioning.current = false;
        choiceMotion.setValue(0);
      }
    };
    if (reduce) return void (await submit());
    choiceMotion.setValue(0);
    Animated.timing(choiceMotion, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE,
    }).start(({ finished }) => {
      if (finished) void submit();
    });
  };

  const title = champion
    ? "Your champion"
    : session?.status === "abandoned"
      ? "That’s a wrap"
      : session
        ? `Round ${round}`
        : "Live name duel";
  const sourceLabel = session?.source_type === "personal" ? "Your hearted names" : "Your shared matches";

  return (
    <Sheet open={open} onClose={onClose} eyebrow={session ? sourceLabel : "Name Picker"} title={title}>
      {champion ? (
        <View className="items-center gap-4 py-2">
          <View className="relative w-full items-center gap-3 overflow-visible rounded-[30px] border border-tertiary/50 bg-card px-5 py-6">
            <RibbonBurst gender={champion.gender} trigger={session?.version ?? 0} reach={170} />
            <Text className="text-center text-h5 text-tertiary">And the winner is…</Text>
            <CrownCrest gender={champion.gender} size={96} />
            <NameWord name={champion.name} gender={champion.gender} size={nameSize(champion.name, 48)} />
            {!!champion.meaning && (
              <Text className="text-center text-body leading-6 text-muted-foreground">
                {"“" + champion.meaning + "”"}
              </Text>
            )}
          </View>
          <Hint>
            {session?.source_type === "personal"
              ? `Your pick beat every challenger. ${partner} saw the names you brought into this duel; your lists stay untouched.`
              : "Your champion made it through every round. You can still crown separately, in secret."}
          </Hint>
          <ErrorBox message={error || remoteError} />
          <View className="w-full gap-2">
            {session?.source_type === "shared" && onCrown ? (
              <Action
                icon="Crown"
                label={`Secretly crown ${champion.name}`}
                onPress={() => void onCrown(champion).catch((e) => setError(e instanceof Error ? e.message : "The crown didn’t save."))}
              />
            ) : null}
            <Action secondary icon="RotateCcw" label="Run the tournament again" onPress={() => session && onRestart(session)} />
            <Action secondary label="Close" onPress={onClose} />
          </View>
        </View>
      ) : session?.status === "abandoned" ? (
        <View className="gap-4">
          <Hint>This session has been retired. The names are still right where you left them.</Hint>
          <ErrorBox message={remoteError} />
          <Action icon="RotateCcw" label="Start this duel again" onPress={() => onRestart(session)} />
          <Action secondary label="Close" onPress={onClose} />
        </View>
      ) : left && right && session ? (
        <View className="gap-4">
          <View className="gap-2 rounded-2xl border border-tertiary/35 bg-card px-4 py-3">
            <View className="flex-row items-center justify-between gap-3">
              <Text className="text-h5">Round {round} of {totalRounds}</Text>
              <Text className="text-caption text-tertiary">
                {poolSize === 1 ? "1 name left" : poolSize + " names left"}
              </Text>
            </View>
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Tournament progress"
              accessibilityValue={{ min: 0, max: 100, now: progress }}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <View className="h-full rounded-full bg-tertiary" style={{ width: `${progress}%` as `${number}%` }} />
            </View>
            <Text accessibilityLiveRegion="polite" className="text-center text-caption leading-5 text-muted-foreground">
              {poolSize + " " + (poolSize === 1 ? "name is" : "names are") + " still in the ring. Pick the one that stays."}
            </Text>
          </View>
          <View className="relative flex-row items-stretch gap-2">
            {[left, right].map((candidate) => {
              const ribbon = RIBBON[candidate.gender];
              const isWinner = pickedId === candidate.id;
              const opacity = choiceMotion.interpolate({ inputRange: [0, 1], outputRange: [1, isWinner ? 1 : 0.18] });
              const scale = choiceMotion.interpolate({ inputRange: [0, 1], outputRange: [1, isWinner ? 1.055 : 0.92] });
              const lift = choiceMotion.interpolate({ inputRange: [0, 1], outputRange: [0, isWinner ? -7 : 10] });
              return (
                <Animated.View key={candidate.id} style={[styles.duelChoice, { opacity, transform: [{ translateY: lift }, { scale }] }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Advance ${candidate.name} to the next round`}
                    accessibilityHint="The first tap settles this round for both phones."
                    accessibilityState={{ disabled: !!pickedId || busy }}
                    disabled={!!pickedId || busy}
                    onPress={() => void pickWinner(candidate)}
                    className={
                      "min-h-48 flex-1 items-center justify-center gap-2 overflow-hidden rounded-[26px] border-2 bg-card px-2 py-4 active:opacity-85 web:hover:opacity-95 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                      ribbon.edge
                    }
                  >
                    <View className={"absolute inset-x-3 top-0 h-1.5 rounded-b-full " + ribbon.fill} />
                    <Bow gender={candidate.gender} size={40} />
                    <NameWord name={candidate.name} gender={candidate.gender} size={nameSize(candidate.name, 30)} lines={2} />
                    {!!candidate.meaning && (
                      <Text numberOfLines={2} className="text-center text-[11px] leading-4 text-muted-foreground">
                        {"“" + candidate.meaning + "”"}
                      </Text>
                    )}
                  </Pressable>
                </Animated.View>
              );
            })}
            <View aria-hidden className="pointer-events-none absolute inset-0 items-center justify-center">
              <View className="h-9 w-9 items-center justify-center rounded-full border border-tertiary/50 bg-background">
                <Text className="text-caption text-tertiary">VS</Text>
              </View>
            </View>
          </View>
          <Text className="text-center text-caption leading-5 text-muted-foreground">
            First tap locks the round for both phones. The name that loses stays on its source list.
          </Text>
          <ErrorBox message={error || remoteError} />
          <ConfirmAction
            label="End this duel"
            confirmLabel="Tap again to end it"
            onConfirm={() => void onAbandon().catch((e) => setError(e instanceof Error ? e.message : "This duel couldn’t end yet."))}
            icon="X"
            disabled={busy}
          />
        </View>
      ) : loading ? (
        <Hint>Getting the names into the ring…</Hint>
      ) : (
        <View className="gap-3">
          <Hint>{`Waiting for ${partner} to bring the names into the ring.`}</Hint>
          <ErrorBox message={remoteError || error} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  burst: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none",
  },
  duelChoice: { flex: 1 },
  particle: { position: "absolute" },
  pop: { width: "100%", maxWidth: 384, alignItems: "center" },
  filigreeWrap: {
    ...StyleSheet.absoluteFill,
  },
  gemCenter: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
});
