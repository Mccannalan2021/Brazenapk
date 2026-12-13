import React, { useEffect, useMemo, useState } from "react";
import { LifeDetails } from "./life-details";
import {WidgetDeck} from "./lair-widgets";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  MenuGroup,
  NavigationRow,
  Page,
  Section,
  Sheet,
  SmallButton,
  Text,
  Toggle,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { saveOwnProfile, supabase } from "~/lib/bm/client";
import { useBM, memberName } from "~/lib/bm/provider";
import {
  CUSTOM_TITLE_CHOICE,
  CUSTOM_TITLE_KEYS,
  HUSBAND_TITLE_OPTIONS,
  TITLE_MAX,
  WIFE_TITLE_OPTIONS,
  asHusbandTitle,
  asWifeTitle,
  cleanTitle,
  husbandTitle,
  isHusbandPreset,
  isWifePreset,
  titleChoice,
  wifeTitle,
} from "~/lib/bm/titles";
import {
  isNotSetUp,
  type AvatarPick,
  type IntimacyProfile,
  type ListKey,
  ITEM_MAX,
  LIST_MAX,
  SUGGESTIONS,
  avatarUrl,
  mutualYeses,
  offTheTable,
  pickAvatar,
  removeAvatar,
  saveIntimacy,
  uploadAvatar,
  useIntimacy,
} from "~/lib/bm/intimacy";
import { patchDesireAnswers, useDesire } from "~/lib/bm/desire";
import { cleanText } from "~/lib/bm/text";
import {
  AFTERCARE_KEY,
  ANSWER_LIMIT,
  type AftercarePlan,
  CHECK_IN_OPTIONS,
  COMFORT_ITEM_MAX,
  COMFORT_MAX,
  COMFORT_SUGGESTIONS,
  COND_MAX,
  COND_NOTE_MAX,
  COND_TEXT_MAX,
  type ConditionalLimit,
  HOLD_OPTIONS,
  LIMIT_COND_PREFIX,
  MEANING_MAX,
  PRAISE_MAX,
  SAFEWORDS_KEY,
  SAFEWORDS_MAX,
  SAFEWORD_COLORS,
  SAFEWORD_PRESETS,
  type Safeword,
  WORD_MAX,
  COLOR_MAX,
  aftercareSummary,
  checkInLabel,
  colorTone,
  holdLabel,
  isBlankAftercare,
  parseAftercare,
  parseConditionalLimits,
  parseSafewords,
  safewordColumns,
  serializeAftercare,
  serializeConditional,
  serializeSafewords,
  validateAftercare,
  validateSafewords,
} from "~/lib/bm/safety";
import { R } from "~/lib/bm/routes";

type ListSpec = {
  key: ListKey;
  title: string;
  one: string;
  hint: string;
  icon: IconName;
  tone: string;
};

/** The first two tiers of the limits matrix (the third, conditional, lives in answers). */
const TIERS: ListSpec[] = [
  {
    key: "hard_limits",
    title: "Hard limits",
    one: "hard limit",
    hint: "Absolute no. Not as a joke, not as a penance, not “just this once.”",
    icon: "Ban",
    tone: "text-destructive",
  },
  {
    key: "soft_limits",
    title: "Soft limits",
    one: "soft limit",
    hint: "Only after an active negotiation — asked, talked through and agreed in the moment.",
    icon: "CircleQuestionMark",
    tone: "text-warning",
  },
];
const WISHES: ListSpec[] = [
  {
    key: "want_to_try",
    title: "Wanna try",
    one: "wanna-try",
    hint: "Curious. Interested. Hint, hint.",
    icon: "Sparkles",
    tone: "text-tertiary",
  },
  {
    key: "favorites",
    title: "Already love",
    one: "favourite",
    hint: "The greatest hits. More of this, please.",
    icon: "Heart",
    tone: "text-secondary-foreground",
  },
];
const CONDITIONAL = {
  title: "Conditional limits",
  hint: "Yes — but only when, only if, only after. Write the condition down.",
  icon: "Scale" as IconName,
  tone: "text-tertiary",
};

/** Round photo with an initial fallback. Loads a signed URL for private avatars. */
export function Avatar({
  path,
  localUri,
  name,
  size = 72,
}: {
  path?: string | null;
  localUri?: string;
  name: string;
  size?: number;
}) {
  const [uri, setUri] = useState("");
  useEffect(() => {
    let alive = true;
    setUri("");
    if (!path || localUri) return;
    const load = () => void avatarUrl(path).then((u) => alive && setUri(u));
    load();
    // Signed links last an hour; refresh before that on screens that stay open.
    const timer = setInterval(load, 50 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [path, localUri]);
  const shown = localUri || uri;
  const dims = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      className="items-center justify-center overflow-hidden border border-primary/50 bg-secondary"
      style={dims}
    >
      {shown ? (
        <Image source={{ uri: shown }} style={styles.fill} contentFit="cover" cachePolicy="memory" allowDownscaling recyclingKey={shown} />
      ) : (
        <Text className="text-h2 text-secondary-foreground">
          {(name.trim()[0] || "?").toUpperCase()}
        </Text>
      )}
    </View>
  );
}

function Chip({
  label,
  onRemove,
  onPress,
  muted = false,
  quote,
}: {
  label: string;
  onRemove?: () => void;
  onPress?: () => void;
  muted?: boolean;
  /** Breadcrumb for long-press quoting (read-only chips only). */
  quote?: string;
}) {
  const body = (
    <View
      className={
        muted
          ? "flex-row items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5"
          : "flex-row items-center gap-1 rounded-full border border-primary/40 bg-secondary px-3 py-1.5"
      }
    >
      {muted && <LucideIcon name="Plus" className="h-3 w-3 text-muted-foreground" />}
      <Text
        quote={onPress ? undefined : quote}
        className={
          muted ? "text-body text-muted-foreground" : "text-body text-secondary-foreground"
        }
      >
        {label}
      </Text>
      {onRemove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Remove " + label}
          hitSlop={10}
          onPress={onRemove}
        >
          <LucideIcon name="X" className="h-3.5 w-3.5 text-secondary-foreground" />
        </Pressable>
      )}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={"Add " + label} onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** Small round icon button for row actions (never nested in another pressable). */
function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      className={
        "h-9 w-9 items-center justify-center rounded-full border border-border bg-card active:opacity-70 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-40" : "")
      }
    >
      <LucideIcon name={icon} className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}

/** Whole-row switch (the row toggles; the pill is decorative). */
function SwitchLine({
  title,
  subtitle,
  value,
  onChange,
  icon,
  tone = "text-secondary-foreground",
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: () => void;
  icon: IconName;
  tone?: string;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: value }}
      onPress={onChange}
      className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5 active:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <LucideIcon name={icon} className={"h-5 w-5 " + tone} />
      <View className="flex-1 gap-0.5">
        <Text className="text-h6">{title}</Text>
        {!!subtitle && (
          <Text className="text-caption leading-4 text-muted-foreground">{subtitle}</Text>
        )}
      </View>
      <View pointerEvents="none">
        <Toggle value={value} onPress={() => undefined} label={title} />
      </View>
    </Pressable>
  );
}

