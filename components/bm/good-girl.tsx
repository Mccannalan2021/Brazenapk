import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View } from "react-native";
import { Card, ErrorBox, Eyebrow, Figure, Hint, Text, formatWhen } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { levelTitle, useGoodGirlLevel } from "~/lib/bm/good-girl";

/**
 * Her Good Girl level. She sees a live bar; He gets a slider he can drag anywhere (0–100).
 * The value saves when he lets go and reaches her screen about a second later.
 */
export function GoodGirlLevelCard() {
  const bm = useBM();
  const { level, updatedAt, canSet, save, error } = useGoodGirlLevel();
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  // While he drags, show his finger's value; otherwise the saved/live one.
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? level ?? 0;
  const set = level !== null;
  return (
    <Card glow>
      <View className="flex-row items-end justify-between gap-3">
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Eyebrow>Good Girl level</Eyebrow>
            <LiveDot />
          </View>
          <Text className="text-h4" numberOfLines={2}>
            {set || dragging !== null
              ? levelTitle(shown)
              : canSet
                ? "Not set yet"
                : "Waiting on " + his}
          </Text>
        </View>
        <View className="flex-row items-baseline gap-0.5">
          <Figure value={Math.round(shown)} size={40} className="text-tertiary" />
          <Text className="text-h5 text-tertiary">%</Text>
        </View>
      </View>
      {canSet ? (
        <LevelSlider
          value={shown}
          label={her + "’s Good Girl level"}
          onDrag={setDragging}
          onCommit={(v) => {
            setDragging(null);
            void save(v);
          }}
        />
      ) : (
        <LevelBar value={shown} />
      )}
      <ErrorBox message={error} />
      <Hint>
        {canSet
          ? "Slide it wherever she deserves. She sees it the moment you let go."
          : set
            ? "Set by " +
              his +
              (updatedAt ? " · " + formatWhen(updatedAt) : "") +
              ". Only he moves it."
            : "Only " + his + " decides where this sits. Be good."}
      </Hint>
    </Card>
  );
}

/** Small breathing dot: this bar is live. */
function LiveDot() {
  const pulse = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(pulse, {
          toValue: 0.4,
          duration: 900,
          useNativeDriver: Platform.OS !== "web",
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View className="flex-row items-center gap-1" accessibilityLabel="Live">
      <Animated.View style={{ opacity: pulse }}>
        <View className="h-2 w-2 rounded-full bg-success" />
      </Animated.View>
      <Text className="text-caption text-success">Live</Text>
    </View>
  );
}

/** Her read-only bar; glides to each new value. */
function LevelBar({ value }: { value: number }) {
  const width = useRef(new Animated.Value(value)).current;
  useEffect(() => {
    Animated.timing(width, { toValue: value, duration: 700, useNativeDriver: false }).start();
  }, [value, width]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Good Girl level"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value) }}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className="h-4 overflow-hidden rounded-full bg-muted"
    >
      <Animated.View
        style={{
          ...styles.fill,
          width: width.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }),
        }}
      >
        <View className="h-full w-full rounded-full bg-tertiary" />
      </Animated.View>
    </View>
  );
}

/** His slider: drag or tap anywhere on the track; − / + nudge by 5 for precision. */
export function LevelSlider({
  value,
  label,
  onDrag,
  onCommit,
  min = 0,
  step = 5,
}: {
  value: number;
  label: string;
  onDrag: (v: number) => void;
  onCommit: (v: number) => void;
  min?: number;
  step?: number;
}) {
  const track = useRef<View>(null);
  const geo = useRef({ left: 0, width: 1 });
  const last = useRef(value);
  const handlers = useRef({ onDrag, onCommit });
  handlers.current = { onDrag, onCommit };
  const measure = () =>
    track.current?.measureInWindow((x, _y, w) => {
      geo.current = { left: x, width: Math.max(1, w) };
    });
  const responder = useMemo(() => {
    const at = (x: number) =>
      Math.min(100, Math.max(min, Math.round(((x - geo.current.left) / geo.current.width) * (100 - min) + min)));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Keep the gesture even if the page wants to scroll.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_e, g) => {
        const x0 = g.x0;
        track.current?.measureInWindow((x, _y, w) => {
          geo.current = { left: x, width: Math.max(1, w) };
          last.current = at(x0);
          handlers.current.onDrag(last.current);
        });
      },
      onPanResponderMove: (_e, g) => {
        last.current = at(g.moveX);
        handlers.current.onDrag(last.current);
      },
      onPanResponderRelease: () => handlers.current.onCommit(last.current),
      onPanResponderTerminate: () => handlers.current.onCommit(last.current),
    });
  }, [min]);
  const nudge = (d: number) => onCommit(Math.min(100, Math.max(min, Math.round(value) + d)));
  const percent = ((value - min) / (100 - min)) * 100;
  return (
    <View className="flex-row items-center gap-3">
      <Nudge icon="Minus" label={"Lower by " + step} onPress={() => nudge(-step)} />
      <View
        ref={track}
        onLayout={measure}
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{
          min,
          max: 100,
          now: Math.round(value),
          text: Math.round(value) + "%",
        }}
        role="slider"
        aria-valuemin={min}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === "increment" ? step : -step)}
        style={styles.track}
        className="flex-1 justify-center web:cursor-pointer"
      >
        <View className="h-4 overflow-hidden rounded-full bg-muted">
          <View className="h-full rounded-full bg-tertiary" style={{ width: `${percent}%` }} />
        </View>
        <View
          pointerEvents="none"
          style={[styles.thumb, { left: `${percent}%` }]}
          className="items-center justify-center rounded-full border-2 border-tertiary bg-background"
        >
          <LucideIcon name="Heart" className="h-3.5 w-3.5 text-tertiary" />
        </View>
      </View>
      <Nudge icon="Plus" label={"Raise by " + step} onPress={() => nudge(step)} />
    </View>
  );
}

function Nudge({
  icon,
  label,
  onPress,
}: {
  icon: "Minus" | "Plus";
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className="h-9 w-9 items-center justify-center rounded-full border border-border bg-card active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <LucideIcon name={icon} className="h-4 w-4 text-foreground" />
    </Pressable>
  );
}

const THUMB = 30;
const styles = StyleSheet.create({
  fill: { height: "100%" },
  track: { height: 44 },
  thumb: {
    position: "absolute",
    width: THUMB,
    height: THUMB,
    marginLeft: -THUMB / 2,
    top: (44 - THUMB) / 2,
  },
});
