import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { CastButton } from "react-native-google-cast";
import { selectCastMedia } from "~/lib/bm/cast";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { Input } from "~/components/ui/input";
import { useTheme } from "~/theming/ThemeProvider";
import {
  Action,
  Busy,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Glow,
  Heading,
  Hint,
  MenuGroup,
  NavigationRow,
  Page,
  Sheet,
  Text,
  formatDate,
  useAction,
} from "./ui";
import { memberName, useBM } from "~/lib/bm/provider";
import LucideIcon from "~/lib/icons/LucideIcon";
import {
  LIVE_VIDEO_SECONDS,
  answerSwitch,
  deleteArchive,
  deleteLiveButton,
  endLive,
  formatDuration,
  isVideoEvent,
  joinLive,
  liveArchive,
  liveCatalog,
  liveEvents,
  liveEventsAfter,
  liveMediaUrl,
  menuFor,
  openSession,
  pickLiveMedia,
  requestSwitch,
  safeword,
  saveLiveButton,
  sendLive,
  sendLiveMedia,
  startLive,
  videosEnabled,
  watchLive,
  type LiveCatalog,
  type LiveCustom,
  type LiveEvent,
  type LiveMedia,
  type LiveSession,
  type LiveSide,
} from "~/lib/bm/live";
import { autoConnectToy, toyReady, useToy, useToyLink } from "~/lib/bm/toy";
import { ToyBar, ToySheet, useToySummary } from "./toy";
import { R } from "~/lib/bm/routes";
import { GuidedExperiences } from "./guided-experiences";
import { loadCoupleSettings } from "~/lib/bm/couple-experience";

type SendExtra = { code?: string; label?: string; level?: number; button_id?: string };
type SendKind = "command" | "status" | "level" | "finish" | "prompt" | "note";

function MenuButton({
  emoji,
  label,
  color,
  disabled,
  onPress,
}: {
  emoji: string;
  label: string;
  color?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={color ? { borderColor: color + "88", backgroundColor: color + "1F" } : undefined}
      className={
        "w-[48%] grow min-h-14 flex-row items-center gap-2 rounded-2xl border border-border bg-card px-3 py-3 active:opacity-70 web:hover:opacity-90 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-50" : "")
      }
    >
      {!!emoji && <Text className="text-xl">{emoji}</Text>}
      <Text className="flex-1 text-h6 leading-5">{label}</Text>
    </Pressable>
  );
}

function GroupTitle({ title, color }: { title: string; color?: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <View
        className="h-3 w-3 rounded-full bg-primary"
        style={color ? { backgroundColor: color } : undefined}
      />
      <Text className="text-h4">{title}</Text>
    </View>
  );
}

function RhythmChallenge({ disabled }: { disabled: boolean }) {
  const [cueIndex, setCueIndex] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [clock, setClock] = useState(Date.now());
  const cues = [
    "Choose a position from The Circle together, then both give it a green light.",
    "Change to a comfortable position and take a moment to check in.",
    "Pause for a kiss and each share one thing you are enjoying.",
    "Try a slower rhythm and match each other's breathing.",
    "Take a water break, stretch, and decide together what comes next.",
    "Let the follower choose the next position or ask for a different pace.",
    "Take two quiet minutes for closeness — no goals, just connection.",
  ];
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  const remaining = endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - clock) / 1000));
  useEffect(() => {
    if (endsAt !== null && remaining === 0) setEndsAt(null);
  }, [endsAt, remaining]);
  return (
    <Card>
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 gap-1">
          <Eyebrow>THE TWO-OF-US CHALLENGE</Eyebrow>
          <Text className="text-h4">Shared rhythm</Text>
        </View>
        <View className="rounded-full bg-tertiary/15 px-3 py-1">
          <Text className="text-caption text-tertiary">
            {endsAt === null
              ? "YOUR PACE"
              : Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0")}
          </Text>
        </View>
      </View>
      <Text className="text-body leading-6">{cues[cueIndex]}</Text>
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Action
            secondary
            icon="Dices"
            label="Next cue"
            disabled={disabled}
            onPress={() => setCueIndex((i) => (i + 1) % cues.length)}
          />
        </View>
        <View className="flex-1">
          <Action
            icon={endsAt === null ? "Timer" : "Pause"}
            label={endsAt === null ? "Start 2-min round" : "Stop timer"}
            disabled={disabled}
            onPress={() => setEndsAt((end) => end === null ? Date.now() + 120000 : null)}
          />
        </View>
      </View>
      <Hint>Prompts are invitations, not instructions. Either of you can skip, change pace, or stop.</Hint>
    </Card>
  );
}

const PLAY_STAGE_CUES = [
  { id: "romantic_build_up", title: "Romantic build-up and flirting", cue: "Take turns sharing a compliment, a favourite memory, or a playful invitation." },
  { id: "kissing_affection", title: "Kissing and affection", cue: "Pause for affection. Ask what kind of closeness feels welcome right now." },
  { id: "touch_intimacy", title: "Touch and intimacy", cue: "Talk about comfort, boundaries and what feels good. Let each person guide their own pace." },
  { id: "position_discovery", title: "Position discovery", cue: "Choose one mutually approved idea from The Circle. Both partners must agree before moving on." },
  { id: "pacing_speed", title: "Pacing and speed changes", cue: "Check in and decide together whether to slow down, keep the same pace or change things." },
  { id: "edging_anticipation", title: "Edging and anticipation", cue: "Build anticipation only if both want to. Either partner can change direction or stop." },
  { id: "intimate_suggestions", title: "Intimate activity suggestions", cue: "Choose a shared idea together. A suggestion is always optional, never an instruction." },
  { id: "relaxation_aftercare", title: "Relaxation and aftercare", cue: "Wind down together. Offer water, reassurance, a cuddle or quiet space, and ask what each person needs." },
];

