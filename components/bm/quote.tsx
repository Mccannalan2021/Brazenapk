import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, usePathname, type Href } from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  Action,
  BackBar,
  ErrorBox,
  Eyebrow,
  Glow,
  Heading,
  Hint,
  Loading,
  Sheet,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { type Relationship, useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { onQuoteRequest } from "~/lib/bm/quote-store";
import { breadcrumbFor, recordRoute } from "~/lib/bm/diagnostics";
import { startBugQueue } from "~/lib/bm/bugs";
import {
  QUESTION_MAX,
  type QuoteThread,
  type QuoteWhere,
  askAbout,
  quoteThreads,
  replyTo,
  safePath,
} from "~/lib/bm/quotes";
import type { Note } from "~/lib/bm/notes";
import { R } from "~/lib/bm/routes";

/** The other partner's title and pronoun, e.g. { name: "Sir", he: "he" }. */
export function partnerOf(relationship: Relationship | null) {
  const husband = relationship?.role === "wife";
  return {
    name: husband ? husbandTitle(relationship) : wifeTitle(relationship),
    pronoun: husband ? "he" : "she",
  };
}

/** Crimson-edged pull quote in Playfair italic. */
export function Blockquote({ text, compact = false }: { text: string; compact?: boolean }) {
  return (
    <View className="flex-row overflow-hidden rounded-2xl rounded-l-md border-l-4 border-primary bg-primary/10 py-3 pl-3 pr-4">
      <Text
        className="text-primary"
        style={styles.mark}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        “
      </Text>
      <Text
        className="flex-1 text-foreground"
        style={compact ? styles.quoteCompact : styles.quote}
        accessibilityLabel={"Quote: " + text}
      >
        {text}
      </Text>
    </View>
  );
}

/** Where the words were: a link back to that screen when it's a known in-app route. */
function Where({ where, onGo }: { where: QuoteWhere; onGo?: () => void }) {
  const path = safePath(where.path);
  const label = where.breadcrumb || (path ? breadcrumbFor(path) : "Somewhere in the app");
  const inner = (
    <>
      <LucideIcon name="MapPin" className="h-3.5 w-3.5 text-tertiary" />
      <Text className="flex-shrink text-caption text-tertiary" numberOfLines={1}>
        {label}
      </Text>
      {!!path && !!onGo && <LucideIcon name="ChevronRight" className="h-3.5 w-3.5 text-tertiary" />}
    </>
  );
  if (!path || !onGo) return <View className="flex-row items-center gap-1.5">{inner}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={"Go to " + label}
      hitSlop={8}
      onPress={onGo}
      className="flex-row items-center gap-1.5 self-start rounded-full py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      {inner}
    </Pressable>
  );
}

const STARTERS = ["What did you mean by this?", "Can we talk about this tonight?", "Tell me more…"];

type AskRequest = { key: string; excerpt: string; where: QuoteWhere };

