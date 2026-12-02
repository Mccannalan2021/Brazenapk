import React from "react";
import { View } from "react-native";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";
import { useTheme } from "~/theming/ThemeProvider";
import { Hint, Text } from "./ui";

/** One face across all ten levels: wider smile, rosier cheeks and more sweat. */
export function DesireGauge({
  level,
  label,
  compact = false,
}: {
  level: number | null;
  label: string;
  /** Small face with the level only — for summary cards. */
  compact?: boolean;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const n = level ?? 1;
  const smile = 86 + n * 2;
  const drops = level === null ? 0 : Math.floor(n / 3);
  return (
    <View
      className={compact ? "items-center gap-1" : "items-center gap-3 py-2"}
      accessibilityRole="image"
      accessibilityLabel={
        label + (level === null ? ": Not shared" : ": " + level + " out of 10, self-reported")
      }
    >
      <Svg width={compact ? 76 : 144} height={compact ? 76 : 144} viewBox="0 0 144 144">
        <Circle cx={72} cy={73} r={52} fill={level === null ? c.muted : c.tertiary} />
        <Ellipse
          cx={44}
          cy={84}
          rx={9 + n / 3}
          ry={5 + n / 4}
          fill={c.primary}
          opacity={level === null ? 0 : 0.1 + n * 0.035}
        />
        <Ellipse
          cx={100}
          cy={84}
          rx={9 + n / 3}
          ry={5 + n / 4}
          fill={c.primary}
          opacity={level === null ? 0 : 0.1 + n * 0.035}
        />
        {n < 6 ? (
          <>
            <Ellipse
              cx={53}
              cy={63}
              rx={3.5}
              ry={5}
              fill={level === null ? c.mutedForeground : c.tertiaryForeground}
            />
            <Ellipse
              cx={91}
              cy={63}
              rx={3.5}
              ry={5}
              fill={level === null ? c.mutedForeground : c.tertiaryForeground}
            />
          </>
        ) : (
          <>
            <Path
              d="M 44 65 Q 53 52 62 65"
              fill="none"
              stroke={c.tertiaryForeground}
              strokeWidth={4}
              strokeLinecap="round"
            />
            <Path
              d="M 82 65 Q 91 52 100 65"
              fill="none"
              stroke={c.tertiaryForeground}
              strokeWidth={4}
              strokeLinecap="round"
            />
          </>
        )}
        <Path
          d={level === null ? "M 56 89 L 88 89" : "M 51 84 Q 72 " + smile + " 93 84"}
          fill="none"
          stroke={level === null ? c.mutedForeground : c.tertiaryForeground}
          strokeWidth={4}
          strokeLinecap="round"
        />
        {drops >= 1 && (
          <Path
            d="M 111 27 C 109 35 102 41 103 46 C 104 55 116 55 117 46 C 118 41 113 34 111 27 Z"
            fill={c.secondaryForeground}
          />
        )}
        {drops >= 2 && (
          <Path
            d="M 31 36 C 29 42 24 47 25 51 C 26 58 35 58 36 51 C 37 47 33 42 31 36 Z"
            fill={c.secondaryForeground}
          />
        )}
        {drops >= 3 && (
          <Path
            d="M 124 65 C 122 71 117 76 118 80 C 119 87 128 87 129 80 C 130 76 126 71 124 65 Z"
            fill={c.secondaryForeground}
          />
        )}
      </Svg>
      {compact ? (
        <Text className="text-h6 text-secondary-foreground">
          {level === null ? "Not shared" : level + " / 10"}
        </Text>
      ) : (
        <>
          <Text className="text-h2">{level === null ? "Not shared" : level + " / 10"}</Text>
          <View className="w-full flex-row gap-1" accessible={false}>
            {Array.from({ length: 10 }, (_, i) => (
              <View
                key={i}
                className={
                  level !== null && i < level
                    ? "h-2 flex-1 rounded-full bg-primary"
                    : "h-2 flex-1 rounded-full bg-muted"
                }
              />
            ))}
          </View>
          <View className="w-full flex-row justify-between" accessible={false}>
            <Hint>1 · A little spark</Hint>
            <Hint>10 · Very turned on</Hint>
          </View>
        </>
      )}
    </View>
  );
}
