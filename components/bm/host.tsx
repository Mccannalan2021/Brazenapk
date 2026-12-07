import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Input } from "~/components/ui/input";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Glow,
  Heading,
  Hint,
  Page,
  Sheet,
  Text,
  plural,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { useIntimacy } from "~/lib/bm/intimacy";
import { useDesire } from "~/lib/bm/desire";
import {
  type ChatLine,
  type HostEdit,
  HostUnavailableError,
  actionOf,
  applyEdit,
  askHost,
  catalog,
  coverage,
  HOST_NAME,
  describe,
  forgetConversation,
  hasConsented,
  saveConsent,
  snapshot,
  useConversation,
} from "~/lib/bm/host";
import { R } from "~/lib/bm/routes";
import { usePowers } from "~/lib/bm/powers";
import { PERSONAS, type Persona, usePersona } from "~/lib/bm/persona";
import { PersonaChoices } from "./persona-picker";
import { HOST_PAUSED_IN_DEVELOPMENT } from "~/lib/bm/host-name";

const FIRST_OPENER = "Hi. I just walked in.";
const RETURN_OPENER =
  "I’m back. Pick up where we left off — and dig deeper into anything we only skimmed last time.";
/** The developer menu (Preferences): Scott as the app's flow expert, ending in one bug_report action. */
const PLAN_OPENER =
  "I’m here from your developer menu to plan a change, not for my profile. Act as this app’s product planner and flow expert. Ask me, one question at a time, what I want changed or added and why, which screens it touches (use app_screens), what data it needs, and how it should behave for both of us. Keep the flirting to a minimum here. Then propose ONE change_plan action: a clear title, a summary, which apps it belongs to (mobile for screens and copy, backend for Supabase schema, RLS, RPCs, Edge Functions and your own prompt, api for the safety-copies API), the screens, the data touched, ordered steps each tagged with its app in brackets, and the risks. The agents in each app’s chat will read it and plan the build from there.";
const SUPPORT_OPENER =
  "I’m here from your developer menu, not for my profile. Act as this app’s flow expert and help me log a bug or a feature request properly: ask me, one question at a time, what I was doing and on which screen (use app_screens), what I expected and what happened instead, how often it happens, and anything else a developer would need. Keep the flirting to a minimum here. When you have enough, propose ONE bug_report action with everything written up in detail — kind bug or feature, a clear title, severity for bugs, and the screen.";

function goToApp() {
  router.replace(R.home);
}
let lineId = 0;
const nextId = () => "l" + ++lineId;

function Consent({ onAccept }: { onAccept: () => void }) {
  const [adult, setAdult] = useState(false);
  const [aware, setAware] = useState(false);
  const Check = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      className="flex-row items-start gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <View
        className={
          on
            ? "mt-0.5 h-5 w-5 items-center justify-center rounded-md bg-primary"
            : "mt-0.5 h-5 w-5 rounded-md border border-border"
        }
      >
        {on && <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />}
      </View>
      <Text className="text-body flex-1 leading-6">{label}</Text>
    </Pressable>
  );
  return (
    <Page>
      <Heading
        eyebrow="Before we begin"
        title={"Meet " + HOST_NAME}
        subtitle={
          HOST_NAME +
          " is your AI confidant. He asks the questions you’d blush to ask yourself — kinks, toys, positions, every inch of your body, what you love, what you’re curious about and what’s never happening — and builds your complete profile from your answers."
        }
        icon="Sparkles"
      />
      <Card>
        <Text className="text-h5">How it works</Text>
        <Hint>
          You chat; {HOST_NAME} suggests changes to your profile. Nothing is saved until you tap
          Save on each one. Whatever you save, your spouse can read.
        </Hint>
        <Hint>
          Your messages are sent to an outside AI service (Anthropic) to write replies. The
          conversation itself isn’t kept in the app — it disappears when you close or reload it.
        </Hint>
      </Card>
      <Check on={adult} label="I’m 18 or older." onPress={() => setAdult((x) => !x)} />
      <Check
        on={aware}
        label="I understand my messages are processed by an AI service to answer me."
        onPress={() => setAware((x) => !x)}
      />
      <Action label="Let’s talk" icon="ArrowRight" disabled={!adult || !aware} onPress={onAccept} />
      <Action label="Not now — take me to the app" secondary onPress={goToApp} />
    </Page>
  );
}