function LivePlayStages({ disabled }: { disabled: boolean }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const [settings, setSettings] = useState({ stages: PLAY_STAGE_CUES.map((s) => s.id), stageOrder: "manual" as "manual" | "random", sessionMinutes: 30 });
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [clock, setClock] = useState(Date.now());
  const stages = React.useMemo(() => {
    const selected = PLAY_STAGE_CUES.filter((s) => settings.stages.includes(s.id));
    return settings.stageOrder === "random" ? [...selected].sort(() => Math.random() - 0.5) : selected;
  }, [settings.stages.join("|"), settings.stageOrder]);
  const current = stages[Math.min(index, Math.max(0, stages.length - 1))];
  const duration = Math.max(60, Math.floor(settings.sessionMinutes * 60 / Math.max(1, stages.length)));
  useEffect(() => {
    if (!rid || !me) return;
    let alive = true;
    void loadCoupleSettings(rid, me).then((raw) => {
      if (!alive || !raw || typeof raw !== "object") return;
      const v = raw as { stages?: unknown; stageOrder?: unknown; sessionMinutes?: unknown };
      setSettings({
        stages: Array.isArray(v.stages) ? v.stages.filter((x): x is string => typeof x === "string" && PLAY_STAGE_CUES.some((s) => s.id === x)) : PLAY_STAGE_CUES.map((s) => s.id),
        stageOrder: v.stageOrder === "random" ? "random" : "manual",
        sessionMinutes: typeof v.sessionMinutes === "number" ? Math.min(90, Math.max(15, v.sessionMinutes)) : 30,
      });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [rid, me]);
  useEffect(() => {
    if (endsAt === null) return;
    const t = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  const remaining = endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - clock) / 1000));
  useEffect(() => { if (endsAt !== null && remaining === 0) setEndsAt(null); }, [endsAt, remaining]);
  const next = () => {
    if (index >= stages.length - 1) { setRunning(false); setEndsAt(null); return; }
    setIndex((n) => n + 1);
    setEndsAt(Date.now() + duration * 1000);
  };
  return (
    <Card>
      <Eyebrow>YOUR SELECTED LIVE PLAY</Eyebrow>
      <View className="flex-row items-center justify-between">
        <Text className="text-h4">Guided stages</Text>
        <Text className="text-caption text-tertiary">{endsAt === null ? (running ? "PAUSED" : "READY") : Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0")}</Text>
      </View>
      {!stages.length ? <Hint>No stages selected. Choose them in Settings → Live Play & controls.</Hint> : <>
        <Eyebrow>{running ? "STAGE " + (index + 1) + " OF " + stages.length : stages.length + " STAGES · " + settings.stageOrder.toUpperCase() + " ORDER"}</Eyebrow>
        <Text className="text-h5">{current?.title}</Text>
        <Text className="text-body leading-6">{current?.cue}</Text>
        {!running ? <Action icon="Play" label={"Start " + settings.sessionMinutes + "-minute session"} disabled={disabled} onPress={() => { setIndex(0); setRunning(true); setEndsAt(Date.now() + duration * 1000); }} /> : (
          <View className="flex-row flex-wrap gap-2">
            <Action secondary icon={endsAt === null ? "Play" : "Pause"} label={endsAt === null ? "Resume" : "Pause"} disabled={disabled} onPress={() => setEndsAt((v) => v === null ? Date.now() + duration * 1000 : null)} />
            <Action icon="SkipForward" label={index === stages.length - 1 ? "Finish" : "Next stage"} disabled={disabled} onPress={next} />
            <Action danger icon="Square" label="Stop" disabled={disabled} onPress={() => { setRunning(false); setEndsAt(null); }} />
          </View>
        )}
      </>}
      <Hint>Every prompt is optional. Either partner can pause, skip or stop. Positions still require two independent yeses.</Hint>
    </Card>
  );
}

function LiveVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  return (
    <View style={styles.video}>
      <VideoView
        player={player}
        nativeControls
        contentFit="contain"
        style={StyleSheet.absoluteFill}
        accessibilityLabel="Private video"
      />
      {Platform.OS !== "web" ? (
        <View
          onTouchStart={() =>
            selectCastMedia({
              url: uri,
              title: "Brazen Live video",
              contentType: "video/mp4",
            })
          }
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: "rgba(0,0,0,0.72)",
            alignItems: "center",
            justifyContent: "center",
          }}
          accessibilityLabel="Cast this Live video to a TV"
        >
          <CastButton
            style={{ width: 44, height: 44, tintColor: "#FFFFFF" }}
            accessibilityLabel="Cast this Live video to a TV"
          />
        </View>
      ) : null}
    </View>
  );
}

function LiveMediaView({ path, video }: { path: string; video: boolean }) {
  const { theme } = useTheme();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError("");
    liveMediaUrl(path)
      .then((u) => alive && setUrl(u))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [path, attempt]);
  return (
    <View className="overflow-hidden rounded-2xl border border-border bg-muted">
      {error ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAttempt((n) => n + 1)}
          style={styles.media}
          className="items-center justify-center gap-2 p-4"
        >
          <LucideIcon name="RefreshCw" className="h-5 w-5 text-muted-foreground" />
          <Text className="text-center text-caption text-muted-foreground">{error}</Text>
        </Pressable>
      ) : !url ? (
        <View style={styles.media} className="items-center justify-center">
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : video ? (
        <LiveVideo uri={url} />
      ) : (
        <Image
          source={{ uri: url }}
          style={styles.media}
          contentFit="cover"
          cachePolicy="none"
          accessibilityLabel="Private photo"
        />
      )}
    </View>
  );
}