/** The "Ask about this" sheet. Keyed per request, so every question gets its own stable id. */
function AskSheet({
  open,
  request,
  onClose,
}: {
  open: boolean;
  request: AskRequest | null;
  onClose: () => void;
}) {
  const bm = useBM();
  const a = useAction();
  const { theme } = useTheme();
  const partner = partnerOf(bm.relationship);
  const [question, setQuestion] = useState("");
  const [sent, setSent] = useState<null | { notified: boolean }>(null);
  const id = useRef(randomUUID());
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const ready = !!question.trim() && !a.busy;
  function send() {
    if (!request || !ready) return;
    void a.run(async () => {
      const notified = await askAbout(rid, uid, id.current, request.excerpt, request.where, question);
      setSent({ notified });
      void bm.refresh();
    });
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={sent ? "Sent" : "Ask about this"}
      eyebrow={sent ? "Question asked" : "Ask " + partner.name}
    >
      {!!request && <Blockquote text={request.excerpt} />}
      {!!request && <Where where={request.where} />}
      {sent ? (
        <View className="gap-4">
          <View className="flex-row items-start gap-3 rounded-2xl border border-primary/30 bg-secondary p-4">
            <View className="h-10 w-10 items-center justify-center rounded-full bg-primary">
              <LucideIcon name="Send" className="h-4 w-4 text-primary-foreground" />
            </View>
            <View className="flex-1 gap-1">
              <Text className="text-h5 text-secondary-foreground">Sent</Text>
              <Text
                className="text-body leading-6 text-secondary-foreground"
                accessibilityLiveRegion="polite"
              >
                {sent.notified
                  ? partner.name + " has been told. Their answer will land in Questions."
                  : partner.name +
                    " will see it next time " +
                    partner.pronoun +
                    " opens the app. Their answer will land in Questions."}
              </Text>
            </View>
          </View>
          <Action
            label="See it in Questions"
            icon="MessagesSquare"
            secondary
            onPress={() => {
              onClose();
              router.push(R.questions);
            }}
          />
          <Action label="Done" onPress={onClose} />
        </View>
      ) : (
        <View className="gap-3">
          <Text className="text-h6">Your question</Text>
          <TextInput
            accessibilityLabel="Your question"
            value={question}
            onChangeText={setQuestion}
            multiline
            maxLength={QUESTION_MAX}
            placeholder={"What would you like to ask " + partner.name + "?"}
            placeholderTextColor={theme.colors.mutedForeground}
            textAlignVertical="top"
            className="min-h-28 rounded-2xl border border-input bg-card px-3 py-3 text-body text-foreground web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          />
          <View className="flex-row flex-wrap gap-2">
            {STARTERS.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityLabel={"Use: " + s}
                onPress={() => setQuestion(s)}
                className="rounded-full border border-border px-3 py-1.5 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
              >
                <Text className="text-caption text-muted-foreground">{s}</Text>
              </Pressable>
            ))}
          </View>
          <View className="flex-row justify-between">
            <Hint>Only the two of you can see it.</Hint>
            <Text className="text-caption text-muted-foreground">
              {question.length + "/" + QUESTION_MAX}
            </Text>
          </View>
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Sending…" : "Send to " + partner.name}
            icon="Send"
            disabled={!ready}
            onPress={send}
          />
        </View>
      )}
    </Sheet>
  );
}

/**
 * Mounted once in the root layout: records the route history for bug reports, keeps the
 * bug-report queue running, and answers long-press quote requests with the Ask sheet.
 */
export function QuoteHost() {
  const bm = useBM();
  const pathname = usePathname();
  const uid = bm.session?.user.id ?? null;
  const eligible = !!uid && !!bm.relationship?.partner_joined;
  const where = useRef(pathname);
  const [request, setRequest] = useState<AskRequest | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    where.current = pathname;
    recordRoute(pathname);
  }, [pathname]);
  useEffect(() => startBugQueue(uid), [uid]);
  useEffect(() => {
    if (!eligible) {
      setOpen(false);
      return;
    }
    return onQuoteRequest((q) => {
      const path = where.current;
      setRequest({
        key: randomUUID(),
        excerpt: q.excerpt,
        where: { path, breadcrumb: q.where?.trim() || breadcrumbFor(path) },
      });
      setOpen(true);
    });
  }, [eligible]);
  if (!eligible || !request) return null;
  return (
    <AskSheet key={request.key} open={open} request={request} onClose={() => setOpen(false)} />
  );
}

// ---------------------------------------------------------------------------------------------
// /questions

type LocalReply = { id: string; quoteId: string; body: string; at: string };

function Bubble({
  mine,
  name,
  at,
  body,
  first,
}: {
  mine: boolean;
  name: string;
  at: string;
  body: string;
  first: boolean;
}) {
  return (
    <View className={"max-w-[88%] gap-1 " + (mine ? "self-end items-end" : "self-start items-start")}>
      <Text className="px-1 text-caption text-muted-foreground">
        {(first ? name + " asked" : name) + " · " + formatWhen(at)}
      </Text>
      <View
        className={
          "rounded-2xl px-4 py-2.5 " +
          (mine ? "rounded-br-md bg-primary" : "rounded-bl-md border border-primary/20 bg-secondary")
        }
      >
        <Text
          className={
            "text-body leading-6 " + (mine ? "text-primary-foreground" : "text-secondary-foreground")
          }
        >
          {body}
        </Text>
      </View>
    </View>
  );
}

