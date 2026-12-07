import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Input } from "~/components/ui/input";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Glow,
  Hint,
  Sheet,
  Skeleton,
  Text,
  formatWhen,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { errorMessage } from "~/lib/bm/client";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R } from "~/lib/bm/routes";
import type { Role } from "~/lib/bm/positions";
import {
  STRANGER_LIMITS,
  deleteStranger,
  sendStranger,
  useStrangerChat,
  useStrangerWarning,
  type StrangerMessage,
} from "~/lib/bm/stranger-chat";

/** A message on its way: shown at once, dimmed, until the server has it. */
type Pending = StrangerMessage & { failed?: boolean };
const SCENES = [
  { id: "coffee", label: "Coffee shop", opener: "I ordered a coffee, but I think your smile is going to keep me awake." },
  { id: "train", label: "Night train", opener: "If you could get off at any station and start a new adventure, where would we go?" },
  { id: "market", label: "Night market", opener: "We have one hour and no plan. Show me your favourite corner of this place." },
  { id: "wedding", label: "Wedding guest", opener: "Do you know the couple, or are you here purely for the cake?" },
  { id: "museum", label: "Museum after hours", opener: "You look like someone with a very interesting story. May I hear it?" },
  { id: "hotel", label: "Hotel bar", opener: "I was beginning to think this seat was taken. Mind if I join you?" },
  { id: "gallery", label: "Art gallery", opener: "You have been studying that painting for ages. What do you see that everyone else is missing?" },
  { id: "bookshop", label: "Bookshop", opener: "We keep reaching for the same book. I think the universe is trying to introduce us." },
  { id: "airport", label: "Airport lounge", opener: "Long delay, interesting company. Tell me one thing about you that your boarding pass doesn't reveal." },
  { id: "masquerade", label: "Masquerade", opener: "I recognize your confidence, but not your face. Should I be curious or concerned?" },
];

/**
 * Chat with a stranger: the two of you play strangers who've just met, each under a nickname you
 * pick. Bubbles show the nickname, never your titles. The first time each of you opens it, a
 * warning explains the game; "Got it" is remembered on the server. The server deletes every
 * message at midnight in the couple's time zone (backend migrations 20261026140000, 20261026205000).
 */
