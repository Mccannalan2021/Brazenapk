import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Action, ErrorBox, Text, formatWhen, useAction } from "./ui";
import { FeedList } from "./feed-parts";
import { ThreadRow, ThreadSheet } from "./threads";
import { partnerOf } from "./quote";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import {
  type Thread,
  type ThreadFilter,
  type ThreadKind,
  readThreads,
  useThreads,
} from "~/lib/bm/threads";
import { type QuoteThread, quoteThreads } from "~/lib/bm/quotes";
import { R } from "~/lib/bm/routes";

const CONTENT = "pt-6 px-5 pb-12 w-full max-w-2xl self-center gap-2";

/**
 * The Diary's Notify log: every private update and permission ask either of you sent, with its
 * answer and replies, newest activity first. Tapping one opens the whole thread. With
 * `filter="permission"` it is the Permissions log: only the asks, each opening its full timeline
 * (answer, note, spot, report, photos, replies), answerable there while it waits.
 */
export function NotifyLog({
  top,
  header,
  filter = "all",
  empty = "No whispers yet. Send a Notify and it’s kept here, answers and all.",
}: {
  top: React.ReactNode;
  header: React.ReactNode;
  filter?: ThreadFilter;
  empty?: string;
}) {
  const q = useThreads(filter);
  const [older, setOlder] = useState<Thread[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [open, setOpen] = useState<{ kind: ThreadKind; id: string } | null>(null);
  const page = useAction();
  const pull = useAction();
  const threads = useMemo(() => {
    const first = q.data ?? [];
    const seen = new Set(first.map((t) => t.kind + t.id));
    return [...first, ...older.filter((t) => !seen.has(t.kind + t.id))];
  }, [q.data, older]);
  const canTurnPage = hasMore && (q.data?.length ?? 0) >= 50;
  return (
    <FeedList<Thread>
      status={{
        ready: !!q.data,
        error: q.error ? (q.error as Error).message : "",
        retry: async () => {
          await q.refetch();
        },
      }}
      loadingHeader={top}
      data={threads}
      keyExtractor={(t) => t.kind + t.id}
      onRefresh={() => {
        setOlder([]);
        setHasMore(true);
        void pull.run(async () => {
          await q.refetch();
        });
      }}
      refreshing={pull.busy}
      contentContainerClassName={CONTENT}
      header={
        <>
          {header}
          <ErrorBox message={page.error} />
        </>
      }
      empty={empty}
      footer={
        canTurnPage ? (
          <Action
            label="Turn the page"
            secondary
            disabled={page.busy}
            onPress={() =>
              void page.run(async () => {
                const last = threads[threads.length - 1];
                if (!last) return;
                const rows = await readThreads(filter, last.last_at);
                setOlder((x) => [...x, ...rows]);
                setHasMore(rows.length === 50);
              })
            }
          />
        ) : null
      }
      renderItem={({ item }) => <ThreadRow thread={item} onOpen={setOpen} full />}
    >
      <ThreadSheet thread={open} onClose={() => setOpen(null)} />
    </FeedList>
  );
}

/**
 * The Diary's Questions log: every press-and-hold question either of you asked, with the latest
 * answer, newest first. Tapping one opens Questions to read the whole thread and reply.
 */
export function QuestionsLog({ top, header }: { top: React.ReactNode; header: React.ReactNode }) {
  const bm = useBM();
  const rec = useData("records");
  const me = bm.session?.user.id;
  const partner = partnerOf(bm.relationship).name;
  const pull = useAction();
  const threads = useMemo(
    () => quoteThreads(rec.notes, me).sort((a, b) => b.at.localeCompare(a.at)),
    [rec.notes, me],
  );
  return (
    <FeedList<QuoteThread>
      status={rec}
      loadingHeader={top}
      data={threads}
      keyExtractor={(t) => t.id}
      onRefresh={() => void pull.run(() => bm.refresh())}
      refreshing={pull.busy}
      contentContainerClassName={CONTENT}
      header={header}
      empty="Nothing asked yet. Press and hold any words in the app to ask about them."
      renderItem={({ item }) => <QuestionRow thread={item} me={me} partner={partner} />}
    />
  );
}

function QuestionRow({
  thread: t,
  me,
  partner,
}: {
  thread: QuoteThread;
  me: string | undefined;
  partner: string;
}) {
  const asker = t.askerId === me ? "You" : partner;
  const answers = t.messages.slice(1);
  const last = answers[answers.length - 1];
  const state = t.waitingForMe
    ? "Your turn"
    : t.waitingForPartner
      ? "Waiting for " + partner
      : "Answered";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={asker + " asked: " + t.data.question + ". Open"}
      onPress={() => router.push(R.questions)}
      className={
        "flex-row items-start gap-3 rounded-2xl border px-4 py-3 active:bg-muted web:hover:bg-muted " +
        (t.waitingForMe ? "border-primary/50 bg-secondary" : "border-border bg-card")
      }
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
        <LucideIcon name="Quote" className="h-4 w-4 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h6" numberOfLines={2}>
          {t.data.question}
        </Text>
        {!!t.data.excerpt && (
          <Text className="text-caption italic text-muted-foreground" numberOfLines={1}>
            {"About “" + t.data.excerpt + "”"}
          </Text>
        )}
        {!!last && (
          <Text className="text-body text-foreground" numberOfLines={2}>
            {(last.authorId === me ? "You" : partner) + ": " + last.body}
          </Text>
        )}
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {asker +
            " asked · " +
            state +
            (answers.length > 1 ? " · " + answers.length + " replies" : "") +
            " · " +
            formatWhen(t.at)}
        </Text>
      </View>
    </Pressable>
  );
}