function StatusPill({ thread, partner }: { thread: QuoteThread; partner: string }) {
  const tone = thread.waitingForMe
    ? { box: "bg-primary", text: "text-primary-foreground", label: "Your turn", icon: "Feather" as const }
    : thread.waitingForPartner
      ? {
          box: "border border-border",
          text: "text-muted-foreground",
          label: "Waiting for " + partner,
          icon: "Hourglass" as const,
        }
      : {
          box: "bg-success/15",
          text: "text-success",
          label: "Answered",
          icon: "CheckCheck" as const,
        };
  return (
    <View className={"flex-row items-center gap-1 rounded-full px-2.5 py-1 " + tone.box}>
      <LucideIcon name={tone.icon} className={"h-3 w-3 " + tone.text} />
      <Text className={"text-caption " + tone.text}>{tone.label}</Text>
    </View>
  );
}

function ThreadCard({
  thread,
  me,
  partner,
  draft,
  onDraft,
  onReply,
}: {
  thread: QuoteThread;
  me: string | undefined;
  partner: string;
  draft: string;
  onDraft: (text: string) => void;
  onReply: () => Promise<void>;
}) {
  const a = useAction();
  const { theme } = useTheme();
  const asker = thread.askerId === me ? "You" : partner;
  const path = safePath(thread.data.where.path);
  const canSend = !!draft.trim() && !a.busy;
  return (
    <View
      className={
        "gap-4 rounded-3xl border bg-card p-5 " +
        (thread.waitingForMe ? "border-primary/60" : "border-border")
      }
    >
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1 flex-row items-center gap-2">
          <View className="h-8 w-8 items-center justify-center rounded-full border border-primary/30 bg-secondary">
            <LucideIcon name="Quote" className="h-3.5 w-3.5 text-secondary-foreground" />
          </View>
          <Text className="flex-shrink text-caption text-muted-foreground" numberOfLines={1}>
            {asker + " · " + formatWhen(thread.at)}
          </Text>
        </View>
        <StatusPill thread={thread} partner={partner} />
      </View>
      <Blockquote text={thread.data.excerpt} compact />
      <Where
        where={thread.data.where}
        onGo={path ? () => router.push(path as Href) : undefined}
      />
      <View className="gap-3">
        {thread.messages.map((m, i) => (
          <Bubble
            key={m.id}
            mine={m.authorId === me}
            name={m.authorId === me ? "You" : partner}
            at={m.at}
            body={m.body}
            first={i === 0}
          />
        ))}
      </View>
      <View className="flex-row items-end gap-2">
        <TextInput
          accessibilityLabel={"Reply to " + (thread.askerId === me ? partner : "this question")}
          value={draft}
          onChangeText={onDraft}
          multiline
          maxLength={QUESTION_MAX}
          placeholder={thread.waitingForMe ? "Answer " + partner + "…" : "Add a reply…"}
          placeholderTextColor={theme.colors.mutedForeground}
          textAlignVertical="center"
          style={styles.composer}
          className="flex-1 rounded-3xl border border-input bg-background px-4 py-2.5 text-body text-foreground web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send reply"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={() => void a.run(onReply)}
          className={
            "h-11 w-11 items-center justify-center rounded-full bg-primary active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
            (canSend ? "" : " opacity-40")
          }
        >
          <LucideIcon name={a.busy ? "Loader" : "SendHorizontal"} className="h-5 w-5 text-primary-foreground" />
        </Pressable>
      </View>
      <ErrorBox message={a.error} />
    </View>
  );
}