export function StrangerChatScreen() {
  const bm = useBM();
  const chat = useStrangerChat();
  const warning = useStrangerWarning();
  const [draft, setDraft] = useState("");
  const [nickname, setNickname] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [sendError, setSendError] = useState("");
  const [ackError, setAckError] = useState("");
  const [acking, setAcking] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [scene, setScene] = useState(SCENES[0].id);
  const [flirtLevel, setFlirtLevel] = useState(2);
  const [showScene, setShowScene] = useState(false);
  const list = useRef<FlatList<StrangerMessage | Pending>>(null);

  const uid = bm.session?.user.id ?? null;
  const myRole: Role = bm.relationship?.role === "husband" ? "husband" : "wife";
  const partnerTitle =
    myRole === "husband" ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);

  // Your nickname starts as the last one you used (the server does the same when it's left empty).
  const lastMine = useMemo(
    () => [...chat.messages].reverse().find((m) => m.author_id === uid)?.alias ?? "",
    [chat.messages, uid],
  );
  const name = nickname ?? lastMine;

  // Pending messages leave once the server's copy has arrived.
  useEffect(() => {
    setPending((cur) =>
      cur.filter(
        (p) => p.failed || !chat.messages.some((m) => m.author_id === uid && m.body === p.body),
      ),
    );
  }, [chat.messages, uid]);

  const rows = useMemo(() => [...chat.messages, ...pending], [chat.messages, pending]);

  async function send(text: string, retryId?: string) {
    const body = text.trim();
    if (!body) return;
    const id = retryId ?? "pending-" + Date.now() + Math.random().toString(36).slice(2);
    const msg: Pending = {
      id,
      author_id: uid,
      author_role: myRole,
      alias: name.trim() || "Stranger",
      body,
      created_at: new Date().toISOString(),
    };
    setPending((cur) => [...cur.filter((p) => p.id !== id), msg]);
    setDraft("");
    setSendError("");
    try {
      await sendStranger(body, name);
      await chat.reload();
    } catch (e) {
      setPending((cur) => cur.map((p) => (p.id === id ? { ...p, failed: true } : p)));
      setSendError(errorMessage(e));
    }
  }

  async function remove(id: string) {
    setSendError("");
    setPicked(null);
    try {
      await deleteStranger(id);
      await chat.reload();
    } catch (e) {
      setSendError(errorMessage(e));
    }
  }

  async function acknowledge() {
    setAcking(true);
    setAckError("");
    try {
      await warning.acknowledge();
    } catch (e) {
      setAckError(errorMessage(e));
    } finally {
      setAcking(false);
    }
  }

  const leave = () => (router.canGoBack() ? router.back() : router.replace(R.settings));
  const ready = chat.ready && warning.ready;
  const loadError = chat.error || warning.error;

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
          <View className="h-10 w-10 items-center justify-center rounded-full border border-primary/40 bg-secondary">
            <LucideIcon name="VenetianMask" className="h-4 w-4 text-secondary-foreground" />
          </View>
          <View className="flex-1">
            <Text className="text-h5">Chat with a stranger</Text>
            <Text className="text-caption text-muted-foreground">
              {"Just you and " + partnerTitle + " · wiped every night at midnight"}
            </Text>
          </View>
        </View>

        {!ready ? (
          <View className="flex-1 p-5 gap-3 w-full max-w-2xl self-center">
            {loadError ? (
              <>
                <ErrorBox message={loadError} />
                <Action
                  label="Try again"
                  icon="RefreshCw"
                  secondary
                  onPress={() => {
                    void chat.reload();
                    void warning.reload();
                  }}
                />
              </>
            ) : (
              <Skeleton rows={3} lines={1} />
            )}
          </View>
        ) : (
          <FlatList
            ref={list}
            data={rows}
            keyExtractor={(m) => m.id}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
            contentContainerClassName="p-5 gap-2 w-full max-w-2xl self-center grow"
            ListHeaderComponent={
              <Card glow><View className="mb-3 gap-3">
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-1 gap-0.5">
                    <Eyebrow>TONIGHT’S MEET-CUTE</Eyebrow>
                    <Text className="text-h5">Pick your opening scene</Text>
                  </View>
                  <Pressable onPress={() => setShowScene((v) => !v)}><Text className="text-caption text-tertiary">{showScene ? "Hide" : "Show"}</Text></Pressable>
                </View>
                {showScene ? (
                  <>
                    <View className="flex-row flex-wrap gap-2">
                      {SCENES.map((s) => <Pressable key={s.id} onPress={() => setScene(s.id)} className={"rounded-full px-3 py-2 " + (scene === s.id ? "bg-primary" : "bg-muted")}><Text>{s.label}</Text></Pressable>)}
                    </View>
                    <Action secondary label="Surprise me with a scene" onPress={() => setScene(SCENES.filter(s => s.id !== scene)[Math.floor(Math.random() * (SCENES.length - 1))].id)} />
                    <Text className="text-caption text-muted-foreground">Flirtiness</Text>
                    <View className="flex-row gap-2">
                      {["Subtle", "Playful", "Bold", "Very bold"].map((label, i) => <Pressable key={label} onPress={() => setFlirtLevel(i)} className={"flex-1 items-center rounded-xl py-2 " + (flirtLevel === i ? "bg-primary" : "bg-muted")}><Text className="text-xs">{label}</Text></Pressable>)}
                    </View>
                    <Text className="text-body leading-6">{SCENES.find((s) => s.id === scene)?.opener}</Text>
                    <Action label="Use this opening line" icon="Sparkles" secondary onPress={() => { setDraft(SCENES.find(s => s.id === scene)!.opener + (["", " Tell me something unexpected.", " I have a feeling this conversation could get interesting.", " I would love to steal another moment of your evening."][flirtLevel] ?? "")); setShowScene(false); }} />
                    <Hint>Private role-play with your linked partner only. Either of you can pass on a scene or leave the game at any time.</Hint>
                  </>
                ) : null}
              </View></Card>
            }
            ListEmptyComponent={
              <Card glow>
                <Eyebrow>Chat with a stranger</Eyebrow>
                <Text className="text-h4">Who are you tonight?</Text>
                <Hint>
                  {"Pick a nickname below and make the first move. " +
                    partnerTitle +
                    " has no idea who just slid into the chat… officially."}
                </Hint>
              </Card>
            }
            renderItem={({ item: m, index }) => {
              const prev = rows[index - 1];
              const mine = m.author_id === uid;
              const p = m as Pending;
              const sending = m.id.startsWith("pending-");
              return (
                <View className="gap-1.5">
                  <Pressable
                    accessibilityRole={mine && !sending ? "button" : undefined}
                    accessibilityHint={mine && !sending ? "Long-press to delete" : undefined}
                    disabled={!mine || sending}
                    onLongPress={() => setPicked(picked === m.id ? null : m.id)}
                    className={
                      (mine
                        ? "self-end rounded-3xl rounded-br-md bg-primary"
                        : "self-start rounded-3xl rounded-bl-md border border-border bg-card") +
                      " max-w-[85%] px-4 py-2.5" +
                      (sending && !p.failed ? " opacity-60" : "")
                    }
                  >
                    {(prev?.author_id !== m.author_id || prev?.alias !== m.alias) && (
                      <Text
                        className={
                          "text-caption " + (mine ? "text-primary-foreground/80" : "text-tertiary")
                        }
                      >
                        {m.alias}
                      </Text>
                    )}
                    <Text
                      className={
                        "text-body leading-6 " +
                        (mine ? "text-primary-foreground" : "text-foreground")
                      }
                    >
                      {m.body}
                    </Text>
                  </Pressable>
                  {p.failed ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void send(m.body, m.id)}
                      className="self-end"
                    >
                      <Text className="text-caption text-destructive">
                        Not sent · tap to try again
                      </Text>
                    </Pressable>
                  ) : picked === m.id ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void remove(m.id)}
                      className="self-end"
                    >
                      <Text className="text-caption text-destructive">Delete this message</Text>
                    </Pressable>
                  ) : (
                    <Text
                      className={
                        "text-[11px] text-muted-foreground " + (mine ? "self-end" : "self-start")
                      }
                    >
                      {sending ? "Sending…" : formatWhen(m.created_at)}
                    </Text>
                  )}
                </View>
              );
            }}
          />
        )}

        {ready && (
          <View className="gap-2 border-t border-border px-4 pt-2.5 pb-3 w-full max-w-2xl self-center">
            <View className="flex-row items-center gap-2">
              <Text className="text-caption text-muted-foreground">You’re</Text>
              <Input
                accessibilityLabel="Your nickname"
                value={name}
                onChangeText={setNickname}
                placeholder="Stranger"
                maxLength={STRANGER_LIMITS.name}
                className="flex-1 h-9 rounded-full bg-card py-1"
              />
            </View>
            <ErrorBox message={sendError} />
            <View className="flex-row items-end gap-2">
              <Input
                accessibilityLabel="Message"
                value={draft}
                onChangeText={setDraft}
                placeholder="Say something to a stranger…"
                multiline
                maxLength={STRANGER_LIMITS.message}
                className="flex-1 min-h-12 max-h-32 rounded-3xl bg-card py-3"
                onSubmitEditing={() => void send(draft)}
                submitBehavior="submit"
                returnKeyType="send"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                disabled={!draft.trim()}
                onPress={() => void send(draft)}
                className={
                  "h-12 w-12 items-center justify-center rounded-full " +
                  (draft.trim() ? "bg-primary" : "bg-muted")
                }
              >
                <LucideIcon
                  name="SendHorizontal"
                  className={
                    "h-5 w-5 " +
                    (draft.trim() ? "text-primary-foreground" : "text-muted-foreground")
                  }
                />
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>

      <Sheet
        open={warning.show}
        locked
        onClose={() => void acknowledge()}
        eyebrow="Before you start"
        title="Strangers, just for tonight"
      >
        <Hint>
          {"This is a game for you and " +
            partnerTitle +
            ". Each of you picks your own nickname and plays someone new — the other only ever sees that nickname."}
        </Hint>
        <Hint>
          Nothing leaves this chat. Your partner’s Inbox only says a stranger messaged, never what
          was said; notifications and emails stay blank, and Scott never reads it.
        </Hint>
        <Hint>Every message disappears at midnight, so every day starts as strangers again.</Hint>
        <ErrorBox message={ackError} />
        <View className="gap-2">
          <Action
            icon="VenetianMask"
            label={acking ? "One moment…" : "Got it"}
            disabled={acking}
            onPress={() => void acknowledge()}
          />
          <Action secondary label="Not now" onPress={leave} />
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
