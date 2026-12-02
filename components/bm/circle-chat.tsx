import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Input } from "~/components/ui/input";
import { Action, Card, ErrorBox, Eyebrow, Glow, Hint, Skeleton, Text, formatWhen } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { errorMessage } from "~/lib/bm/client";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R, to } from "~/lib/bm/routes";
import { LIMITS, circleOf, unlocksFrom, usePositions, type Role } from "~/lib/bm/positions";
import { sendChat, useCircleChat, type ChatMessage } from "~/lib/bm/circle-chat";

/** A message on its way: shown at once, dimmed, until the server has it. */
type Pending = ChatMessage & { failed?: boolean };

/**
 * Pillow talk: a live chat inside the Circle for talking positions over. Every message is about
 * one unlocked position (picked above the box); a change of topic shows as a tappable chip that
 * opens that position in the Circle.
 */
export function CircleChatScreen() {
  const bm = useBM();
  const params = useLocalSearchParams<{ position?: string }>();
  const chat = useCircleChat();
  const { lib, error: libError, reload: reloadLib } = usePositions();
  const rec = useData("records");
  const [about, setAbout] = useState<string | null>(params.position ?? null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [sendError, setSendError] = useState("");
  const list = useRef<FlatList<ChatMessage | Pending>>(null);

  const uid = bm.session?.user.id ?? null;
  const myRole: Role = lib?.my_role ?? (bm.relationship?.role === "husband" ? "husband" : "wife");
  const titleOf = (r: Role) =>
    r === "husband" ? husbandTitle(bm.relationship) : wifeTitle(bm.relationship);
  const partnerTitle = titleOf(myRole === "husband" ? "wife" : "husband");

  const unlocks = useMemo(() => unlocksFrom(rec.notes), [rec.notes]);
  // Topics: what's unlocked, newest draw first, then the couple's own.
  const topics = useMemo(() => {
    if (!lib || !rec.ready) return [];
    const when = (id: string) => unlocks.get(id)?.at ?? "";
    return circleOf(lib, unlocks)
      .unlocked.slice()
      .sort((a, b) => Number(a.custom) - Number(b.custom) || when(b.id).localeCompare(when(a.id)));
  }, [lib, rec.ready, unlocks]);
  const byId = useMemo(() => new Map((lib?.positions ?? []).map((p) => [p.id, p])), [lib]);
  const emojiOf = (id: string) =>
    lib?.categories.find((c) => c.key === byId.get(id)?.category)?.emoji ?? "✨";

  // Default topic: the one asked for, else the last one talked about, else the newest draw.
  const lastTopic = chat.messages[chat.messages.length - 1]?.position_id ?? null;
  const topic =
    (about && topics.some((p) => p.id === about) ? about : null) ??
    (lastTopic && topics.some((p) => p.id === lastTopic) ? lastTopic : null) ??
    topics[0]?.id ??
    null;

  // Pending messages leave once the server's copy has arrived.
  useEffect(() => {
    setPending((cur) =>
      cur.filter(
        (p) =>
          p.failed ||
          !chat.messages.some(
            (m) => m.author_id === uid && m.position_id === p.position_id && m.body === p.body,
          ),
      ),
    );
  }, [chat.messages, uid]);

  const rows = useMemo(() => [...chat.messages, ...pending], [chat.messages, pending]);

  async function send(text: string, positionId: string, retryId?: string) {
    const body = text.trim();
    if (!body) return;
    const id = retryId ?? "pending-" + Date.now() + Math.random().toString(36).slice(2);
    const msg: Pending = {
      id,
      position_id: positionId,
      author_id: uid,
      author_role: myRole,
      body,
      created_at: new Date().toISOString(),
    };
    setPending((cur) => [...cur.filter((p) => p.id !== id), msg]);
    setDraft("");
    setSendError("");
    try {
      await sendChat(positionId, body);
      await chat.reload();
    } catch (e) {
      setPending((cur) => cur.map((p) => (p.id === id ? { ...p, failed: true } : p)));
      setSendError(errorMessage(e));
    }
  }

  const leave = () => (router.canGoBack() ? router.back() : router.replace(R.positions));
  const ready = chat.ready && !!lib && rec.ready;
  const loadError = chat.error || (!lib ? libError : "");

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
            <LucideIcon name="MessagesSquare" className="h-4 w-4 text-secondary-foreground" />
          </View>
          <View className="flex-1">
            <Text className="text-h5">Pillow talk</Text>
            <Text className="text-caption text-muted-foreground">
              {"The Circle · just you and " + partnerTitle}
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
                    void reloadLib();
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
            ListEmptyComponent={
              <Card glow>
                <Eyebrow>Pillow talk</Eyebrow>
                <Text className="text-h4">Talk dirty about the details</Text>
                <Hint>
                  {topics.length
                    ? "Pick a position below and tell " +
                      partnerTitle +
                      " what it does to you — what you’d try, what you’d tweak, how it went."
                    : "Spin the wheel first, then talk over whatever it lands on."}
                </Hint>
                {!topics.length && (
                  <Action label="Back to the wheel" icon="Dices" secondary onPress={leave} />
                )}
              </Card>
            }
            renderItem={({ item: m, index }) => {
              const prev = rows[index - 1];
              const mine = m.author_id === uid;
              const p = m as Pending;
              const sending = m.id.startsWith("pending-");
              const name = byId.get(m.position_id)?.name ?? "A position";
              return (
                <View className="gap-1.5">
                  {prev?.position_id !== m.position_id && (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={"Open " + name + " in the Circle"}
                      onPress={() => router.push(to(R.positions, { open: m.position_id }))}
                      className="mt-3 self-center flex-row items-center gap-1.5 rounded-full border border-primary/30 bg-secondary px-3 py-1 active:opacity-70"
                    >
                      <Text className="text-caption text-secondary-foreground">
                        {emojiOf(m.position_id) + " " + name}
                      </Text>
                      <LucideIcon
                        name="ChevronRight"
                        className="h-3 w-3 text-secondary-foreground"
                      />
                    </Pressable>
                  )}
                  <View
                    className={
                      (mine
                        ? "self-end rounded-3xl rounded-br-md bg-primary"
                        : "self-start rounded-3xl rounded-bl-md border border-border bg-card") +
                      " max-w-[85%] px-4 py-2.5" +
                      (sending && !p.failed ? " opacity-60" : "")
                    }
                    style={
                      !mine && lib
                        ? { borderLeftWidth: 3, borderLeftColor: lib.inks[m.author_role] }
                        : undefined
                    }
                  >
                    {!mine &&
                      (prev?.author_id !== m.author_id || prev?.position_id !== m.position_id) && (
                        <Text
                          className="text-caption"
                          style={lib ? { color: lib.inks[m.author_role] } : undefined}
                        >
                          {titleOf(m.author_role)}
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
                  </View>
                  {p.failed ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void send(m.body, m.position_id, m.id)}
                      className="self-end"
                    >
                      <Text className="text-caption text-destructive">
                        Not sent · tap to try again
                      </Text>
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

        {ready && topics.length > 0 && (
          <View className="gap-2 border-t border-border px-4 pt-2.5 pb-3 w-full max-w-2xl self-center">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.chips}
              contentContainerClassName="gap-2 items-center"
            >
              <Text className="text-caption text-muted-foreground">About</Text>
              {topics.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: t.id === topic }}
                  onPress={() => setAbout(t.id)}
                  className={
                    "rounded-full border px-3 py-1.5 active:opacity-70 " +
                    (t.id === topic ? "border-primary bg-primary" : "border-border bg-card")
                  }
                >
                  <Text
                    className={
                      "text-caption " +
                      (t.id === topic ? "text-primary-foreground" : "text-foreground")
                    }
                  >
                    {emojiOf(t.id) + " " + t.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <ErrorBox message={sendError} />
            <View className="flex-row items-end gap-2">
              <Input
                accessibilityLabel={"Message " + partnerTitle}
                value={draft}
                onChangeText={setDraft}
                placeholder={"Tell " + partnerTitle + " what you think…"}
                multiline
                maxLength={LIMITS.note}
                className="flex-1 min-h-12 max-h-32 rounded-3xl bg-card py-3"
                onSubmitEditing={() => topic && void send(draft, topic)}
                submitBehavior="submit"
                returnKeyType="send"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                disabled={!draft.trim() || !topic}
                onPress={() => topic && void send(draft, topic)}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ chips: { flexGrow: 0 } });