export function QuestionsScreen() {
  const bm = useBM();
  const rec = useData("records");
  const me = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id ?? "";
  const partner = partnerOf(bm.relationship);
  const pull = useAction();
  const [local, setLocal] = useState<LocalReply[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [ids, setIds] = useState<Record<string, string>>({});
  const threads = useMemo(() => {
    const known = new Set(rec.notes.map((n) => n.id));
    const extra: Note[] = local
      .filter((r) => !known.has(r.id))
      .map((r) => ({
        id: r.id,
        relationship_id: rid,
        author_id: me ?? null,
        title: "Reply",
        body: JSON.stringify({ type: "quote-reply", version: 1, quote_id: r.quoteId, body: r.body }),
        created_at: r.at,
        updated_at: r.at,
      }));
    return quoteThreads(extra.length ? [...rec.notes, ...extra] : rec.notes, me);
  }, [rec.notes, local, me, rid]);
  const waiting = threads.filter((t) => t.waitingForMe).length;
  const reply = useCallback(
    async (thread: QuoteThread) => {
      const body = (drafts[thread.id] ?? "").trim();
      if (!body || !me) return;
      // One id per draft: a retry after a lost response can't post twice.
      const id = ids[thread.id] ?? randomUUID();
      setIds((x) => ({ ...x, [thread.id]: id }));
      await replyTo(rid, me, id, thread.id, body);
      setLocal((x) => [...x, { id, quoteId: thread.id, body, at: new Date().toISOString() }]);
      setDrafts((x) => ({ ...x, [thread.id]: "" }));
      setIds((x) => {
        const next = { ...x };
        delete next[thread.id];
        return next;
      });
      void bm.refresh();
    },
    [drafts, ids, me, rid, bm],
  );
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <FlatList
          data={rec.ready ? threads : []}
          keyExtractor={(t) => t.id}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onRefresh={() => void pull.run(() => bm.refresh())}
          refreshing={pull.busy}
          contentContainerClassName="pt-3 px-5 pb-12 gap-4 w-full max-w-2xl self-center"
          ListHeaderComponent={
            <View className="mb-1 gap-4">
              <Heading
                eyebrow="Ask about this"
                title="Questions"
                subtitle={
                  "Press and hold any words in the app to ask " +
                  partner.name +
                  " about them. Every question and answer lives here, for both of you."
                }
              />
              {waiting > 0 && (
                <View className="flex-row items-center gap-3 rounded-2xl border border-primary/40 bg-secondary px-4 py-3">
                  <LucideIcon name="Feather" className="h-4 w-4 text-secondary-foreground" />
                  <Text className="flex-1 text-h6 text-secondary-foreground">
                    {plural(waiting, "question") + " waiting for your answer"}
                  </Text>
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            !rec.ready ? (
              <Loading error={rec.error} onRetry={rec.retry} />
            ) : (
            <View className="items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-10">
              <View className="h-14 w-14 items-center justify-center rounded-full border border-primary/30 bg-secondary">
                <LucideIcon name="Quote" className="h-6 w-6 text-secondary-foreground" />
              </View>
              <Eyebrow>Nothing asked yet</Eyebrow>
              <Text className="text-center text-h4">Curious about something?</Text>
              <Hint>
                {"Press and hold on a rule, a note or a wish, and ask " +
                  partner.name +
                  " exactly what " +
                  partner.pronoun +
                  " meant."}
              </Hint>
            </View>
            )
          }
          renderItem={({ item }) => (
            <ThreadCard
              thread={item}
              me={me}
              partner={partner.name}
              draft={drafts[item.id] ?? ""}
              onDraft={(text) => setDrafts((x) => ({ ...x, [item.id]: text }))}
              onReply={() => reply(item)}
            />
          )}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  mark: { fontFamily: "PlayfairDisplay_700Bold", fontSize: 38, lineHeight: 40, marginRight: 4 },
  quote: { fontFamily: "PlayfairDisplay_700Bold_Italic", fontSize: 17, lineHeight: 26, paddingTop: 4 },
  quoteCompact: {
    fontFamily: "PlayfairDisplay_700Bold_Italic",
    fontSize: 15,
    lineHeight: 23,
    paddingTop: 4,
  },
  composer: { minHeight: 44, maxHeight: 140 },
});