/** Soft heartbeat: a dot that breathes while you're live. */
function PulseDot({ size = 10 }: { size?: number }) {
  const { theme } = useTheme();
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const native = Platform.OS !== "web";
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 0.25, duration: 900, useNativeDriver: native }),
        Animated.timing(v, { toValue: 1, duration: 900, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View
      style={{
        opacity: v,
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: theme.colors.primary,
      }}
    />
  );
}
function time(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function EventRow({ e, mine, name }: { e: LiveEvent; mine: boolean; name: string }) {
  if (e.kind === "system")
    return (
      <View className="self-center rounded-full bg-muted/70 px-3 py-1">
        <Text className="text-caption text-muted-foreground">
          {e.label + " · " + time(e.created_at)}
        </Text>
      </View>
    );
  const media = !!e.photo_path;
  const whisper = e.kind === "prompt";
  const prefix =
    e.kind === "finish" ? "Finish: " : e.kind === "level" ? "Heat " + e.level + " · " : "";
  const text = media
    ? (e.label ?? "")
    : (e.emoji ? e.emoji + " " : "") +
      prefix +
      (whisper ? "“" : "") +
      (e.label ?? "") +
      (whisper ? "”" : "");
  return (
    <View className={"max-w-[82%] gap-1 " + (mine ? "self-end items-end" : "self-start")}>
      {whisper && (
        <View className="flex-row items-center gap-1">
          <LucideIcon name="Sparkles" className="h-3 w-3 text-tertiary" />
          <Eyebrow>Whispered</Eyebrow>
        </View>
      )}
      {media && <LiveMediaView path={e.photo_path ?? ""} video={isVideoEvent(e)} />}
      {!!text && (
        <View
          className={
            "rounded-3xl px-4 py-2.5 " +
            (whisper
              ? "border border-tertiary/70 bg-tertiary/10 "
              : mine
                ? "bg-primary "
                : "bg-secondary ") +
            (mine ? "rounded-br-md" : "rounded-bl-md")
          }
        >
          <Text
            className={
              "text-body leading-6 " +
              (whisper
                ? "italic text-tertiary"
                : mine
                  ? "text-primary-foreground"
                  : "text-secondary-foreground")
            }
          >
            {text}
          </Text>
        </View>
      )}
      <Text className="px-1 text-caption text-muted-foreground">
        {(mine ? "You" : name) + " · " + time(e.created_at)}
      </Text>
    </View>
  );
}
const MemoEventRow = React.memo(EventRow);

/** Chat thread: fills the screen, newest at the bottom, follows new messages unless you scroll up. */
const Thread = React.memo(function Thread({
  events,
  me,
  partnerName,
}: {
  events: LiveEvent[];
  me: string;
  partnerName: string;
}) {
  const ref = useRef<FlatList<LiveEvent>>(null);
  const recentEvents = React.useMemo(() => events.slice(-80), [events]);
  const stick = useRef(true);
  const onScroll = (ev: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = ev.nativeEvent;
    stick.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 120;
  };
  return (
    <View className="min-h-0 flex-1 overflow-hidden rounded-[28px] border border-border bg-card/50">
      <FlatList
        ref={ref}
        data={recentEvents}
        keyExtractor={(event) => String(event.id)}
        renderItem={({ item }) => <MemoEventRow e={item} mine={item.sender_id === me} name={partnerName} />}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={5}
        onScroll={onScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => stick.current && ref.current?.scrollToEnd({ animated: true })}
        contentContainerClassName="grow justify-end gap-3 p-4"
        accessibilityLabel="Live chat"
        ListEmptyComponent={
          <View className="items-center gap-2 py-10">
            <LucideIcon name="HeartHandshake" className="h-8 w-8 text-secondary-foreground" />
            <Text className="text-h4 text-secondary-foreground">Just the two of you</Text>
            <Hint>Say something sweet… or something wicked.</Hint>
          </View>
        }
      />
    </View>
  );
});
/** 0–10 heat meter. The follower taps it to say how they feel; the leader watches it rise. */
function HeatMeter({
  catalog,
  level,
  editable,
  disabled,
  title,
  onPick,
}: {
  catalog: LiveCatalog;
  level: number | null;
  editable: boolean;
  disabled: boolean;
  title: string;
  onPick: (level: number) => void;
}) {
  const levels = [...catalog.levels].sort((x, y) => x.level - y.level);
  const info = level === null ? null : levels.find((l) => l.level === level);
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-caption uppercase tracking-[1.5px] text-tertiary">{title}</Text>
        <Text className="flex-shrink text-right text-h6 text-secondary-foreground">
          {info ? info.emoji + " " + info.label : editable ? "Tap to show your heat" : "Waiting…"}
        </Text>
      </View>
      <View className="flex-row gap-1">
        {levels.map((l) => {
          const on = level !== null && l.level <= level;
          const cell = (
            <View
              className={"h-6 rounded-full " + (on ? "bg-primary" : "bg-muted")}
              style={
                on
                  ? { opacity: 0.35 + (l.level / Math.max(1, levels.length - 1)) * 0.65 }
                  : undefined
              }
            />
          );
          return editable ? (
            <Pressable
              key={l.level}
              accessibilityRole="button"
              accessibilityLabel={"Heat " + l.level + ": " + l.label}
              accessibilityState={{ selected: level === l.level, disabled }}
              disabled={disabled}
              hitSlop={{ top: 10, bottom: 10 }}
              onPress={() => onPick(l.level)}
              className="flex-1 active:opacity-70"
            >
              {cell}
            </Pressable>
          ) : (
            <View key={l.level} className="flex-1">
              {cell}
            </View>
          );
        })}
      </View>
    </View>
  );
}
function AttachOption({
  icon,
  title,
  subtitle,
  disabled,
  onPress,
}: {
  icon: React.ComponentProps<typeof LucideIcon>["name"];
  title: string;
  subtitle: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className={
        "flex-row items-center gap-4 rounded-3xl border border-border bg-card p-4 active:opacity-70 web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-45" : "")
      }
    >
      <View className="h-12 w-12 items-center justify-center rounded-full bg-primary/20">
        <LucideIcon name={icon} className="h-6 w-6 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h5">{title}</Text>
        <Text className="text-caption text-muted-foreground">{subtitle}</Text>
      </View>
    </Pressable>
  );
}
/** Message bar: menu, attach, text and send. Everything you say lives in one row. */
function Composer({
  rid,
  sid,
  me,
  inControl,
  allowVideo,
  onOpenMenu,
  onSent,
}: {
  rid: string;
  sid: string;
  me: string;
  inControl: boolean;
  allowVideo: boolean;
  onOpenMenu: () => void;
  onSent: () => Promise<void>;
}) {
  const a = useAction();
  const [text, setText] = useState("");
  const [whisper, setWhisper] = useState(false);
  const [media, setMedia] = useState<LiveMedia | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pickError, setPickError] = useState("");
  const choose = async (source: "photo" | "video" | "library") => {
    setAttachOpen(false);
    setPickError("");
    try {
      const m = await pickLiveMedia(source, allowVideo);
      if (m) setMedia(m);
    } catch (e) {
      setPickError(e instanceof Error ? e.message : "That didn’t work. Try again.");
    }
  };
  const canSend = !a.busy && (!!media || !!text.trim());
  const send = () =>
    void a.run(async () => {
      if (media) await sendLiveMedia(rid, sid, me, media, text);
      else await sendLive(sid, inControl && whisper ? "prompt" : "note", { label: text });
      setText("");
      setMedia(null);
      await onSent();
    });
  return (
    <View className="gap-2">
      {!!media && (
        <View className="flex-row items-center gap-3 rounded-3xl border border-primary/40 bg-card p-2 pr-3">
          <View className="h-14 w-14 items-center justify-center overflow-hidden rounded-2xl bg-muted">
            {media.type === "video" ? (
              <LucideIcon name="Video" className="h-6 w-6 text-foreground" />
            ) : (
              <Image
                source={{ uri: media.uri }}
                style={styles.thumb}
                contentFit="cover"
                accessibilityLabel="Photo ready to send"
              />
            )}
          </View>
          <View className="flex-1">
            <Text className="text-h6">
              {a.busy
                ? media.type === "video"
                  ? "Uploading your video…"
                  : "Sending your photo…"
                : media.type === "video"
                  ? "Video ready to send"
                  : "Photo ready to send"}
            </Text>
            <Text className="text-caption text-muted-foreground">Add a caption, then send</Text>
          </View>
          <IconButton
            icon="X"
            label="Remove attachment"
            disabled={a.busy}
            onPress={() => setMedia(null)}
          />
        </View>
      )}
      <ErrorBox message={pickError || a.error} />
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={inControl ? "Open commands" : "Open how I feel"}
          onPress={onOpenMenu}
          className="h-11 flex-row items-center gap-1.5 rounded-full bg-primary px-4 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <LucideIcon name="Flame" className="h-4 w-4 text-primary-foreground" />
          <Text className="text-h6 text-primary-foreground">Play</Text>
        </Pressable>
        <IconButton
          icon="Plus"
          label="Add a photo or video"
          disabled={a.busy}
          onPress={() => setAttachOpen(true)}
        />
        {inControl && !media && (
          <IconButton
            icon="Sparkles"
            label={whisper ? "Whispering — tap for a normal message" : "Whisper an instruction"}
            active={whisper}
            onPress={() => setWhisper((w) => !w)}
          />
        )}
        <Input
          accessibilityLabel={media ? "Caption" : whisper ? "Instruction" : "Message"}
          value={text}
          onChangeText={setText}
          maxLength={140}
          placeholder={media ? "Add a caption…" : whisper ? "Whisper an order…" : "Say something…"}
          className={
            "h-11 min-w-0 flex-1 rounded-full bg-card" + (whisper ? " border-tertiary/70" : "")
          }
          onSubmitEditing={() => canSend && send()}
          returnKeyType="send"
          submitBehavior="submit"
        />
        <IconButton
          icon={a.busy ? "Loader" : "Send"}
          label={a.busy ? "Sending" : "Send"}
          primary
          disabled={!canSend}
          onPress={send}
        />
      </View>
      <Sheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        eyebrow="Just for their eyes"
        title="Show them something"
      >
        <AttachOption
          icon="Camera"
          title="Take a photo"
          subtitle="Snap it right now"
          onPress={() => void choose("photo")}
        />
        <AttachOption
          icon="Video"
          title="Record a video"
          subtitle={
            allowVideo
              ? "Up to " + LIVE_VIDEO_SECONDS + " seconds"
              : "Almost ready — coming very soon"
          }
          disabled={!allowVideo}
          onPress={() => void choose("video")}
        />
        <AttachOption
          icon="Images"
          title="From your gallery"
          subtitle={allowVideo ? "A photo or video you already have" : "A photo you already have"}
          onPress={() => void choose("library")}
        />
        <Hint>Everything you send stays private to the two of you.</Hint>
      </Sheet>
    </View>
  );
}
/** Everything you can tap during play, in one sheet: commands or feelings, finish, control. */
function PlaySheet({
  open,
  onClose,
  catalog,
  session,
  me,
  partnerName,
  busy,
  error,
  send,
  act,
}: {
  open: boolean;
  onClose: () => void;
  catalog: LiveCatalog;
  session: LiveSession;
  me: string;
  partnerName: string;
  busy: boolean;
  error: string;
  send: (kind: SendKind, extra: SendExtra) => void;
  act: (task: () => Promise<unknown>) => void;
}) {
  const inControl = session.controller_id === me;
  const side: LiveSide = inControl ? "controller" : "follower";
  const [finishWhere, setFinishWhere] = useState("");
  const pending = !!session.pending_requested_by;
  const sendAndClose = (kind: SendKind, extra: SendExtra) => {
    send(kind, extra);
    onClose();
  };
  const custom = catalog.custom_buttons.filter((b: LiveCustom) => b.side === side);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      eyebrow={inControl ? "You’re in charge" : partnerName + " is in charge"}
      title={inControl ? "Tell them what to do" : "Tell them how it feels"}
    >
      <ErrorBox message={error} />
      {menuFor(catalog, side).map((g) => (
        <View key={g.key} className="gap-2">
          <GroupTitle title={g.title} color={g.color} />
          <View className="flex-row flex-wrap gap-2">
            {g.buttons.map((b) => (
              <MenuButton
                key={b.code}
                emoji={b.emoji}
                label={b.label}
                color={g.color}
                disabled={busy}
                onPress={() => sendAndClose(b.kind, { code: b.code })}
              />
            ))}
          </View>
        </View>
      ))}
      {custom.length > 0 && (
        <View className="gap-2">
          <GroupTitle title="Our own" />
          <View className="flex-row flex-wrap gap-2">
            {custom.map((b) => (
              <MenuButton
                key={b.id}
                emoji={b.emoji}
                label={b.label}
                disabled={busy}
                onPress={() => sendAndClose(inControl ? "command" : "status", { button_id: b.id })}
              />
            ))}
          </View>
        </View>
      )}
      {inControl && (
        <View className="gap-2 rounded-3xl border border-tertiary/40 bg-tertiary/5 p-4">
          <Text className="text-h4">{catalog.finish.emoji + " " + catalog.finish.label}</Text>
          <Hint>Tell them where.</Hint>
          <View className="flex-row flex-wrap gap-2">
            {catalog.finish.suggested_locations.map((loc) => (
              <MenuButton
                key={loc}
                emoji=""
                label={loc}
                disabled={busy}
                onPress={() => sendAndClose("finish", { label: loc })}
              />
            ))}
          </View>
          <View className="flex-row items-center gap-2">
            <Input
              accessibilityLabel="Somewhere else"
              value={finishWhere}
              onChangeText={setFinishWhere}
              maxLength={40}
              placeholder="Somewhere else…"
              className="h-11 min-w-0 flex-1 rounded-full bg-card"
            />
            <IconButton
              icon="Send"
              label="Send finish"
              primary
              disabled={busy || !finishWhere.trim()}
              onPress={() => {
                sendAndClose("finish", { label: finishWhere });
                setFinishWhere("");
              }}
            />
          </View>
        </View>
      )}
      <View className="gap-2 border-t border-border pt-4">
        {!pending && (
          <Action
            secondary
            icon="ArrowLeftRight"
            label={inControl ? "Hand " + partnerName + " control" : "Ask to take control"}
            disabled={busy}
            onPress={() => {
              act(() => requestSwitch(session.id));
              onClose();
            }}
          />
        )}
        <Action
          secondary
          icon="DoorClosed"
          label="End session"
          disabled={busy}
          onPress={() => {
            act(() => endLive(session.id));
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}
function RoleTile({
  icon,
  title,
  subtitle,
  selected,
  onPress,
}: {
  icon: React.ComponentProps<typeof LucideIcon>["name"];
  title: string;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={title + ". " + subtitle}
      onPress={onPress}
      className={
        "flex-1 items-center gap-2 rounded-3xl border-2 px-3 py-4 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (selected ? "border-primary bg-primary/20" : "border-border bg-card")
      }
    >
      <View
        className={
          "h-12 w-12 items-center justify-center rounded-full " +
          (selected ? "bg-primary" : "bg-muted")
        }
      >
        <LucideIcon
          name={icon}
          className={
            "h-6 w-6 " + (selected ? "text-primary-foreground" : "text-secondary-foreground")
          }
        />
      </View>
      <Text className="text-center text-h5">{title}</Text>
      <Text className="text-center text-caption text-muted-foreground">{subtitle}</Text>
    </Pressable>
  );
}

function QuickStrip({
  catalog,
  side,
  disabled,
  onSend,
}: {
  catalog: LiveCatalog;
  side: LiveSide;
  disabled: boolean;
  onSend: (kind: "command" | "status", extra: { code?: string; button_id?: string }) => void;
}) {
  const chips = [
    ...menuFor(catalog, side).flatMap((g) =>
      g.buttons.map((b) => ({
        key: b.code,
        emoji: b.emoji,
        label: b.label,
        color: g.color as string | undefined,
        send: () => onSend(b.kind, { code: b.code }),
      })),
    ),
    ...catalog.custom_buttons
      .filter((b) => b.side === side)
      .map((b) => ({
        key: b.id,
        emoji: b.emoji,
        label: b.label,
        color: undefined as string | undefined,
        send: () => onSend(side === "controller" ? "command" : "status", { button_id: b.id }),
      })),
  ];
  if (!chips.length) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
      contentContainerClassName="gap-2 pr-2"
      accessibilityLabel="Quick buttons"
    >
      {chips.map((c) => (
        <Pressable
          key={c.key}
          accessibilityRole="button"
          accessibilityLabel={c.label}
          disabled={disabled}
          onPress={c.send}
          style={
            c.color ? { borderColor: c.color + "88", backgroundColor: c.color + "1F" } : undefined
          }
          className={
            "min-h-10 flex-row items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 active:opacity-70 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
            (disabled ? " opacity-50" : "")
          }
        >
          {!!c.emoji && <Text className="text-base">{c.emoji}</Text>}
          <Text className="text-caption font-medium">{c.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function IconButton({
  icon,
  label,
  onPress,
  disabled,
  primary,
  active,
}: {
  icon: React.ComponentProps<typeof LucideIcon>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  /** Toggled on (gold) — e.g. whisper mode. */
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={
        "h-11 w-11 items-center justify-center rounded-full active:opacity-70 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (primary
          ? "bg-primary"
          : active
            ? "border border-tertiary bg-tertiary/20"
            : "border border-border bg-card") +
        (disabled ? " opacity-40" : "")
      }
    >
      <LucideIcon
        name={icon}
        className={
          "h-5 w-5 " +
          (primary ? "text-primary-foreground" : active ? "text-tertiary" : "text-foreground")
        }
      />
    </Pressable>
  );
}

function Recap({
  s,
  catalog,
  onDelete,
}: {
  s: LiveSession;
  catalog: LiveCatalog | null;
  onDelete: () => void;
}) {
  const sum = s.summary;
  const peak = sum?.peak_level ?? null;
  const peakLevel = peak === null ? null : catalog?.levels.find((l) => l.level === peak);
  return (
    <Card>
      <Eyebrow>{formatDate(s.started_at)}</Eyebrow>
      <Text className="text-h3">{s.title || "Live session"}</Text>
      <Hint>
        {(s.end_reason === "safeword"
          ? "🛑 Stopped with the safeword"
          : s.end_reason === "expired"
            ? "Timed out"
            : s.end_reason === "closed"
              ? "Relationship closed"
              : "Finished") + (sum ? " · " + formatDuration(sum.duration_seconds) : "")}
      </Hint>
      {!!sum && (
        <>
          <View className="flex-row flex-wrap gap-2">
            {[
              peakLevel ? peakLevel.emoji + " Peak: " + peakLevel.label : null,
              sum.orgasms ? "💥 " + sum.orgasms + " orgasm" + (sum.orgasms > 1 ? "s" : "") : null,
              sum.photos ? "📸 " + sum.photos + " photo" + (sum.photos > 1 ? "s" : "") : null,
              sum.videos ? "🎥 " + sum.videos + " video" + (sum.videos > 1 ? "s" : "") : null,
              sum.control_changes ? "🔁 " + sum.control_changes + " control switch" : null,
              sum.events + " moments",
            ]
              .filter(Boolean)
              .map((t) => (
                <View key={t} className="rounded-full bg-secondary px-3 py-1">
                  <Text className="text-caption text-secondary-foreground">{t}</Text>
                </View>
              ))}
          </View>
          {[...sum.commands, ...sum.statuses].length > 0 && (
            <Hint>
              {[...sum.commands, ...sum.statuses]
                .slice(0, 8)
                .map((c) => (c.emoji ? c.emoji + " " : "") + c.label + " ×" + c.count)
                .join("  ·  ")}
            </Hint>
          )}
          {sum.finishes.length > 0 && <Hint>{"💦 Finished: " + sum.finishes.join(", ")}</Hint>}
          {sum.prompts.length > 0 && (
            <Hint>{"Whispers: " + sum.prompts.map((p) => "“" + p + "”").join(" ")}</Hint>
          )}
        </>
      )}
      <Action danger secondary icon="Trash2" label="Delete this recap" onPress={onDelete} />
    </Card>
  );
}

function CustomButtons({
  catalog,
  onChanged,
  partnerName,
}: {
  catalog: LiveCatalog;
  onChanged: () => Promise<void>;
  partnerName: string;
}) {
  const a = useAction();
  const [side, setSide] = useState<LiveSide>("controller");
  const [label, setLabel] = useState("");
  const [emoji, setEmoji] = useState("");
  const sideName = (x: string) => (x === "controller" ? "When in control" : "When following");
  return (
    <View className="gap-3">
      <Hint>
        {"Add up to 40 buttons of your own. They’re shared with " +
          partnerName +
          " and appear beside the built-in menu."}
      </Hint>
      {(["controller", "follower"] as LiveSide[]).map((s) => {
        const list = catalog.custom_buttons.filter((b) => b.side === s);
        return list.length ? (
          <Card key={s}>
            <Text className="text-h5">{sideName(s)}</Text>
            {list.map((b) => (
              <View key={b.id} className="flex-row items-center gap-3 border-t border-border pt-3">
                <Text className="flex-1 text-h6">{(b.emoji ? b.emoji + " " : "") + b.label}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Delete " + b.label}
                  hitSlop={8}
                  disabled={a.busy}
                  onPress={() =>
                    void a.run(async () => {
                      await deleteLiveButton(b.id);
                      await onChanged();
                    })
                  }
                  className="h-9 w-9 items-center justify-center rounded-full active:bg-muted web:hover:bg-muted"
                >
                  <LucideIcon name="Trash2" className="h-4 w-4 text-destructive" />
                </Pressable>
              </View>
            ))}
          </Card>
        ) : null;
      })}
      <Card>
        <Choice
          label="Which side is it for?"
          choices={["controller", "follower"]}
          value={side}
          onChange={(v) => setSide(v as LiveSide)}
          display={sideName}
        />
        <Field
          label="Emoji (optional)"
          value={emoji}
          onChange={setEmoji}
          maxLength={8}
          placeholder="😘"
        />
        <Field
          label="Button text"
          value={label}
          onChange={setLabel}
          maxLength={40}
          placeholder="Say my name"
        />
        <ErrorBox message={a.error} />
        <Action
          icon="Plus"
          label={a.busy ? "Saving…" : "Add button"}
          disabled={a.busy || !label.trim()}
          onPress={() =>
            void a.run(async () => {
              await saveLiveButton({
                side,
                label,
                emoji,
                sort_order: catalog.custom_buttons.filter((b) => b.side === side).length,
              });
              setLabel("");
              setEmoji("");
              await onChanged();
            })
          }
        />
      </Card>
    </View>
  );
}

// Keep a requested stop in effect if the user leaves and reopens this route before confirmation.
let lastLocallyStoppedSession: string | null = null;

export function LiveScreen() {
  const bm = useBM();
  const a = useAction();
  const me = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const joined = !!bm.relationship?.partner_joined;
  const partnerId = bm.relationship?.members.find((m) => m.user_id !== me)?.user_id ?? null;
  const partnerName = memberName(bm.relationship, partnerId);
  const [catalog, setCatalog] = useState<LiveCatalog | null>(null);
  const [session, setSession] = useState<LiveSession | null>(null);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const eventsRef = useRef<LiveEvent[]>([]);
  const [archive, setArchive] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [who, setWho] = useState<"me" | "partner">("me");
  const [title, setTitle] = useState("");
  const [playOpen, setPlayOpen] = useState(false);
  const [buttonsOpen, setButtonsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [toyOpen, setToyOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  // Keep the last server snapshot so the 10-second safety poll doesn't reload static data.
  const liveCache = useRef<{ rid: string; catalogLoaded: boolean; session: LiveSession | null }>({
    rid: "",
    catalogLoaded: false,
    session: null,
  });
  const ticket = useRef(0);
  const sid = session?.id ?? null;
  const stopAction = useAction();
  const focused = useIsFocused();
  const [stoppedSession, setStoppedSession] = useState(lastLocallyStoppedSession);
  // Toy link only while the session is live; leaving or ending it stops the wearer's toy.
  const canControl = focused && session?.status === "active" && sid !== stoppedSession;
  const toyLink = useToyLink(canControl ? sid : null, me, partnerId);
  const toySummary = useToySummary();
  const myToy = useToy();
  // Reconnects a toy this device used before, so the wearer doesn't redo setup every night.
  useEffect(() => {
    if (joined) void autoConnectToy();
  }, [joined]);

  const reload = useCallback(async () => {
    if (!rid || !joined) {
      setLoading(false);
      return;
    }
    const t = ++ticket.current;
    try {
      const cache = liveCache.current;
      const needsInitialLoad = cache.rid !== rid || !cache.catalogLoaded;
      if (needsInitialLoad) {
        const [cat, open, past] = await Promise.all([
          liveCatalog(),
          openSession(rid),
          liveArchive(rid),
        ]);
        const ev = open?.status === "active" ? await liveEvents(open.id) : [];
        if (t !== ticket.current) return;
        liveCache.current = { rid, catalogLoaded: true, session: open };
        eventsRef.current = ev;
        setCatalog(cat);
        setSession(open);
        setEvents(ev);
        setArchive(past);
      } else {
        // Realtime carries partner actions. This light poll only verifies the open session and
        // fetches its event tail; catalog and archive are static until the session changes.
        const previous = cache.session;
        const open = await openSession(rid);
        const sessionChanged =
          previous?.id !== open?.id || previous?.status !== open?.status;
        const shouldRefreshArchive =
          !!previous && (!open || previous.id !== open.id ||
            (previous.status === "active" && open.status !== "active"));
        const eventRead =
          open?.status !== "active"
            ? Promise.resolve([] as LiveEvent[])
            : previous?.id === open.id && previous.status === "active"
              ? liveEventsAfter(open.id, eventsRef.current[eventsRef.current.length - 1]?.id ?? 0)
              : liveEvents(open.id);
        const [newEvents, past] = await Promise.all([
          eventRead,
          shouldRefreshArchive ? liveArchive(rid) : Promise.resolve(null),
        ]);
        if (t !== ticket.current) return;
        const ev =
          open?.status === "active" && previous?.id === open.id && previous.status === "active"
            ? [...eventsRef.current, ...newEvents].slice(-200)
            : newEvents;
        liveCache.current.session = open;
        eventsRef.current = ev;
        setSession(open);
        if (newEvents.length || previous?.id !== open?.id || open?.status !== "active")
          setEvents(ev);
        if (past) setArchive(past);
        // A waiting invite becoming active is picked up above without reloading the catalog.
        if (sessionChanged) setLoadError("");
      }
      setLoadError("");
    } catch {
      if (t === ticket.current)
        setLoadError("Couldn’t load live sessions. Pull to refresh or try again.");
    } finally {
      if (t === ticket.current) setLoading(false);
    }
  }, [rid, joined]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      const timer = setInterval(() => {
        if (AppState.currentState === "active") void reload();
      }, 15000);
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") void reload();
      });
      return () => {
        ticket.current++;
        clearInterval(timer);
        sub.remove();
      };
    }, [reload]),
  );
  // Realtime: partner's taps arrive instantly; polling above is the fallback.
  useEffect(() => {
    if (!rid || !joined) return;
    return watchLive(rid, sid, () => void reload());
  }, [rid, joined, sid, reload]);
  // Coarse session clock; the one-second round timer lives in its own memoized subtree.
  useEffect(() => {
    if (session?.status !== "active") return;
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [session?.status]);

  const act = (task: () => Promise<unknown>) =>
    void a.run(async () => {
      await task();
      await reload();
    });
  const send = (kind: SendKind, extra: SendExtra) => act(() => sendLive(sid ?? "", kind, extra));

  const active = session?.status === "active";
  const inControl = !!session && session.controller_id === me;
  const side: LiveSide = inControl ? "controller" : "follower";
  const busy = a.busy;

  function stopSession(id: string) {
    toyLink.stopControl();
    lastLocallyStoppedSession = id;
    setStoppedSession(id);
    setToyOpen(false);
    setPlayOpen(false);
    void stopAction.run(async () => {
      try {
        await safeword(id);
        stopAction.setMessage("The shared session has ended.");
      } finally {
        void reload();
      }
    });
  }

  if (active && sid && sid === stoppedSession) {
    return (
      <Page>
        <Card>
          <Text accessibilityRole="header" className="text-h3">Live Play stopped on this device</Text>
          <Hint>{stopAction.message || (stopAction.error
            ? "The shared stop hasn’t been confirmed. Check your connection and try again."
            : "Waiting for confirmation that the shared session has ended.")}</Hint>
          <ErrorBox message={stopAction.error || loadError} />
          {stopAction.message ? (
            <Action secondary label="Refresh Live lobby" onPress={() => void reload()} />
          ) : (
            <Action danger label={stopAction.busy ? "Stopping…" : "Retry shared stop"}
              disabled={stopAction.busy} onPress={() => stopSession(sid)} />
          )}
        </Card>
      </Page>
    );
  }

  // ——— Active session: a full-screen, no-scroll chat. ———
  if (active && !!catalog && !!session) {
    const pendingTheirs = !!session.pending_requested_by && session.pending_requested_by !== me;
    const pendingMine = !!session.pending_requested_by && session.pending_requested_by === me;
    const since = Date.parse(session.joined_at ?? session.started_at);
    const minutes = Math.max(0, Math.floor((now - since) / 60000));
    return (
      <SafeAreaView edges={["top", "left", "right", "bottom"]} className="flex-1 bg-background">
        <Glow />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1"
        >
          <View className="w-full max-w-2xl flex-1 gap-3 self-center px-4 pb-2 pt-2">
            {/* Header: back · who leads · STOP (always one tap away). */}
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back"
                hitSlop={8}
                onPress={() => (router.canGoBack() ? router.back() : router.replace(R.home))}
                className="h-10 w-10 items-center justify-center rounded-full border border-border bg-card/80 active:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
              >
                <LucideIcon name="ChevronLeft" className="h-5 w-5 text-foreground" />
              </Pressable>
              <View className="flex-1 gap-0.5">
                <View className="flex-row items-center gap-2">
                  <PulseDot />
                  <Text className="flex-shrink text-h4" numberOfLines={1}>
                    {session.title || "Live together"}
                  </Text>
                </View>
                <Text className="text-caption text-muted-foreground" numberOfLines={2}>
                  {(inControl ? "You lead" : partnerName + " leads") +
                    " · " +
                    (minutes < 1 ? "just started" : minutes + " min")}
                </Text>
              </View>
              <IconButton
                icon={
                  toyReady(myToy) || toyLink.partnerToy?.connected
                    ? "BluetoothConnected"
                    : "Bluetooth"
                }
                label="Bluetooth toy"
                active={toyReady(myToy) || !!toyLink.partnerToy?.connected}
                onPress={() => setToyOpen(true)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  "Safeword: " + catalog.safeword.label + ". Ends the session for both of you."
                }
                onPress={() => stopSession(session.id)}
                className="h-11 flex-row items-center gap-1.5 rounded-full bg-destructive px-4 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
              >
                <LucideIcon name="OctagonX" className="h-4 w-4 text-destructive-foreground" />
                <Text className="text-h6 tracking-[1.5px] text-destructive-foreground">
                  {catalog.safeword.label}
                </Text>
              </Pressable>
            </View>

            <HeatMeter
              catalog={catalog}
              level={session.follower_level}
              editable={!inControl}
              disabled={busy}
              title={inControl ? partnerName + "’s heat" : "My heat"}
              onPick={(level) => send("level", { level })}
            />
            <RhythmChallenge disabled={busy} />
            <LivePlayStages disabled={busy} />
            <ToyBar
              partnerName={partnerName}
              partnerToy={toyLink.partnerToy}
              onCommand={toyLink.command}
              onOpenSetup={() => setToyOpen(true)}
            />

            {pendingTheirs && (
              <View className="gap-2 rounded-3xl border border-tertiary/60 bg-tertiary/10 p-3">
                <Text className="text-h6">
                  {session.pending_controller_id === me
                    ? partnerName + " is offering you control 👑"
                    : partnerName + " wants to take control 👑"}
                </Text>
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <Action
                      label="Accept"
                      disabled={busy}
                      onPress={() => act(() => answerSwitch(session.id, true))}
                    />
                  </View>
                  <View className="flex-1">
                    <Action
                      secondary
                      label="Not now"
                      disabled={busy}
                      onPress={() => act(() => answerSwitch(session.id, false))}
                    />
                  </View>
                </View>
              </View>
            )}
            {pendingMine && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel control request"
                onPress={() => act(() => answerSwitch(session.id, false))}
                className="flex-row items-center justify-between rounded-full border border-border bg-card px-4 py-2"
              >
                <Text className="text-caption text-muted-foreground">
                  {"Waiting for " + partnerName + " to answer…"}
                </Text>
                <Text className="text-caption text-secondary-foreground">Cancel</Text>
              </Pressable>
            )}

            <Thread events={events} me={me} partnerName={partnerName} />
            <QuickStrip
              catalog={catalog}
              side={side}
              disabled={busy}
              onSend={(kind, extra) => send(kind, extra)}
            />
            {!playOpen && <ErrorBox message={a.error} />}
            <Composer
              rid={rid}
              sid={session.id}
              me={me}
              inControl={inControl}
              allowVideo={videosEnabled(catalog)}
              onOpenMenu={() => setPlayOpen(true)}
              onSent={reload}
            />
          </View>
        </KeyboardAvoidingView>
        <PlaySheet
          open={playOpen}
          onClose={() => setPlayOpen(false)}
          catalog={catalog}
          session={session}
          me={me}
          partnerName={partnerName}
          busy={busy}
          error={a.error}
          send={send}
          act={act}
        />
        <ToySheet
          open={toyOpen}
          onClose={() => setToyOpen(false)}
          partnerName={partnerName}
          partnerToy={toyLink.partnerToy}
        />
      </SafeAreaView>
    );
  }

  // ——— Lobby: start, waiting, your buttons and past sessions. ———
  const customCount = catalog?.custom_buttons.length ?? 0;
  return (
    <Page>
      <Heading
        eyebrow="Behind closed doors"
        title="Live"
        subtitle="One of you leads, the other follows — in real time, from anywhere."
      />
      {!joined && (
        <Card>
          <Text className="text-h3">Connect with your partner first</Text>
          <Hint>Live sessions need both of you linked in the app.</Hint>
        </Card>
      )}
      {joined && loading && <Busy />}
      <ErrorBox message={loadError} />

      {joined && !loading && !session && !!catalog && <GuidedExperiences />}

      {joined && !loading && !session && !!catalog && (
        <Card glow>
          <Text className="text-h2">Who leads tonight?</Text>
          <View accessibilityRole="radiogroup" className="flex-row gap-3">
            <RoleTile
              icon="Crown"
              title="I lead"
              subtitle="I give the orders"
              selected={who === "me"}
              onPress={() => setWho("me")}
            />
            <RoleTile
              icon="Heart"
              title={partnerName + " leads"}
              subtitle="I follow orders"
              selected={who === "partner"}
              onPress={() => setWho("partner")}
            />
          </View>
          <Field
            label="Name tonight’s game (optional)"
            value={title}
            onChange={setTitle}
            maxLength={60}
            placeholder="After dark"
          />
          <Action
            icon="Flame"
            label={busy ? "Starting…" : "Go live"}
            disabled={busy}
            onPress={() =>
              act(async () => {
                await startLive(who, title);
                setTitle("");
              })
            }
          />
          <Hint>{partnerName + " gets an invite and joins with one tap."}</Hint>
        </Card>
      )}

      {session?.status === "waiting" && (
        <Card glow>
          <View className="items-center gap-3 py-2">
            <View className="h-16 w-16 items-center justify-center rounded-full bg-primary/20">
              <PulseDot size={18} />
            </View>
            {session.started_by === me ? (
              <>
                <Text className="text-center text-h2">{"Waiting for " + partnerName + "…"}</Text>
                <Hint>
                  {(session.controller_id === me ? "You’ll lead." : partnerName + " will lead.") +
                    " The invite lasts 30 minutes."}
                </Hint>
              </>
            ) : (
              <>
                <Text className="text-center text-h2">{partnerName + " wants you. Now."}</Text>
                {!!session.title && <Hint>{"“" + session.title + "”"}</Hint>}
                <Hint>
                  {session.controller_id === me ? "You’ll lead." : partnerName + " will lead."}
                </Hint>
              </>
            )}
          </View>
          {session.started_by === me ? (
            <Action
              secondary
              label="Cancel invite"
              disabled={busy}
              onPress={() => act(() => endLive(session.id))}
            />
          ) : (
            <>
              <Action
                icon="Flame"
                label={busy ? "Joining…" : "Join"}
                disabled={busy}
                onPress={() => act(() => joinLive(session.id))}
              />
              <Action
                secondary
                label="Not now"
                disabled={busy}
                onPress={() => act(() => endLive(session.id))}
              />
            </>
          )}
        </Card>
      )}

      {joined && !loading && !!catalog && (
        <MenuGroup>
          <NavigationRow
            icon="Sparkles"
            title="Our own buttons"
            subtitle={
              customCount
                ? customCount + " saved · add or remove"
                : "Add buttons that only you two have"
            }
            onPress={() => setButtonsOpen(true)}
          />
          <NavigationRow
            icon="Bluetooth"
            title="Bluetooth toy"
            subtitle={toySummary}
            onPress={() => setToyOpen(true)}
          />
          <NavigationRow
            icon="Vibrate"
            title="Toy Control"
            subtitle="Love Spouse toys · Android only"
            onPress={() => router.push(R.toyControl)}
          />
          <NavigationRow
            icon="BookHeart"
            title="Past sessions"
            subtitle={
              archive.length
                ? archive.length + " recap" + (archive.length > 1 ? "s" : "")
                : "Your recaps appear here"
            }
            onPress={() => setArchiveOpen(true)}
          />
        </MenuGroup>
      )}
      <ErrorBox message={a.error} />
      {/* Wraps in full (it was clipped on narrow screens). */}
      <Text
        className="w-full text-body leading-6 text-muted-foreground"
        style={styles.wrap}
        textBreakStrategy="simple"
      >
        {
          "Consent can change mid-session. STOP ends it straight away for both of you, and sessions time out after 3 quiet hours."
        }
      </Text>

      {!!catalog && (
        <Sheet
          open={buttonsOpen}
          onClose={() => setButtonsOpen(false)}
          eyebrow="Just yours"
          title="Our own buttons"
        >
          <CustomButtons catalog={catalog} onChanged={reload} partnerName={partnerName} />
        </Sheet>
      )}
      <Sheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        eyebrow="Remember when…"
        title="Past sessions"
      >
        {archive.length ? (
          archive.map((s) => (
            <Recap
              key={s.id}
              s={s}
              catalog={catalog}
              onDelete={() => act(() => deleteArchive(s.id))}
            />
          ))
        ) : (
          <Hint>No recaps yet. Your first night together will show up here.</Hint>
        )}
      </Sheet>
      <ToySheet open={toyOpen} onClose={() => setToyOpen(false)} />
    </Page>
  );
}

const styles = StyleSheet.create({
  media: { width: 220, aspectRatio: 1 },
  video: { width: 220, aspectRatio: 3 / 4 },
  thumb: { width: "100%", height: "100%" },
  strip: { flexGrow: 0 },
  wrap: { flexShrink: 1, flexGrow: 0, maxWidth: "100%" },
});