/** Scott's proposals: profile edits he saves, and (his powers) actions he confirms. */
export function EditCard({
  line,
  busy,
  onSave,
  onSkip,
}: {
  line: ChatLine;
  busy: boolean;
  onSave: (i: number) => void;
  onSkip: (i: number) => void;
}) {
  const pending = line.edits?.filter((e) => e.state === "pending").length ?? 0;
  const acts = !!line.edits?.some((x) => x.edit.kind === "action");
  return (
    <View className="gap-2 rounded-3xl border border-primary/40 bg-secondary p-4">
      <Eyebrow>
        {pending
          ? acts
            ? "Shall I? Confirm each one"
            : "Save to your profile?"
          : acts
            ? "Done, as you wished"
            : "Profile updated"}
      </Eyebrow>
      {line.edits?.map((x, i) => (
        <View key={i} className="gap-2">
          <View className="flex-row items-center gap-2">
            <Text
              className={
                x.state === "skipped"
                  ? "text-body flex-1 text-muted-foreground line-through"
                  : "text-body flex-1 text-secondary-foreground"
              }
            >
              {describe(x.edit)}
            </Text>
            {x.state === "pending" ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Skip: " + describe(x.edit)}
                  disabled={busy}
                  hitSlop={8}
                  onPress={() => onSkip(i)}
                  className="rounded-full border border-border px-3 py-1"
                >
                  <Text className="text-caption">Skip</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    (x.edit.kind === "action" ? "Do it: " : "Save: ") + describe(x.edit)
                  }
                  disabled={busy}
                  hitSlop={8}
                  onPress={() => onSave(i)}
                  className="rounded-full bg-primary px-3 py-1"
                >
                  <Text className="text-caption text-primary-foreground">
                    {x.edit.kind === "action" ? "Do it" : "Save"}
                  </Text>
                </Pressable>
              </>
            ) : x.state === "saved" ? (
              <LucideIcon name="Check" className="h-4 w-4 text-success" />
            ) : null}
          </View>
          {x.state === "pending" && !!x.error && (
            <View className="flex-row items-start gap-2 rounded-2xl bg-background/60 px-3 py-2">
              <LucideIcon name="CircleAlert" className="mt-0.5 h-4 w-4 text-primary" />
              <Text className="text-caption flex-1 text-foreground">{x.error}</Text>
            </View>
          )}
        </View>
      ))}
      {pending > 1 && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => line.edits?.forEach((x, i) => x.state === "pending" && onSave(i))}
          className="items-center rounded-full bg-primary py-2"
        >
          <Text className="text-caption text-primary-foreground">
            {(acts ? "Confirm all " : "Save all ") + pending}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Chat with the AI host. Edits it proposes are saved only when the user taps Save. */
export function PausedHostScreen() {
  return <Page>
    <Heading title="Scott.AI is paused" subtitle="The AI assistant is temporarily unavailable." />
    <Card><Hint>Your existing data and settings are unchanged. You can still use the rest of the app.</Hint>
      <Action label="Return home" onPress={() => router.replace(R.home)} />
    </Card>
  </Page>;
}
export function HostScreen() {
  if (HOST_PAUSED_IN_DEVELOPMENT) return <PausedHostScreen />;
  return <ActiveHostScreen />;
}
function ActiveHostScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  // ?support=1: the developer menu — same Scott, a separate conversation about logging an issue.
  const params = useLocalSearchParams<{ support?: string }>();
  // "1" = log an issue, "plan" = plan a change.
  const support = params.support === "1" ? "issue" : params.support === "plan" ? "plan" : null;
  const [consented, setConsented] = useState<boolean | null>(null);
  const voice = usePersona();
  useEffect(() => {
    if (uid) void hasConsented(uid).then(setConsented);
  }, [uid]);
  if (!uid || consented === null || voice.loading)
    return (
      <Page>
        <Hint>Dimming the lights…</Hint>
      </Page>
    );
  if (!consented)
    return (
      <Consent
        onAccept={() => {
          void saveConsent(uid);
          setConsented(true);
        }}
      />
    );
  // Everyone picks a voice once, the first time the chat opens (also in Preferences).
  if (!support && !voice.asked) return <AskPersona onPick={voice.choose} />;
  // The user's pick answers everywhere, the developer menu included; each persona keeps its own conversation
  // (remounts on switch).
  const persona: Persona = voice.persona;
  return (
    <Chat
      key={persona}
      uid={uid}
      support={support}
      persona={persona}
      onPick={!support && voice.canSave ? voice.choose : undefined}
    />
  );
}

