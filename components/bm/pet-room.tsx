import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { Circle, G, Defs, Ellipse, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useTheme } from "~/theming/ThemeProvider";
import { decor, rooms } from "~/lib/bm/pet-world";
import { type PetStatus } from "~/lib/bm/data";
import { petFromServer } from "~/lib/bm/pet";
import { lookFromServer } from "~/lib/bm/pet-shop";
import { buzz } from "~/lib/bm/haptics";
import { PetAvatar } from "./pet-wardrobe";
import { Hint, Text } from "./ui";
import { Buttons } from "./pet-arcade";

const styles = StyleSheet.create({
  prop: { fontSize: 46, lineHeight: 62 },
  furniture: { fontSize: 42, lineHeight: 60 },
  sound: { width: 1, height: 1, opacity: 0 },
});

function Interior({ room, wall }: { room: number; wall: number }) {
  const {
    theme: { colors: c },
  } = useTheme();
  const hour = new Date().getHours(),
    night = hour < 7 || hour >= 19;
  const rain = (new Date().getDate() + hour) % 4 === 0;
  const outdoor = room === 4 || room === 5 || room === 7;
  return (
    <Svg width="100%" height="100%" viewBox="0 0 340 224" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <LinearGradient id="wall" x2="0" y2="1">
          <Stop stopColor={[c.accent, c.primary, c.tertiary][wall]} />
          <Stop offset="1" stopColor={c.card} />
        </LinearGradient>
      </Defs>
      <Rect width="340" height="224" fill="url(#wall)" />
      {Array.from({ length: 18 }, (_, i) => (
        <Path key={i} d={"M" + i * 20 + " 0v155"} stroke={c.tertiary} opacity={0.075} />
      ))}
      <Rect
        x={outdoor ? 0 : 106}
        y={outdoor ? -40 : 13}
        width={outdoor ? 340 : 128}
        height={outdoor ? 220 : 122}
        rx={outdoor ? 0 : 54}
        stroke={c.tertiary}
        strokeWidth={2}
        fill={night ? c.background : c.primary}
        fillOpacity={0.5}
      />
      <Circle cx={192} cy={47} r={17} fill={c.tertiary} />
      {night && <Circle cx={200} cy={40} r={15} fill={c.background} />}
      {Array.from({ length: 14 }, (_, i) => (
        <Circle
          key={i}
          cx={123 + ((i * 31) % 93)}
          cy={32 + ((i * 19) % 70)}
          r={i % 3 === 0 ? 1.6 : 0.8}
          fill={c.tertiary}
        />
      ))}
      {rain &&
        Array.from({ length: 18 }, (_, i) => (
          <Path
            key={"rain" + i}
            d={"M" + (124 + ((i * 31) % 94)) + " " + (39 + ((i * 29) % 80)) + "l-3 9"}
            stroke={c.foreground}
            opacity={0.45}
          />
        ))}
      {outdoor ? (
        <Path d="M0 88Q50 53 135 120T340 68V165H0Z" fill={c.accent} />
      ) : (
        <>
          <Path d="M170 13v122M106 78h128M99 135h142" stroke={c.tertiary} strokeWidth={3} />
          <Path
            d="M62 0H155Q132 53 89 78Q116 119 111 155H56Q85 75 62 0M278 0H185Q208 53 251 78Q224 119 229 155H284Q255 75 278 0"
            fill={c.primary}
            opacity={0.65}
          />
        </>
      )}
      <Path d="M0 155H340V224H0Z" fill={c.secondary} />
      {/* Set pieces sit behind the interactive props and the equipped pet. */}
      {room === 0 && (
        <>
          <Rect x={12} y={89} width={97} height={56} rx={20} fill={c.primary} />
          <Rect x={24} y={101} width={32} height={27} rx={6} fill={c.tertiary} />
          <Rect x={60} y={101} width={34} height={27} rx={6} fill={c.accent} />
          <Path d="M8 118H24V132H96V118H112V155H8Z" fill={c.accent} stroke={c.tertiary} />
        </>
      )}
      {room === 1 && (
        <>
          <Rect x={5} y={89} width={104} height={66} rx={5} fill={c.accent} stroke={c.tertiary} />
          <Rect x={16} y={110} width={82} height={37} rx={4} fill={c.background} />
          {[24, 46, 68, 90].map((cx) => (
            <Circle key={cx} cx={cx} cy={99} r={5} fill={c.tertiary} />
          ))}
          <Path
            d="M26 65H85L79 88H33ZM34 60H77M50 55H61"
            stroke={c.tertiary}
            strokeWidth={4}
            fill={c.primary}
          />
        </>
      )}
      {room === 2 && (
        <>
          <Rect x={8} y={64} width={63} height={89} rx={22} fill={c.accent} stroke={c.tertiary} />
          <Rect x={13} y={92} width={60} height={34} rx={13} fill={c.foreground} />
          <Path d="M9 112H132Q150 112 150 151H9Z" fill={c.primary} />
          <Path d="M75 112V150M85 112V150" stroke={c.tertiary} strokeWidth={4} />
        </>
      )}
      {room === 3 && (
        <>
          {Array.from({ length: 12 }, (_, i) => (
            <Circle
              key={i}
              cx={18 + i * 8}
              cy={98 - ((i * 19) % 36)}
              r={6 + (i % 7)}
              stroke={c.foreground}
              fill={c.primary}
              opacity={0.65}
            />
          ))}
          <Path
            d="M4 103H119Q109 163 26 146Z"
            fill={c.secondaryForeground}
            stroke={c.tertiary}
            strokeWidth={3}
          />
        </>
      )}
      {room === 4 &&
        [25, 60, 278, 313].map((x, i) => (
          <G key={x} transform={"translate(" + x + " " + (i % 2 ? 79 : 94) + ")"}>
            <Path
              d="M0 70V0M0 43Q-29 13 0 21M0 56Q29 17 0 34"
              stroke={c.tertiary}
              strokeWidth={3}
              fill={c.accent}
            />
            {[0, 60, 120].map((a) => (
              <Ellipse key={a} rx={8} ry={20} rotation={a} fill={c.primary} />
            ))}
            <Circle r={7} fill={c.tertiary} />
          </G>
        ))}
      {room === 5 && (
        <Path
          d="M12 149L36 35H98L122 149M47 35V107H88V35M41 108H94"
          stroke={c.tertiary}
          strokeWidth={5}
          fill="none"
        />
      )}
      {room === 6 &&
        [0, 1, 2].map((i) => (
          <Circle
            key={i}
            cx={55}
            cy={78}
            r={41 - i * 13}
            stroke={c.tertiary}
            strokeWidth={4}
            fill={i % 2 ? c.primary : c.accent}
          />
        ))}
      {room === 7 &&
        [0, 1, 2, 3].map((i) => (
          <Ellipse
            key={i}
            cx={170}
            cy={88}
            rx={113 - i * 13}
            ry={75 - i * 8}
            fill={c.primary}
            fillOpacity={0.14}
            stroke={c.tertiary}
            strokeWidth={2}
          />
        ))}
      {room === 8 && (
        <>
          <Ellipse
            cx={55}
            cy={77}
            rx={41}
            ry={69}
            fill={c.secondaryForeground}
            stroke={c.tertiary}
            strokeWidth={6}
          />
          <Path d="M30 79L67 35M34 95L79 44" stroke={c.card} strokeWidth={7} opacity={0.25} />
        </>
      )}
      {room === 9 &&
        [12, 255].map((x) => (
          <G key={x} transform={"translate(" + x + " 43)"}>
            <Rect width={73} height={80} stroke={c.tertiary} strokeWidth={6} fill={c.card} />
            <Circle cx={48} cy={25} r={11} fill={c.tertiary} />
            <Path d="M5 75V57L27 31L68 65V75Z" fill={c.primary} />
          </G>
        ))}
      <Path d="M0 155H340M0 182H340M0 211H340" stroke={c.tertiary} opacity={0.28} />
      <Ellipse cx={170} cy={187} rx={113} ry={26} fill={c.accent} stroke={c.tertiary} />
      <Ellipse cx={170} cy={187} rx={100} ry={20} fill={c.primary} opacity={0.35} />
    </Svg>
  );
}
export function PetRoom({
  room,
  wall,
  side,
  status,
  item,
  care,
  line,
  act,
}: {
  room: number;
  wall: number;
  side: number;
  status: PetStatus | null;
  item: number;
  care: string;
  line: string;
  act: () => void;
}) {
  const pet = petFromServer(status);
  const [sound, audio] = useState(false),
    [still, pause] = useState(false);
  const [reaction, say] = useState("");
  const reduced = useReducedMotion();
  const anim = useRef(new Animated.Value(0)).current;
  const player = useVideoPlayer(require("../../assets/pet-chime.wav"), (p) => {
    p.audioMixingMode = "mixWithOthers";
  });
  useEffect(() => {
    if (still || reduced) {
      anim.setValue(0);
      return;
    }
    const motion = Animated.loop(
      Animated.sequence(
        [1, 0].map((toValue) =>
          Animated.timing(anim, {
            toValue,
            duration: reaction ? 350 : 1800,
            useNativeDriver: true,
          }),
        ),
      ),
    );
    motion.start();
    return () => motion.stop();
  }, [anim, still, reduced, reaction]);
  useEffect(() => {
    if (!reaction) return;
    const timer = setTimeout(() => say(""), 2600);
    return () => clearTimeout(timer);
  }, [reaction]);
  function respond(text: string) {
    say(text);
    buzz();
    if (sound) {
      player.currentTime = 0;
      player.play();
    }
  }
  const season = ["❄️", "🌸", "🌻", "🍂"][Math.floor(((new Date().getMonth() + 1) % 12) / 3)];
  return (
    <View className="gap-2">
      <Text className="text-center text-h5">{reaction || line}</Text>
      <View className="h-56 rounded-3xl overflow-hidden">
        <Interior room={room} wall={wall} />
        <View
          className={
            side
              ? "absolute inset-0 flex-row-reverse items-end justify-around pb-6"
              : "absolute inset-0 flex-row items-end justify-around pb-6"
          }
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={care}
            onPress={() => {
              respond(care + " ♥");
              act();
            }}
          >
            <Text style={styles.prop}>{rooms[room][1]}</Text>
          </Pressable>
          <Animated.View
            style={{
              transform: [
                {
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, reaction ? -22 : -5],
                  }),
                },
                {
                  rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ["-3deg", "3deg"] }),
                },
              ],
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pet and cuddle"
              onPress={() =>
                respond(
                  ["Right behind my ears!", "More belly rubs, please!", "My favorite human ♥"][
                    Math.floor(Math.random() * 3)
                  ],
                )
              }
            >
              <PetAvatar
                kind={pet.chosen ? pet.kind : "paw"}
                look={lookFromServer(status?.pet?.look)}
                size={136}
              />
            </Pressable>
          </Animated.View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={decor[item]}
            onPress={() => respond("Found a little treasure! " + season)}
          >
            <Text style={styles.furniture}>{decor[item].split(" ").pop()}</Text>
          </Pressable>
        </View>
      </View>
      <Hint>Tap your pet for a cuddle or the {rooms[room][1]} for care.</Hint>
      <Buttons
        items={[
          sound ? "Mute" : "Sound on",
          ...(reduced ? [] : [still ? "Animate" : "Still mode"]),
        ]}
        choose={(i) => (i ? pause(!still) : audio(!sound))}
      />
      <VideoView player={player} nativeControls={false} style={styles.sound} />
    </View>
  );
}