const tidy = (raw: string) => raw.trim().replace(/\s+/g, " ");

/** Chip list editor (wish lists). */
function ListEditor({
  spec,
  items,
  taken,
  onChange,
}: {
  spec: ListSpec;
  items: string[];
  taken: Set<string>;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [showIdeas, setShowIdeas] = useState(false);
  function add(raw: string) {
    const item = tidy(raw);
    setError("");
    if (!item) return;
    if (item.length > ITEM_MAX) return setError("Keep it under " + ITEM_MAX + " characters.");
    if (items.length >= LIST_MAX)
      return setError("That’s " + LIST_MAX + " already. Pick your top ones.");
    if (taken.has(item.toLowerCase()))
      return setError("“" + item + "” is already on one of your lists.");
    onChange([...items, item]);
    setDraft("");
  }
  const ideas = SUGGESTIONS.filter((s) => !taken.has(s.toLowerCase()));
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <LucideIcon name={spec.icon} className={"h-5 w-5 " + spec.tone} />
        <Text className="text-h4 flex-1">{spec.title}</Text>
        <Text className="text-caption text-muted-foreground">{items.length}</Text>
      </View>
      <Hint>{spec.hint}</Hint>
      {items.length > 0 && (
        <View className="flex-row flex-wrap gap-2">
          {items.map((x, i) => (
            <Chip
              key={i + "-" + x}
              label={x}
              onRemove={() => onChange(items.filter((_, j) => j !== i))}
            />
          ))}
        </View>
      )}
      <View className="flex-row items-end gap-2">
        <View className="flex-1">
          <Field
            label={"Add to " + spec.title.toLowerCase()}
            value={draft}
            onChange={setDraft}
            maxLength={ITEM_MAX}
            placeholder="Type it, then tap Add"
          />
        </View>
        <Action label="Add" secondary onPress={() => add(draft)} />
      </View>
      <ErrorBox message={error} />
      <Ideas show={showIdeas} onToggle={() => setShowIdeas(!showIdeas)} ideas={ideas} onAdd={add} />
    </Card>
  );
}

function Ideas({
  show,
  onToggle,
  ideas,
  onAdd,
}: {
  show: boolean;
  onToggle: () => void;
  ideas: string[];
  onAdd: (x: string) => void;
}) {
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={onToggle}
        className="flex-row items-center gap-1 self-start"
      >
        <Text className="text-body text-tertiary">{show ? "Hide ideas" : "Need ideas?"}</Text>
        <LucideIcon name={show ? "ChevronUp" : "ChevronDown"} className="h-4 w-4 text-tertiary" />
      </Pressable>
      {show && (
        <View className="flex-row flex-wrap gap-2">
          {ideas.map((x, i) => (
            <Chip key={i + "-" + x} label={x} muted onPress={() => onAdd(x)} />
          ))}
        </View>
      )}
    </>
  );
}

/** Hard / soft limits as editable rows: add, edit in place, remove. */
function TierEditor({
  spec,
  items,
  taken,
  onChange,
}: {
  spec: ListSpec;
  items: string[];
  taken: Set<string>;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [showIdeas, setShowIdeas] = useState(false);
  function commit(raw: string) {
    const item = tidy(raw);
    setError("");
    if (!item) return setError("Type it first.");
    if (item.length > ITEM_MAX) return setError("Keep it under " + ITEM_MAX + " characters.");
    const same = editing !== null && items[editing]?.toLowerCase() === item.toLowerCase();
    if (taken.has(item.toLowerCase()) && !same)
      return setError("“" + item + "” is already on one of your lists.");
    if (editing !== null) onChange(items.map((x, j) => (j === editing ? item : x)));
    else {
      if (items.length >= LIST_MAX)
        return setError("That’s " + LIST_MAX + " already. Pick the ones that matter most.");
      onChange([...items, item]);
    }
    setDraft("");
    setEditing(null);
  }
  const ideas = SUGGESTIONS.filter((s) => !taken.has(s.toLowerCase()));
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <LucideIcon name={spec.icon} className={"h-5 w-5 " + spec.tone} />
        <Text className="text-h4 flex-1">{spec.title}</Text>
        <Text className="text-caption text-muted-foreground">{items.length}</Text>
      </View>
      <Hint>{spec.hint}</Hint>
      {items.map((x, i) => (
        <View
          key={i + "-" + x}
          className={
            "flex-row items-center gap-2 rounded-xl border px-3 py-2 " +
            (editing === i ? "border-primary bg-primary/10" : "border-border bg-muted")
          }
        >
          <Text className="flex-1 text-body leading-5">{x}</Text>
          <IconButton
            icon="Pencil"
            label={"Edit " + x}
            onPress={() => {
              setEditing(i);
              setDraft(x);
              setError("");
            }}
          />
          <IconButton
            icon="X"
            label={"Remove " + x}
            onPress={() => {
              onChange(items.filter((_, j) => j !== i));
              if (editing !== null) {
                setEditing(null);
                setDraft("");
              }
            }}
          />
        </View>
      ))}
      <View className="flex-row items-end gap-2">
        <View className="flex-1">
          <Field
            label={editing !== null ? "Edit this " + spec.one : "Add a " + spec.one}
            value={draft}
            onChange={setDraft}
            maxLength={ITEM_MAX}
            placeholder="Type it, then tap Add"
          />
        </View>
        <Action
          label={editing !== null ? "Update" : "Add"}
          secondary
          onPress={() => commit(draft)}
        />
      </View>
      {editing !== null && (
        <View className="flex-row">
          <SmallButton
            icon="X"
            label="Cancel edit"
            onPress={() => {
              setEditing(null);
              setDraft("");
              setError("");
            }}
          />
        </View>
      )}
      <ErrorBox message={error} />
      {editing === null && (
        <Ideas
          show={showIdeas}
          onToggle={() => setShowIdeas(!showIdeas)}
          ideas={ideas}
          onAdd={commit}
        />
      )}
    </Card>
  );
}