/** The first-time ask: who do you want to talk to? */
function AskPersona({ onPick }: { onPick: (p: Persona) => Promise<void> }) {
  const a = useAction();
  return (
    <Page>
      <Heading
        eyebrow="Your AI"
        title="Who do you want to talk to?"
        subtitle="Pick a voice for your chat. You can switch any time from the top of the chat or in Preferences."
        icon="MessagesSquare"
      />
      <PersonaChoices disabled={a.busy} onPick={(p) => void a.run(() => onPick(p))} />
      <ErrorBox message={a.error} />
    </Page>
  );
}

/** Switch voices from the chat header; saves to Preferences. */
function PersonaSheet({
  open,
  value,
  onClose,
  onPick,
}: {
  open: boolean;
  value: Persona;
  onClose: () => void;
  onPick: (p: Persona) => Promise<void>;
}) {
  const a = useAction();
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Your AI" title="Who do you want to talk to?">
      <View className="gap-3">
        <PersonaChoices
          value={value}
          disabled={a.busy}
          onPick={(p) =>
            void a.run(async () => {
              if (p !== value) await onPick(p);
              onClose();
            })
          }
        />
        <ErrorBox message={a.error} />
      </View>
    </Sheet>
  );
}

function Chat({
  uid,
  support,
  persona,
  onPick,
}: {
  uid: string;
  support: "issue" | "plan" | null;
  persona: Persona;
  /** Set when this user may switch personas (outside the developer menu). */
  onPick?: (p: Persona) => Promise<void>;
}) {
  const who = PERSONAS[persona];
  const [picking, setPicking] = useState(false);
  // Isabel was asked for but the server answered as Scott (its persona update isn't live yet).
  const [standIn, setStandIn] = useState(false);
  const bm = useBM();
  const { theme } = useTheme();
  const intimacy = useIntimacy();
  const desire = useDesire();
  const powers = usePowers();
  const convoKey = support ? uid + ":" + support : persona === "scott" ? uid : uid + ":" + persona;
  const [convo, setConvo] = useConversation(convoKey);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState("");
  const [saving, setSaving] = useState(false);
  const list = useRef<FlatList<ChatLine>>(null);
  const sending = useRef(false);
  const latest = useRef(convo);
  latest.current = convo;
  const role = bm.relationship?.role;
  const ready = !intimacy.loading && !desire.loading;
  const [leaving, setLeaving] = useState(false);
  const unsaved = React.useMemo(() => convo.lines.reduce(
    (n, l) => n + (l.edits?.filter((x) => x.state === "pending").length ?? 0),
    0,
  ), [convo.lines]);
  // Leaving is always allowed; only pause to offer saving answers that would otherwise be lost.
  function leave() {
    if (unsaved) setLeaving(true);
    else goToApp();
  }

  const snapInput = React.useMemo(() => ({
    role,
    wifeTitle: wifeTitle(bm.relationship),
    husbandTitle: husbandTitle(bm.relationship),
    displayName: bm.profile?.display_name ?? "",
    profile: intimacy.mine,
    desire: desire.mine,
    desireAvailable: !desire.unavailable,
    relationshipId: bm.relationship?.partner_joined ? bm.relationship.relationship_id : undefined,
  }), [role, bm.relationship, bm.profile?.display_name, intimacy.mine, desire.mine, desire.unavailable]);
  const progress = React.useMemo(() => coverage(snapInput).percent, [snapInput]);
  const opener =
    support === "plan"
      ? PLAN_OPENER
      : support
        ? SUPPORT_OPENER
        : progress > 0
          ? RETURN_OPENER
          : FIRST_OPENER;
  // The profile snapshot and, with his powers on, the roster he can act on. Resent only on change.
  function context() {
    const snap = snapshot(snapInput);
    const block = powers.block();
    return {
      key: snap + "\n" + block,
      text: "<profile_snapshot>\n" + snap + "\n</profile_snapshot>" + (block ? "\n" + block : ""),
    };
  }

  async function send(text: string, showMine = true) {
    const clean = text.trim();
    if (!clean || sending.current) return;
    sending.current = true;
    setError("");
    setThinking(true);
    const mine: ChatLine = { id: nextId(), from: "me", text: clean };
    if (showMine) setConvo((c) => ({ ...c, lines: [...c.lines, mine] }));
    setDraft("");
    const ctx = context();
    try {
      // Only resend the profile when it changed since the host last saw it.
      const base = latest.current;
      // The full catalog of questions goes along once, at the start of a conversation.
      const start = base.turns.length ? "" : "<catalog>\n" + catalog(role) + "\n</catalog>\n";
      const res = await askHost(
        base.turns,
        clean,
        start + (ctx.key === base.lastContext ? "" : ctx.text),
        undefined,
        persona,
      );
      setUnavailable("");
      setStandIn(persona !== "scott" && res.persona !== persona);
      // Isabel texts in bursts: each line of her reply is its own bubble; cards and chips go on the last.
      const texts =
        res.persona === "isabel"
          ? res.reply
              .split("\n")
              .map((t) => t.trim())
              .filter(Boolean)
          : [];
      const bubbles = texts.length ? texts : [res.reply || "…"];
      setConvo((c) => ({
        lines: [
          ...c.lines,
          ...bubbles.map((text, i): ChatLine => {
            const end = i === bubbles.length - 1;
            return {
              id: nextId(),
              from: "host",
              text,
              quick: end ? res.quick : undefined,
              edits:
                end && res.edits.length
                  ? res.edits.map((edit) => ({ edit, state: "pending" as const }))
                  : undefined,
            };
          }),
        ],
        // Append-only: the function's turn pair goes on the end untouched.
        turns: res.turn.length ? [...c.turns, ...res.turn] : c.turns,
        lastContext: res.turn.length ? ctx.key : c.lastContext,
      }));
    } catch (e) {
      if (e instanceof HostUnavailableError) setUnavailable(e.message);
      else setError(e instanceof Error ? e.message : who.name + " couldn’t answer. Try again.");
      // The host never answered, so drop my line and let me resend it.
      if (showMine) {
        setConvo((c) => ({ ...c, lines: c.lines.filter((l) => l.id !== mine.id) }));
        setDraft(clean);
      }
    } finally {
      sending.current = false;
      setThinking(false);
    }
  }

  // Say hello the first time the chat opens (once data is loaded).
  useEffect(() => {
    if (ready && !convo.lines.length && !convo.turns.length) void send(opener, false);
  }, [ready]);

  useEffect(() => {
    const t = setTimeout(() => list.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [convo.lines.length, thinking]);

  const queue = useRef(Promise.resolve());
  function setEditState(
    lineIdx: string,
    i: number,
    state: "saved" | "skipped" | "pending",
    error?: string,
  ) {
    setConvo((c) => ({
      ...c,
      lines: c.lines.map((l) =>
        l.id === lineIdx && l.edits
          ? { ...l, edits: l.edits.map((x, j) => (j === i ? { ...x, state, error } : x)) }
          : l,
      ),
    }));
  }
  function save(line: ChatLine, i: number, edit: HostEdit) {
    setEditState(line.id, i, "saved");
    // Saves run one at a time so list and desire edits never race each other.
    queue.current = queue.current.then(async () => {
      setSaving(true);
      try {
        if (edit.kind === "action") await powers.run(actionOf(edit));
        else await applyEdit(edit, { uid, role, rid: bm.relationship?.relationship_id });
      } catch (e) {
        // On the card itself: the chat's error box sits below and is easy to miss.
        setEditState(
          line.id,
          i,
          "pending",
          e instanceof Error ? e.message : "That didn’t save. Try again.",
        );
      } finally {
        setSaving(false);
      }
      await Promise.all([intimacy.reload(), desire.reload(), bm.refresh()]);
    });
  }

  const last = convo.lines[convo.lines.length - 1];
  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} className="flex-1 bg-background">
      <Glow />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <View className="flex-row items-center gap-3 border-b border-border px-5 py-3 w-full max-w-2xl self-center">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={10}
            onPress={leave}
          >
            <LucideIcon name="ChevronLeft" className="h-6 w-6 text-foreground" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={onPick ? "Talking to " + who.name + ". Change who you talk to" : who.name}
            disabled={!onPick || thinking}
            onPress={() => setPicking(true)}
            className="flex-1 flex-row items-center gap-3 active:opacity-70"
          >
          <View className="h-10 w-10 items-center justify-center rounded-full border border-primary/40 bg-secondary">
            <LucideIcon name={who.icon} className="h-4 w-4 text-secondary-foreground" />
          </View>
          <View className="flex-1">
            <View className="flex-row items-center gap-1">
              <Text className="text-h5">{who.name}</Text>
              {!!onPick && (
                <LucideIcon name="ChevronDown" className="h-4 w-4 text-muted-foreground" />
              )}
            </View>
            <Text className="text-caption text-muted-foreground">
              {thinking
                ? "Typing…"
                : saving
                  ? "Saving…"
                  : support
                    ? support === "plan"
                      ? "Developer menu · plan a change with him"
                      : "Developer menu · tell him what went wrong"
                    : intimacy.ready && desire.ready
                      ? "Your profile · " +
                        progress +
                        "% complete" +
                        (powers.on ? " · powers on" : "")
                      : "Your confidant"}
            </Text>
          </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Finish later and go to the app"
            onPress={leave}
            className="rounded-full border border-primary/50 px-3 py-1.5 active:opacity-70"
          >
            <Text className="text-caption text-secondary-foreground">Finish later</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start over"
            hitSlop={10}
            disabled={thinking}
            onPress={() => {
              forgetConversation(convoKey);
              const fresh = { lines: [], turns: [], lastContext: "" };
              latest.current = fresh;
              setConvo(fresh);
              setError("");
              void send(opener, false);
            }}
          >
            <LucideIcon name="RotateCcw" className="h-5 w-5 text-muted-foreground" />
          </Pressable>
        </View>
        <FlatList
          ref={list}
          data={convo.lines}
          keyExtractor={(l) => l.id}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="p-5 gap-3 w-full max-w-2xl self-center"
          ListHeaderComponent={
            standIn && !unavailable ? (
              <Card>
                <Eyebrow>Isabel isn’t switched on yet</Eyebrow>
                <Hint>
                  {"Her voice needs a quick backend update. Until then " +
                    HOST_NAME +
                    " is answering for her here."}
                </Hint>
              </Card>
            ) : unavailable ? (
              <Card glow>
                <Eyebrow>Almost ready</Eyebrow>
                <Text className="text-h4">{who.name} hasn’t moved in yet</Text>
                <Hint>
                  The private AI connection is still being set up in your backend. Everything else
                  in the app works — come back soon and he’ll be waiting.
                </Hint>
                <Action label="Try again" secondary onPress={() => void send(opener, false)} />
              </Card>
            ) : null
          }
          renderItem={({ item: line }) => (
            <View className="gap-2">
              <View
                className={
                  line.from === "me"
                    ? "self-end max-w-[85%] rounded-3xl rounded-br-md bg-primary px-4 py-3"
                    : "self-start max-w-[85%] rounded-3xl rounded-bl-md border border-border bg-card px-4 py-3"
                }
              >
                <Text
                  className={
                    line.from === "me"
                      ? "text-body leading-6 text-primary-foreground"
                      : "text-body leading-6 text-foreground"
                  }
                >
                  {line.text}
                </Text>
              </View>
              {!!line.edits?.length && (
                <EditCard
                  line={line}
                  busy={thinking}
                  onSave={(i) => save(line, i, line.edits![i].edit)}
                  onSkip={(i) => setEditState(line.id, i, "skipped")}
                />
              )}
            </View>
          )}
          ListFooterComponent={
            <View className="gap-3">
              {thinking && (
                <View className="self-start rounded-3xl border border-border bg-card px-4 py-3">
                  <ActivityIndicator color={theme.colors.primary} />
                </View>
              )}
              {!thinking && last?.from === "host" && !!last.quick?.length && (
                <View className="flex-row flex-wrap gap-2">
                  {last.quick.map((q) => (
                    <Pressable
                      key={q}
                      accessibilityRole="button"
                      onPress={() => void send(q)}
                      className="rounded-full border border-primary/50 px-4 py-2 active:opacity-70"
                    >
                      <Text className="text-caption text-secondary-foreground">{q}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <ErrorBox message={error} />
              {leaving && (
                <Card glow>
                  <Eyebrow>Before you slip away</Eyebrow>
                  <Text className="text-h5">
                    {unsaved === 1
                      ? "1 answer isn’t saved yet"
                      : plural(unsaved, "answer") +
                        (unsaved === 1 ? " isn’t" : " aren’t") +
                        " saved yet"}
                  </Text>
                  <Hint>
                    {"Everything you’ve saved stays in your profile. Come back any time — " +
                      HOST_NAME +
                      " picks up right where you left off."}
                  </Hint>
                  <Action
                    label={unsaved === 1 ? "Save it and go" : "Save all " + unsaved + " and go"}
                    disabled={saving}
                    onPress={() => {
                      convo.lines.forEach((l) =>
                        l.edits?.forEach((x, i) => x.state === "pending" && save(l, i, x.edit)),
                      );
                      void queue.current.then(goToApp);
                    }}
                  />
                  <Action label="Go without saving" secondary onPress={goToApp} />
                  <Action
                    label="Stay a little longer"
                    secondary
                    onPress={() => setLeaving(false)}
                  />
                </Card>
              )}
            </View>
          }
        />
        <View className="flex-row items-end gap-2 border-t border-border px-4 py-3 w-full max-w-2xl self-center">
          <Input
            accessibilityLabel={"Message " + who.name}
            value={draft}
            onChangeText={setDraft}
            placeholder={
              unavailable
                ? who.name + " isn’t here yet"
                : support
                  ? support === "plan"
                    ? "Describe the change you want…"
                    : "Describe what happened…"
                  : who.placeholder
            }
            editable={!unavailable}
            multiline
            maxLength={2000}
            className="flex-1 min-h-12 max-h-32 rounded-3xl bg-card py-3"
            onSubmitEditing={() => void send(draft)}
            submitBehavior="submit"
            returnKeyType="send"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={thinking || !draft.trim() || !!unavailable}
            onPress={() => void send(draft)}
            className={
              thinking || !draft.trim()
                ? "h-12 w-12 items-center justify-center rounded-full bg-muted"
                : "h-12 w-12 items-center justify-center rounded-full bg-primary"
            }
          >
            <LucideIcon
              name="SendHorizontal"
              className={
                thinking || !draft.trim()
                  ? "h-5 w-5 text-muted-foreground"
                  : "h-5 w-5 text-primary-foreground"
              }
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      {!!onPick && (
        <PersonaSheet
          open={picking}
          value={persona}
          onClose={() => setPicking(false)}
          onPick={onPick}
        />
      )}
    </SafeAreaView>
  );
}