/** Conditional limits: what, the condition/notes, and when it was last changed. */
function ConditionalEditor({
  items,
  taken,
  onChange,
}: {
  items: ConditionalLimit[];
  taken: Set<string>;
  onChange: (next: ConditionalLimit[]) => void;
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  function reset() {
    setText("");
    setNote("");
    setEditing(null);
    setError("");
  }
  function commit() {
    const t = tidy(text);
    const n = note.trim();
    setError("");
    if (!t) return setError("Name the limit first.");
    if (t.length > COND_TEXT_MAX)
      return setError("Keep it under " + COND_TEXT_MAX + " characters.");
    if (n.length > COND_NOTE_MAX)
      return setError("Keep the condition under " + COND_NOTE_MAX + " characters.");
    const own = items.find((x) => x.id === editing)?.text.toLowerCase();
    if (taken.has(t.toLowerCase()) && t.toLowerCase() !== own)
      return setError("“" + t + "” is already on one of your lists.");
    const entry: ConditionalLimit = {
      id: editing ?? randomUUID(),
      text: t,
      note: n,
      updated_at: new Date().toISOString(),
    };
    if (serializeConditional(entry).length > ANSWER_LIMIT)
      return setError("That’s a little long — trim the condition.");
    if (editing) onChange(items.map((x) => (x.id === editing ? entry : x)));
    else {
      if (items.length >= COND_MAX) return setError("That’s plenty. Remove one first.");
      onChange([entry, ...items]);
    }
    reset();
  }
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <LucideIcon name={CONDITIONAL.icon} className={"h-5 w-5 " + CONDITIONAL.tone} />
        <Text className="text-h4 flex-1">{CONDITIONAL.title}</Text>
        <Text className="text-caption text-muted-foreground">{items.length}</Text>
      </View>
      <Hint>{CONDITIONAL.hint}</Hint>
      {items.map((x) => (
        <View
          key={x.id}
          className={
            "flex-row items-start gap-2 rounded-xl border px-3 py-2 " +
            (editing === x.id ? "border-primary bg-primary/10" : "border-border bg-muted")
          }
        >
          <View className="flex-1 gap-0.5">
            <Text className="text-h6">{x.text}</Text>
            {!!x.note && (
              <Text className="text-caption leading-5 text-muted-foreground">{x.note}</Text>
            )}
            {!!x.updated_at && (
              <Text className="text-[11px] text-muted-foreground">
                {"Updated " + formatWhen(x.updated_at)}
              </Text>
            )}
          </View>
          <IconButton
            icon="Pencil"
            label={"Edit " + x.text}
            onPress={() => {
              setEditing(x.id);
              setText(x.text);
              setNote(x.note);
              setError("");
            }}
          />
          <IconButton
            icon="X"
            label={"Remove " + x.text}
            onPress={() => {
              onChange(items.filter((y) => y.id !== x.id));
              if (editing === x.id) reset();
            }}
          />
        </View>
      ))}
      <Field
        label={editing ? "Edit this limit" : "Add a conditional limit"}
        value={text}
        onChange={setText}
        maxLength={COND_TEXT_MAX}
        placeholder="e.g. Marks that show"
      />
      <Field
        label="Only when… (conditions & notes)"
        value={note}
        onChange={setNote}
        multiline
        maxLength={COND_NOTE_MAX}
        placeholder="e.g. Only on weekends, never before work, ask the day before"
      />
      <ErrorBox message={error} />
      <View className="flex-row gap-2">
        {!!editing && (
          <View className="flex-1">
            <Action label="Cancel" secondary onPress={reset} />
          </View>
        )}
        <View className="flex-1">
          <Action label={editing ? "Update limit" : "Add limit"} secondary onPress={commit} />
        </View>
      </View>
    </Card>
  );
}

/** One editable safeword. */
function SafewordCard({
  word,
  first,
  onChange,
  onRemove,
  onUp,
}: {
  word: Safeword;
  first: boolean;
  onChange: (next: Safeword) => void;
  onRemove: () => void;
  onUp: () => void;
}) {
  const preset = (SAFEWORD_COLORS as readonly string[]).includes(word.color);
  const [custom, setCustom] = useState(!preset);
  const tone = colorTone(word.color);
  return (
    <View className="gap-3 rounded-2xl border border-border bg-muted p-3">
      <View className="flex-row items-center gap-2">
        <View className={"h-3 w-3 rounded-full " + tone.dot} />
        <View className="flex-1">
          <Text className={"text-h5 " + tone.text} numberOfLines={1}>
            {cleanText(word.word) || "New safeword"}
          </Text>
          {word.emergency && <Text className="text-caption text-destructive">Emergency stop</Text>}
        </View>
        <IconButton icon="ChevronUp" label="Move up" disabled={first} onPress={onUp} />
        <IconButton icon="X" label={"Remove " + (word.word || "safeword")} onPress={onRemove} />
      </View>
      <Field
        label="Word"
        value={word.word}
        onChange={(v) => onChange({ ...word, word: v })}
        maxLength={WORD_MAX}
        placeholder="e.g. Red, Pineapple"
      />
      <Choice
        label="Colour"
        choices={[...SAFEWORD_COLORS, "Custom"]}
        value={custom ? "Custom" : word.color}
        onChange={(c) => {
          if (c === "Custom") {
            setCustom(true);
            onChange({ ...word, color: preset ? "" : word.color });
          } else {
            setCustom(false);
            onChange({ ...word, color: c });
          }
        }}
      />
      {custom && (
        <Field
          label="Your own colour or label"
          value={word.color}
          onChange={(v) => onChange({ ...word, color: v })}
          maxLength={COLOR_MAX}
          placeholder="e.g. Purple, Pause"
        />
      )}
      <Field
        label="What it means"
        value={word.meaning}
        onChange={(v) => onChange({ ...word, meaning: v })}
        maxLength={MEANING_MAX}
        placeholder="e.g. Stop everything, untie me, check in"
      />
      <SwitchLine
        icon="OctagonX"
        tone="text-destructive"
        title="Emergency stop"
        subtitle="Everything ends the moment this is said."
        value={word.emergency}
        onChange={() => onChange({ ...word, emergency: !word.emergency })}
      />
    </View>
  );
}

function SafewordsEditor({
  words,
  onChange,
  signal,
  onSignal,
}: {
  words: Safeword[];
  onChange: (next: Safeword[]) => void;
  signal: string;
  onSignal: (v: string) => void;
}) {
  const presets = SAFEWORD_PRESETS.filter(
    (p) => !words.some((w) => cleanText(w.word).toLowerCase() === p.word.toLowerCase()),
  );
  const columns = safewordColumns(words);
  // Remount the cards after a reorder/removal so each keeps its own colour mode.
  const [generation, setGeneration] = useState(0);
  return (
    <>
      <Hint>
        These always win. Say it and everything stops or slows — no sulking, no penalty, no points
        lost.
      </Hint>
      {words.map((w, i) => (
        <SafewordCard
          key={generation + "-" + i}
          word={w}
          first={i === 0}
          onChange={(next) => onChange(words.map((x, j) => (j === i ? next : x)))}
          onRemove={() => {
            setGeneration((g) => g + 1);
            onChange(words.filter((_, j) => j !== i));
          }}
          onUp={() => {
            const next = [...words];
            [next[i - 1], next[i]] = [next[i], next[i - 1]];
            setGeneration((g) => g + 1);
            onChange(next);
          }}
        />
      ))}
      {words.length > 0 && !columns.safeword_stop && (
        <Text className="text-caption leading-5 text-warning">
          Mark at least one word as an emergency stop.
        </Text>
      )}
      {words.length < SAFEWORDS_MAX ? (
        <View className="gap-2">
          <Text className="text-h6">{words.length ? "Add another" : "Add a safeword"}</Text>
          <View className="flex-row flex-wrap gap-2">
            {presets.map((p) => (
              <SmallButton
                key={p.word}
                icon="Plus"
                label={p.word}
                accessibilityLabel={"Add " + p.word + ": " + p.meaning}
                onPress={() => onChange([...words, { ...p }])}
              />
            ))}
            <SmallButton
              icon="Plus"
              label="Custom"
              accessibilityLabel="Add a custom safeword"
              onPress={() =>
                onChange([...words, { word: "", color: "", meaning: "", emergency: false }])
              }
            />
          </View>
        </View>
      ) : (
        <Text className="text-caption text-muted-foreground">
          {SAFEWORDS_MAX + " is the most — keep them easy to remember."}
        </Text>
      )}
      <Field
        label="When I can’t talk"
        value={signal}
        onChange={onSignal}
        maxLength={200}
        placeholder="e.g. Drop the ball, tap three times"
      />
    </>
  );
}

function AftercareEditor({
  plan,
  onPlan,
  text,
  onText,
}: {
  plan: AftercarePlan;
  onPlan: (p: AftercarePlan) => void;
  text: string;
  onText: (v: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const options = [
    ...COMFORT_SUGGESTIONS,
    ...plan.comfortItems.filter((c) => !COMFORT_SUGGESTIONS.includes(c)),
  ];
  function toggle(item: string) {
    setError("");
    if (plan.comfortItems.includes(item))
      return onPlan({ ...plan, comfortItems: plan.comfortItems.filter((c) => c !== item) });
    if (plan.comfortItems.length >= COMFORT_MAX)
      return setError("Pick up to " + COMFORT_MAX + " — the ones that matter most.");
    onPlan({ ...plan, comfortItems: [...plan.comfortItems, item] });
  }
  function add() {
    const item = tidy(draft);
    setError("");
    if (!item) return;
    if (item.length > COMFORT_ITEM_MAX)
      return setError("Keep it under " + COMFORT_ITEM_MAX + " characters.");
    if (options.some((o) => o.toLowerCase() === item.toLowerCase()))
      return setError("“" + item + "” is already there — tap it.");
    if (plan.comfortItems.length >= COMFORT_MAX)
      return setError("Pick up to " + COMFORT_MAX + " — remove one first.");
    onPlan({ ...plan, comfortItems: [...plan.comfortItems, item] });
    setDraft("");
  }
  return (
    <>
      <Hint>What you need when it’s over. Be specific — they can’t read minds.</Hint>
      <Choice
        label="Hold me for"
        choices={HOLD_OPTIONS.map((o) => String(o.minutes))}
        display={(v) => holdLabel(Number(v))}
        value={String(plan.holdMinutes)}
        onChange={(v) => onPlan({ ...plan, holdMinutes: Number(v) })}
      />
      <View className="gap-2">
        <Text className="text-h6">Comforts</Text>
        <Text className="text-caption text-muted-foreground">
          {"Tap the ones you want (up to " + COMFORT_MAX + ")."}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {options.map((item) => {
            const on = plan.comfortItems.includes(item);
            return (
              <Pressable
                key={item}
                accessibilityRole="checkbox"
                accessibilityLabel={item}
                accessibilityState={{ checked: on }}
                onPress={() => toggle(item)}
                className={
                  "min-h-9 flex-row items-center gap-1 rounded-full border px-3 py-1.5 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                  (on ? "border-primary bg-primary" : "border-border bg-card")
                }
              >
                {on && <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />}
                <Text
                  className={on ? "text-body text-primary-foreground" : "text-body text-foreground"}
                >
                  {item}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row items-end gap-2">
          <View className="flex-1">
            <Field
              label="Add your own comfort"
              value={draft}
              onChange={setDraft}
              maxLength={COMFORT_ITEM_MAX}
              placeholder="e.g. My weighted blanket"
            />
          </View>
          <Action label="Add" secondary onPress={add} />
        </View>
        <ErrorBox message={error} />
      </View>
      <SwitchLine
        icon="GlassWater"
        title="Water, please"
        subtitle="Bring me something to drink."
        value={plan.hydration}
        onChange={() => onPlan({ ...plan, hydration: !plan.hydration })}
      />
      <Field
        label="What I need to hear"
        value={plan.praise}
        onChange={(v) => onPlan({ ...plan, praise: v })}
        maxLength={PRAISE_MAX}
        placeholder="e.g. That I was good. That you love me."
      />
      <Choice
        label="Check in on me"
        choices={CHECK_IN_OPTIONS.map((o) => String(o.minutes))}
        display={(v) => checkInLabel(Number(v))}
        value={String(plan.checkInMinutes)}
        onChange={(v) => onPlan({ ...plan, checkInMinutes: Number(v) })}
      />
      <Field
        label="Anything else"
        value={text}
        onChange={onText}
        multiline
        maxLength={1000}
        placeholder="Snacks, a shower together, quiet, a silly movie…"
      />
    </>
  );
}

function SetupBanner() {
  return (
    <Card glow>
      <Eyebrow>Almost ready</Eyebrow>
      <Text className="text-h4">Safewords, limits and wish lists are being set up</Text>
      <Hint>
        Your name saves now. Your photo, safewords, hard nos and wish lists unlock as soon as the
        private storage for them is switched on in your backend — nothing you type here is lost
        before then because nothing is saved yet.
      </Hint>
    </Card>
  );
}

type ProfileSheet = "about" | "safewords" | "limits" | "wishes" | "aftercare";

/** One tappable row: icon, title and a one-line summary of what's filled in. */
function SummaryRow({
  title,
  summary,
  icon,
  tone = "text-secondary-foreground",
  done,
  onPress,
}: {
  title: string;
  summary: string;
  icon: IconName;
  tone?: string;
  done: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title + ". " + summary}
      onPress={onPress}
      className="min-h-16 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
        <LucideIcon name={icon} className={"h-5 w-5 " + tone} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h5">{title}</Text>
        <Text className="text-caption leading-5 text-muted-foreground" numberOfLines={1}>
          {summary}
        </Text>
      </View>
      {done ? (
        <LucideIcon name="CircleCheck" className="h-4 w-4 text-tertiary" />
      ) : (
        <View className="h-2 w-2 rounded-full bg-primary" />
      )}
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Loaded once for either variant and handed to the variant's own screen. */
type ProfileData = {
  bm: ReturnType<typeof useBM>;
  theme: ReturnType<typeof useTheme>["theme"];
  intimacy: ReturnType<typeof useIntimacy>;
  desire: ReturnType<typeof useDesire>;
};

/**
 * Profile screen. "mine" edits my own profile; "partner" is a read-only view of my
 * partner's profile, with mutual yeses and conflicts.
 */
export function ProfileScreen({ variant }: { variant: "mine" | "partner" }) {
  const bm = useBM();
  const { theme } = useTheme();
  const intimacy = useIntimacy();
  const desire = useDesire();
  const data: ProfileData = { bm, theme, intimacy, desire };
  return variant === "mine" ? <MyProfile {...data} /> : <PartnerProfile {...data} />;
}

/** Edit my own profile: basics on the page; details in sheets that share one Save. */
function MyProfile({ bm, theme, intimacy, desire }: ProfileData) {
  const a = useAction();
  const [name, setName] = useState(bm.profile?.display_name || "");
  const [draft, setDraft] = useState<IntimacyProfile | null>(null);
  const [avatar, setAvatar] = useState<AvatarPick | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [sheet, setSheet] = useState<ProfileSheet | null>(null);
  const isWife = bm.relationship?.role === "wife";
  const savedHer = wifeTitle(bm.relationship);
  const savedHis = husbandTitle(bm.relationship);
  const [her, setHer] = useState(() => titleChoice(savedHer, WIFE_TITLE_OPTIONS));
  const [his, setHis] = useState(() => titleChoice(savedHis, HUSBAND_TITLE_OPTIONS));
  useEffect(() => setHer(titleChoice(savedHer, WIFE_TITLE_OPTIONS)), [savedHer]);
  useEffect(() => setHis(titleChoice(savedHis, HUSBAND_TITLE_OPTIONS)), [savedHis]);
  useEffect(() => setName(bm.profile?.display_name || ""), [bm.profile?.display_name]);
  useEffect(() => {
    if (intimacy.mine) setDraft(intimacy.mine);
  }, [intimacy.mine]);
  const answers = desire.mine?.answers;
  const savedWords = useMemo(
    () => parseSafewords(answers, intimacy.mine),
    [answers, intimacy.mine],
  );
  const savedConds = useMemo(() => parseConditionalLimits(answers), [answers]);
  const savedPlan = useMemo(() => parseAftercare(answers), [answers]);
  const [words, setWords] = useState<Safeword[]>([]);
  const [conds, setConds] = useState<ConditionalLimit[]>([]);
  const [plan, setPlan] = useState<AftercarePlan>(savedPlan);
  useEffect(() => setWords(savedWords), [savedWords]);
  useEffect(() => setConds(savedConds), [savedConds]);
  useEffect(() => setPlan(savedPlan), [savedPlan]);
  if (!draft || !desire.mine)
    return (
      <Page>
        <ActivityIndicator color={theme.colors.primary} />
      </Page>
    );
  const herValue = her.choice === CUSTOM_TITLE_CHOICE ? cleanTitle(her.custom) : her.choice;
  const hisValue = his.choice === CUSTOM_TITLE_CHOICE ? cleanTitle(his.custom) : his.choice;
  const titlesDirty = isWife && (herValue !== savedHer || hisValue !== savedHis);
  const set = <K extends keyof IntimacyProfile>(k: K, v: IntimacyProfile[K]) =>
    setDraft((d) => (d ? { ...d, [k]: v } : d));
  const taken = new Set(
    [
      ...draft.hard_limits,
      ...draft.soft_limits,
      ...draft.want_to_try,
      ...draft.favorites,
      ...conds.map((c) => c.text),
    ].map((x) => x.toLowerCase()),
  );
  async function save() {
    const uid = bm.session?.user.id;
    if (!uid || !draft) throw new Error("Please sign in again.");
    const clean = name.trim();
    if (!clean) throw new Error("Give yourself a name. Your partner needs something to moan.");
    const wordError = validateSafewords(words);
    if (wordError) throw new Error(wordError);
    const careError = validateAftercare(plan);
    if (careError) throw new Error(careError);
    if (titlesDirty) {
      if (!herValue) throw new Error("Type your own title, or pick one of the presets.");
      if (!hisValue) throw new Error("Type his title, or pick one of the presets.");
      if (desire.unavailable && (!isWifePreset(herValue) || !isHusbandPreset(hisValue)))
        throw new Error("Custom titles aren’t switched on yet — pick one of the presets for now.");
    }
    await saveOwnProfile(uid, {
      display_name: clean,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    if (intimacy.unavailable) {
      await bm.refresh();
      a.setMessage("Name saved. The rest unlocks in a little update.");
      return;
    }
    const previous = intimacy.mine?.avatar_path ?? null;
    const uploaded = avatar ? await uploadAvatar(uid, avatar) : undefined;
    const columns = safewordColumns(words);
    try {
      await saveIntimacy(
        {
          ...draft,
          ...columns,
          nonverbal_signal: cleanText(draft.nonverbal_signal),
        },
        uploaded,
      );
    } catch (e) {
      if (uploaded) void removeAvatar(uploaded).catch(() => undefined);
      throw e;
    }
    if (uploaded && previous && previous !== uploaded)
      void removeAvatar(previous).catch(() => undefined);
    setAvatar(null);
    // Structured settings live in my desire map's answers; only changed keys are written.
    const changes: Record<string, string | null> = {};
    if (!same(words, savedWords))
      changes[SAFEWORDS_KEY] = words.length ? serializeSafewords(words) : null;
    for (const c of conds) {
      const before = savedConds.find((x) => x.id === c.id);
      if (!before || !same(before, c)) changes[LIMIT_COND_PREFIX + c.id] = serializeConditional(c);
    }
    for (const c of savedConds)
      if (!conds.some((x) => x.id === c.id)) changes[LIMIT_COND_PREFIX + c.id] = null;
    if (!same(plan, savedPlan))
      changes[AFTERCARE_KEY] = isBlankAftercare(plan) ? null : serializeAftercare(plan);
    if (titlesDirty) {
      changes[CUSTOM_TITLE_KEYS.wife] = isWifePreset(herValue) ? null : herValue;
      changes[CUSTOM_TITLE_KEYS.husband] = isHusbandPreset(hisValue) ? null : hisValue;
    }
    let note = "";
    if (Object.keys(changes).length && !desire.unavailable) {
      try {
        await patchDesireAnswers(uid, changes);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (isNotSetUp(message))
          note =
            " Your safeword list, conditional limits and aftercare plan unlock in a little update.";
        else
          throw new Error(
            "Your profile was saved, but your safewords, limits or aftercare details weren’t. " +
              message +
              " Try saving again.",
          );
      }
    }
    if (titlesDirty) {
      // Presets go in the columns; custom titles keep the column at its current valid value.
      const { error } = await supabase.from("bm_intimacy_profiles").upsert(
        {
          user_id: uid,
          role_title: isWifePreset(herValue) ? herValue : asWifeTitle(intimacy.mine?.role_title),
          husband_title: isHusbandPreset(hisValue)
            ? hisValue
            : asHusbandTitle(intimacy.mine?.husband_title),
        },
        { onConflict: "user_id" },
      );
      if (error) {
        if (isNotSetUp(error.message))
          note += " Your titles will stick as soon as they’re switched on in your backend.";
        else
          throw new Error(
            "Your profile was saved, but your titles weren’t. " +
              error.message +
              " Try saving again.",
          );
      }
    }
    await Promise.all([bm.refresh(), intimacy.reload(), desire.reload()]);
    a.setMessage("Saved. Your partner can see it now." + note);
  }
  const locked = intimacy.unavailable;
  const dirty =
    !!avatar ||
    name.trim() !== (bm.profile?.display_name || "") ||
    titlesDirty ||
    (!!intimacy.mine && !same(draft, intimacy.mine)) ||
    !same(words, savedWords) ||
    !same(conds, savedConds) ||
    !same(plan, savedPlan);
  const saveLabel = a.busy ? "Saving…" : "Save my profile";
  const pickPhoto = () => {
    setAvatarError("");
    pickAvatar()
      .then((p) => p && setAvatar(p))
      .catch((e: Error) => setAvatarError(e.message));
  };
  const hard = draft.hard_limits.length;
  const soft = draft.soft_limits.length;
  const wishTotal = draft.want_to_try.length + draft.favorites.length;
  const about = [draft.pronouns, draft.pet_name].map((x) => x.trim()).filter(Boolean);
  const careLine = aftercareSummary(plan);
  const sheets: Record<
    ProfileSheet,
    {
      title: string;
      eyebrow: string;
      icon: IconName;
      tone?: string;
      summary: string;
      done: boolean;
    }
  > = {
    about: {
      title: "About me",
      eyebrow: "The little things",
      icon: "UserRound",
      summary: about.length
        ? about.join(" · ") + (draft.bio.trim() ? " · bio written" : "")
        : draft.bio.trim()
          ? draft.bio.trim()
          : "Pronouns, pet name and a little about you",
      done: !!draft.bio.trim() || about.length > 0,
    },
    safewords: {
      title: "Safewords",
      eyebrow: "These always win",
      icon: "OctagonX",
      tone: "text-destructive",
      summary: words.length
        ? words.map((w) => (cleanText(w.color) || "Word") + ": " + cleanText(w.word)).join(" · ")
        : "Not set yet — set these first",
      done: words.some((w) => w.emergency && !!cleanText(w.word)),
    },
    limits: {
      title: "Limits",
      eyebrow: "Hard · soft · conditional",
      icon: "ShieldAlert",
      tone: "text-destructive",
      summary:
        hard || soft || conds.length
          ? [
              hard ? plural(hard, "hard limit") : "",
              soft ? plural(soft, "soft limit") : "",
              conds.length ? plural(conds.length, "conditional") : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : "Where the line is — and when it moves",
      done: hard + soft + conds.length > 0,
    },
    wishes: {
      title: "Wish lists",
      eyebrow: "More of this, please",
      icon: "Sparkles",
      tone: "text-tertiary",
      summary: wishTotal
        ? [
            draft.want_to_try.length ? plural(draft.want_to_try.length, "wanna-try") : "",
            draft.favorites.length ? plural(draft.favorites.length, "favourite") : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "Wanna-trys and favourites",
      done: wishTotal > 0,
    },
    aftercare: {
      title: "Aftercare",
      eyebrow: "When it’s over",
      icon: "Bath",
      summary: careLine || draft.aftercare.trim() || "What you need after",
      done: !!careLine || !!draft.aftercare.trim(),
    },
  };
  const current = sheet ? sheets[sheet] : null;
  return (
    <Page>
      <Heading
        eyebrow="For your partner’s eyes"
        title="Your profile"
        subtitle="Who you are and where the line is. Only your partner sees this."
      />
      {locked && <SetupBanner />}
      <ErrorBox message={intimacy.error || desire.error} />
      <Card>
        <View className="flex-row items-center gap-4">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={draft.avatar_path || avatar ? "Change photo" : "Add a photo"}
            accessibilityState={{ disabled: locked || a.busy }}
            disabled={locked || a.busy}
            onPress={pickPhoto}
            className="rounded-full web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <Avatar path={draft.avatar_path} localUri={avatar?.uri} name={name || "?"} size={72} />
            {!locked && (
              <View className="absolute -bottom-0.5 -right-0.5 h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-primary">
                <LucideIcon name="Camera" className="h-3.5 w-3.5 text-primary-foreground" />
              </View>
            )}
          </Pressable>
          <View className="flex-1">
            <Field label="Chosen name" value={name} onChange={setName} maxLength={80} />
          </View>
        </View>
        <ErrorBox message={avatarError} />
        {isWife && !locked ? (
          <>
            <Choice
              label="What the app calls you"
              choices={[...WIFE_TITLE_OPTIONS, CUSTOM_TITLE_CHOICE]}
              value={her.choice}
              onChange={(x) => setHer({ choice: x, custom: her.custom })}
              display={(v) => (v === CUSTOM_TITLE_CHOICE ? "Type my own…" : v)}
            />
            {her.choice === CUSTOM_TITLE_CHOICE && (
              <Field
                label="Your own title"
                value={her.custom}
                onChange={(v) => setHer({ ...her, custom: v })}
                maxLength={TITLE_MAX}
                placeholder="Princess, Pet, Kitten…"
              />
            )}
            <Choice
              label="What you call him"
              choices={[...HUSBAND_TITLE_OPTIONS, CUSTOM_TITLE_CHOICE]}
              value={his.choice}
              onChange={(x) => setHis({ choice: x, custom: his.custom })}
              display={(v) => (v === CUSTOM_TITLE_CHOICE ? "Type my own…" : v)}
            />
            {his.choice === CUSTOM_TITLE_CHOICE && (
              <Field
                label="His title"
                value={his.custom}
                onChange={(v) => setHis({ ...his, custom: v })}
                maxLength={TITLE_MAX}
                placeholder="Captain, King, Owner…"
              />
            )}
            <Text className="text-caption leading-5 text-muted-foreground">
              {"You’re his " +
                (herValue || "…") +
                ", he’s your " +
                (hisValue || "…") +
                ". That’s what the app calls you both — on your screens and his."}
            </Text>
          </>
        ) : (
          !isWife && (
            <Text className="text-caption leading-5 text-muted-foreground">
              {"She calls you " +
                savedHis +
                " and answers to " +
                savedHer +
                ". Only she can change your titles."}
            </Text>
          )
        )}
      </Card>
      {!locked && (
        <MenuGroup>
          {(Object.keys(sheets) as ProfileSheet[]).map((key) => (
            <SummaryRow
              key={key}
              title={sheets[key].title}
              summary={sheets[key].summary}
              icon={sheets[key].icon}
              tone={sheets[key].tone}
              done={sheets[key].done}
              onPress={() => setSheet(key)}
            />
          ))}
        </MenuGroup>
      )}
      <ErrorBox message={a.error} />
      {!!a.message && !dirty && <Hint>{a.message}</Hint>}
      {dirty && (
        <Text className="text-caption text-tertiary">
          Unsaved changes — save to show your partner.
        </Text>
      )}
      <Action label={saveLabel} disabled={a.busy} onPress={() => void a.run(save)} />
      {!locked && <LifeDetails mode="profile" />}
      <WidgetDeck id="profile-tools" title="Profile shortcuts" widgets={[
        {id:"profile-navigation",title:"More about you",fixed:true,content:<Section title="More about you">
        <MenuGroup>
          <NavigationRow
            title="Your body list"
            subtitle="Freely, ask first, strictly off limits — and your hotspots"
            icon="PersonStanding"
            onPress={() => router.push(R.body)}
          />
          <NavigationRow
            title="What I crave"
            subtitle="Fantasies, closeness & the things you love"
            icon="Flame"
            onPress={() => router.push(R.desire)}
          />
          <NavigationRow
            title="Contraception"
            subtitle="Methods, your proposal & partner feedback"
            icon="ShieldCheck"
            onPress={() => router.push(R.contraception)}
          />
        </MenuGroup>
      </Section>},
        {id:"profile-status",title:"Profile status",halfSafe:true,content:<Card><Text className="text-h6">{dirty?"Unsaved profile edits":locked?"Profile setup required":"Profile editor"}</Text><Hint>Save changes using the main profile action. Privacy and safety settings remain in the main editor.</Hint></Card>}
      ]}/>
      <Sheet
        open={!!current}
        onClose={() => setSheet(null)}
        title={current?.title ?? ""}
        eyebrow={current?.eyebrow}
        maxHeight={0.9}
      >
        {sheet === "about" && (
          <>
            <Field
              label="Pronouns"
              value={draft.pronouns}
              onChange={(v) => set("pronouns", v)}
              maxLength={40}
              placeholder="she/her, he/him…"
            />
            <Field
              label="What I like to be called"
              value={draft.pet_name}
              onChange={(v) => set("pet_name", v)}
              maxLength={60}
              placeholder="Kitten, Sir, trouble…"
            />
            <Field
              label="About me"
              value={draft.bio}
              onChange={(v) => set("bio", v)}
              multiline
              maxLength={500}
              placeholder="The things they should know…"
            />
          </>
        )}
        {sheet === "safewords" && (
          <SafewordsEditor
            words={words}
            onChange={setWords}
            signal={draft.nonverbal_signal}
            onSignal={(v) => set("nonverbal_signal", v)}
          />
        )}
        {sheet === "limits" && (
          <>
            {TIERS.map((spec) => (
              <TierEditor
                key={spec.key}
                spec={spec}
                items={draft[spec.key]}
                taken={taken}
                onChange={(next) => set(spec.key, next)}
              />
            ))}
            <ConditionalEditor items={conds} taken={taken} onChange={setConds} />
          </>
        )}
        {sheet === "wishes" &&
          WISHES.map((spec) => (
            <ListEditor
              key={spec.key}
              spec={spec}
              items={draft[spec.key]}
              taken={taken}
              onChange={(next) => set(spec.key, next)}
            />
          ))}
        {sheet === "aftercare" && (
          <AftercareEditor
            plan={plan}
            onPlan={setPlan}
            text={draft.aftercare}
            onText={(v) => set("aftercare", v)}
          />
        )}
        <ErrorBox message={a.error} />
        <View className="flex-row gap-2 pt-1">
          <View className="flex-1">
            <Action label="Done" secondary disabled={a.busy} onPress={() => setSheet(null)} />
          </View>
          <View className="flex-1">
            <Action
              label={a.busy ? "Saving…" : "Save"}
              disabled={a.busy}
              onPress={() =>
                void a.run(async () => {
                  await save();
                  setSheet(null);
                })
              }
            />
          </View>
        </View>
      </Sheet>
    </Page>
  );
}

function ReadList({ spec, items, where }: { spec: ListSpec; items: string[]; where: string }) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        <LucideIcon name={spec.icon} className={"h-4 w-4 " + spec.tone} />
        <Text className="text-h6 flex-1">{spec.title}</Text>
        {items.length > 0 && (
          <Text className="text-caption text-muted-foreground">{items.length}</Text>
        )}
      </View>
      {items.length ? (
        <View className="flex-row flex-wrap gap-2">
          {items.map((x, i) => (
            <Chip key={i + "-" + x} label={x} quote={where + " › " + spec.title} />
          ))}
        </View>
      ) : (
        <Text className="text-caption text-muted-foreground">Nothing listed yet.</Text>
      )}
    </View>
  );
}

/** Read-only view of my partner's profile, with mutual yeses and conflicts. */
function PartnerProfile({ bm, theme, intimacy, desire }: ProfileData) {
  const name = intimacy.partner ? memberName(bm.relationship, intimacy.partner) : "Your partner";
  const they = bm.relationship?.role === "husband" ? "she" : "he";
  const them = they === "she" ? "her" : "him";
  const p = intimacy.theirs;
  const theirAnswers = desire.theirs?.answers;
  const words = useMemo(() => parseSafewords(theirAnswers, p), [theirAnswers, p]);
  const conds = useMemo(() => parseConditionalLimits(theirAnswers), [theirAnswers]);
  const plan = useMemo(() => parseAftercare(theirAnswers), [theirAnswers]);
  const mutual = p && intimacy.mine ? mutualYeses(intimacy.mine, p) : [];
  const conflicts = p && intimacy.mine ? offTheTable(intimacy.mine, p) : [];
  const where = name + "’s profile";
  return (
    <Page>
      {intimacy.loading ? (
        <ActivityIndicator color={theme.colors.primary} />
      ) : !intimacy.partner ? (
        <>
          <Heading
            title="No partner yet"
            subtitle={
              (they === "she" ? "Her" : "His") + " profile shows up here once " + they + " joins."
            }
          />
          <Action
            label={"Invite your " + wifeTitle(bm.relationship)}
            onPress={() => router.push(R.partner)}
          />
        </>
      ) : (
        <>
          <View className="flex-row items-center gap-4">
            <Avatar path={p?.avatar_path} name={name} size={80} />
            <View className="flex-1 gap-1">
              <Eyebrow>
                {bm.relationship?.role === "husband"
                  ? "Your " + wifeTitle(bm.relationship)
                  : "Your " + husbandTitle(bm.relationship)}
              </Eyebrow>
              <Text className="text-h1">{name}</Text>
              {!!p?.pronouns && <Hint>{p.pronouns}</Hint>}
            </View>
          </View>
          {intimacy.unavailable ? (
            <SetupBanner />
          ) : !p ? (
            <Card>
              <Text className="text-h4">Nothing filled in yet</Text>
              <Hint>
                Nudge {them} to fill in safewords and limits. Until then, check in often and assume
                nothing.
              </Hint>
            </Card>
          ) : (
            <>
              {(!!p.pet_name || !!p.bio) && (
                <Card>
                  {!!p.pet_name && (
                    <View className="gap-0.5">
                      <Eyebrow>Likes to be called</Eyebrow>
                      <Text className="text-h3">{p.pet_name}</Text>
                    </View>
                  )}
                  {!!p.bio && (
                    <View className="gap-0.5">
                      <Eyebrow>About {them}</Eyebrow>
                      <Text quote={where + " › About"} className="text-body leading-6">
                        {p.bio}
                      </Text>
                    </View>
                  )}
                </Card>
              )}
              <LifeDetails mode="profile" partnerOnly />
              <Card glow>
                <View className="flex-row items-center gap-2">
                  <LucideIcon name="OctagonX" className="h-5 w-5 text-destructive" />
                  <Text className="text-h4">Safewords — always respected</Text>
                </View>
                {words.length ? (
                  words.map((w, i) => {
                    const tone = colorTone(w.color);
                    return (
                      <View
                        key={i + w.word}
                        className="flex-row items-start gap-3 rounded-xl bg-background/40 px-3 py-2"
                      >
                        <View className={"mt-1.5 h-3 w-3 rounded-full " + tone.dot} />
                        <View className="flex-1 gap-0.5">
                          <View className="flex-row flex-wrap items-center gap-x-2">
                            <Text quote={where + " › Safewords"} className={"text-h5 " + tone.text}>
                              {w.word}
                            </Text>
                            <Text className="text-caption uppercase tracking-[1.5px] text-muted-foreground">
                              {w.color + (w.emergency ? " · emergency stop" : "")}
                            </Text>
                          </View>
                          {!!w.meaning && (
                            <Text
                              quote={where + " › Safewords › " + w.word}
                              className="text-body leading-5 text-foreground"
                            >
                              {w.meaning}
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })
                ) : (
                  <Hint>No safewords set — ask before anything starts.</Hint>
                )}
                <Hint>{"Can’t talk: " + (cleanText(p.nonverbal_signal) || "not set — ask!")}</Hint>
              </Card>
              {mutual.length > 0 && (
                <Card>
                  <Eyebrow>Mutual yeses</Eyebrow>
                  <Hint>You’re both into these. Just saying.</Hint>
                  <View className="flex-row flex-wrap gap-2">
                    {mutual.map((x, i) => (
                      <Chip key={i + "-" + x} label={x} quote={where + " › Mutual yeses"} />
                    ))}
                  </View>
                </Card>
              )}
              {conflicts.length > 0 && (
                <Card>
                  <Text className="text-h5 text-destructive">Off the table</Text>
                  <Hint>On your wish list, but a hard limit for {them}. Let it go.</Hint>
                  <View className="flex-row flex-wrap gap-2">
                    {conflicts.map((x, i) => (
                      <Chip key={i + "-" + x} label={x} quote={where + " › Off the table"} />
                    ))}
                  </View>
                </Card>
              )}
              <Card>
                <Text className="text-h4">Limits</Text>
                {TIERS.map((spec, i) => (
                  <View key={spec.key} className={i ? "border-t border-border pt-3" : undefined}>
                    <ReadList spec={spec} items={p[spec.key]} where={where + " › Limits"} />
                  </View>
                ))}
                <View className="gap-2 border-t border-border pt-3">
                  <View className="flex-row items-center gap-2">
                    <LucideIcon name={CONDITIONAL.icon} className={"h-4 w-4 " + CONDITIONAL.tone} />
                    <Text className="text-h6 flex-1">{CONDITIONAL.title}</Text>
                    {conds.length > 0 && (
                      <Text className="text-caption text-muted-foreground">{conds.length}</Text>
                    )}
                  </View>
                  {conds.length ? (
                    conds.map((c) => (
                      <View key={c.id} className="gap-0.5 rounded-xl bg-muted px-3 py-2">
                        <Text quote={where + " › Conditional limits"} className="text-h6">
                          {c.text}
                        </Text>
                        {!!c.note && (
                          <Text
                            quote={where + " › Conditional limits › " + c.text}
                            className="text-body leading-5 text-muted-foreground"
                          >
                            {c.note}
                          </Text>
                        )}
                        {!!c.updated_at && (
                          <Text className="text-[11px] text-muted-foreground">
                            {"Updated " + formatWhen(c.updated_at)}
                          </Text>
                        )}
                      </View>
                    ))
                  ) : (
                    <Text className="text-caption text-muted-foreground">Nothing listed yet.</Text>
                  )}
                </View>
              </Card>
              <Card>
                <Text className="text-h4">Wish lists</Text>
                {WISHES.map((spec, i) => (
                  <View key={spec.key} className={i ? "border-t border-border pt-3" : undefined}>
                    <ReadList spec={spec} items={p[spec.key]} where={where + " › Wish lists"} />
                  </View>
                ))}
              </Card>
              <Card>
                <Eyebrow>Aftercare</Eyebrow>
                {isBlankAftercare(plan) && !p.aftercare ? (
                  <Text className="text-body leading-6">
                    {"Not written yet. Ask what " + they + " needs."}
                  </Text>
                ) : (
                  <View className="gap-2">
                    {!!plan.holdMinutes && (
                      <CareLine
                        icon="HeartHandshake"
                        text={"Hold " + them + " for " + holdLabel(plan.holdMinutes)}
                        where={where}
                      />
                    )}
                    {plan.hydration && (
                      <CareLine icon="GlassWater" text="Bring water" where={where} />
                    )}
                    {!!plan.praise && (
                      <CareLine
                        icon="MessageCircleHeart"
                        text={"Tell " + them + ": “" + plan.praise + "”"}
                        where={where}
                      />
                    )}
                    {!!plan.checkInMinutes && (
                      <CareLine
                        icon="AlarmClock"
                        text={"Check in " + checkInLabel(plan.checkInMinutes).toLowerCase()}
                        where={where}
                      />
                    )}
                    {plan.comfortItems.length > 0 && (
                      <View className="flex-row flex-wrap gap-2">
                        {plan.comfortItems.map((c) => (
                          <Chip key={c} label={c} quote={where + " › Aftercare"} />
                        ))}
                      </View>
                    )}
                    {!!p.aftercare && (
                      <View className="gap-0.5 pt-1">
                        <Text className="text-caption uppercase tracking-[1.5px] text-muted-foreground">
                          Anything else
                        </Text>
                        <Text quote={where + " › Aftercare"} className="text-body leading-6">
                          {p.aftercare}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </Card>
            </>
          )}
          <ErrorBox message={intimacy.error || desire.error} />
        </>
      )}
    </Page>
  );
}

function CareLine({ icon, text, where }: { icon: IconName; text: string; where: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <LucideIcon name={icon} className="h-4 w-4 text-tertiary" />
      <Text quote={where + " › Aftercare"} className="flex-1 text-body leading-6">
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { width: "100%", height: "100%" } });
