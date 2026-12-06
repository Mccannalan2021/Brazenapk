import React, { useEffect, useMemo } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ErrorBox, Heading, Hint, Text, formatWhen, useAction, plural } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { assertResult, supabase } from "~/lib/bm/client";
import type { Tables } from "~/lib/bm-database";
import { markInboxSeen, useInbox } from "~/lib/bm/inbox";
import { ReviewPanel, reviewOf } from "./review";
import { FeedList, RowButton } from "./feed-parts";
import { R, inboxRoute, to } from "~/lib/bm/routes";
import { initiationRoute } from "~/lib/bm/initiate";
import { InitiateAnswerPanel } from "./initiate";

type Notice = Tables<"bm_notifications">;
/** The inbox: conversations, then one feed of notifications, unread first, with Send on top. */
export function InboxScreen() {
  const bm = useBM();
  const d = useData("tasks", "rewards", "initiations");
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const inbox = useInbox(uid, rid, bm.profile?.in_app_notifications !== false);
  const invalidate = useInvalidate();
  const seen = () => invalidate("notifications", "unread");
  const a = useAction();
  const pull = useAction();
  const params = useLocalSearchParams<{ compose?: string; thread?: string; kind?: string }>();
  // Send and conversations moved to Notify partner: old Inbox links forward there.
  useEffect(() => {
    const compose = params.compose === "permission" ? "permission" : params.compose ? "1" : undefined;
    if (compose || params.thread)
      router.replace(
        to(R.alerts, {
          ...(compose ? { compose } : {}),
          ...(params.thread ? { thread: params.thread, kind: params.kind ?? "permission" } : {}),
        }),
      );
  }, [params.compose, params.thread, params.kind]);
  const unread = inbox.unread;
  const husband = bm.relationship?.role === "husband";
  const title = "Your inbox";
  const data = useMemo(() => {
    const notices = new Map(unread.map((notice) => [notice.id, notice]));
    for (const page of inbox.history)
      for (const notice of page)
        if (!notices.has(notice.id)) notices.set(notice.id, notice);
    return [...notices.values()];
  }, [unread, inbox.history]);
  const occurrences = useMemo(() => new Map(d.occurrences.map((row) => [row.id, row])), [d.occurrences]);
  const habits = useMemo(() => new Map(d.habits.map((row) => [row.id, row])), [d.habits]);
  const rewards = useMemo(() => new Map(d.rewards.map((row) => [row.id, row])), [d.rewards]);
  const subtitle = husband
    ? "What she’s done and what’s waiting on your verdict. Tap one to deal with it."
    : "New orders and reminders. Read them, then obey them.";
  const me = bm.session?.user.id;
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  /** Items about his tasks and rewards (switched couples) open His rewards; the rest as before. */
  function routeFor(n: Notice, pending: boolean) {
    if (n.item_type === "habit") {
      const occ = occurrences.get(n.item_id);
      const habit = habits.get(occ?.habit_id ?? n.item_id);
      if (husbandId && habit?.assigned_to === husbandId)
        return occ && pending ? to(R.favours, { item: occ.id }) : R.favours;
    }
    if (n.item_type === "reward") {
      const reward = rewards.get(n.item_id);
      if (husbandId && reward?.assigned_to === husbandId) return to(R.favours, { tab: "favours" });
    }
    // "Going to do it now" and its answer open the item itself.
    if (n.item_type === "initiate") {
      const it = d.initiations.find((x) => x.id === n.item_id);
      if (it) return initiationRoute(it);
    }
    // Pillow talk messages (shared position notes) open the chat on that position; matches stay on the Circle.
    if (n.kind === "journal_position_note" && n.item_id) return to(R.circleChat, { position: n.item_id });
    return inboxRoute(n.item_type, pending, n.item_id);
  }
  return (
    <FeedList<Notice>
      status={{
        ready: d.ready && inbox.ready,
        error: d.error || inbox.error,
        retry: async () => { await Promise.all([d.retry(), inbox.retry()]); },
      }}
      loadingHeader={<Heading title={title} subtitle={subtitle} />}
      data={data}
      keyExtractor={(x) => x.id}
      onRefresh={() => void pull.run(() => bm.refresh())}
      refreshing={pull.busy}
      contentContainerClassName="pt-3 px-5 pb-12 w-full max-w-2xl self-center gap-3"
      header={
        <>
          <Heading title={title} subtitle={subtitle} />
          {!!a.message && <Hint>{a.message}</Hint>}
          {unread.length > 1 && (
            <View className="flex-row justify-end">
              <RowButton
                icon="CheckCheck"
                label={"Mark all " + unread.length + " as seen"}
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    try {
                      await markInboxSeen(rid, unread.map((notice) => notice.id));
                    } finally {
                      await seen();
                    }
                  })
                }
              />
            </View>
          )}
          <ErrorBox message={d.error || inbox.error || bm.error || a.error} />
        </>
      }
      empty="All caught up. Suspiciously well-behaved."
      footer={inbox.hasOlder ? (
        <RowButton
          icon="ChevronDown"
          label={inbox.loadingOlder ? "Loading older notifications…" : "Load older notifications"}
          disabled={inbox.loadingOlder}
          onPress={() => void inbox.loadOlder()}
        />
      ) : null}
      renderItem={({ item }) => {
        // Review requests point at an occurrence: answer it right here, or show it's done.
        const occurrence =
          item.item_type === "habit" && item.kind === "review_requested"
            ? occurrences.get(item.item_id)
            : undefined;
        const verdict = occurrence ? reviewOf(occurrence) : null;
        // Only whoever set the task judges it.
        const canReview = verdict === "pending" && occurrence?.assigned_to !== me;
        const taskTitle = (occurrence ? habits.get(occurrence.habit_id)?.title : undefined) ?? item.title;
        // An answered "going to do it now" no longer asks for an answer.
        const answered =
          item.kind === "initiate" && !!d.initiations.find((x) => x.id === item.item_id)?.answer;
        return (
          <View
            className={
              "gap-2 rounded-2xl border p-4 " +
              (item.read_at ? "border-border bg-card" : "border-primary/40 bg-secondary")
            }
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={(item.read_at ? "" : "Unread: ") + item.title + ". Show me"}
              onPress={() => {
                // Opening an item counts as seeing it.
                if (!item.read_at)
                  void supabase
                    .rpc("bm_mark_notification_read", { notification_id: item.id })
                    .then(() => seen());
                router.push(routeFor(item, verdict === "pending"));
              }}
              className="flex-row items-start gap-3 rounded-xl active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
            >
              <View
                className={
                  "mt-1.5 h-2.5 w-2.5 rounded-full " + (item.read_at ? "bg-muted" : "bg-primary")
                }
              />
              <View className="flex-1 gap-1">
                <Text className="text-h5">{item.title}</Text>
                {/* Once the review is settled, the request text is stale: the status line says it all. */}
                {!(occurrence && verdict !== "pending") && !answered && (
                  <Text className="text-body leading-6 text-muted-foreground">
                    {item.body || inboxLine(item.item_type)}
                  </Text>
                )}
              </View>
              <LucideIcon name="ChevronRight" className="mt-1 h-4 w-4 text-muted-foreground" />
            </Pressable>
            {item.item_type === "initiate" && (
              <InitiateAnswerPanel notice={item} initiations={d.initiations} />
            )}
            {canReview && occurrence && (
              <ReviewPanel occurrence={occurrence} title={taskTitle} />
            )}
            {!!occurrence && verdict !== "pending" && (
              <View className="flex-row items-center gap-1.5 pl-5">
                <LucideIcon
                  name={verdict === "approved" ? "CircleCheck" : "Undo2"}
                  className={
                    "h-4 w-4 " + (verdict === "approved" ? "text-success" : "text-muted-foreground")
                  }
                />
                <Text
                  className={
                    "text-caption " +
                    (verdict === "approved" ? "text-success" : "text-muted-foreground")
                  }
                >
                  {verdict === "approved"
                    ? "Already approved · +" + plural(occurrence.points, "point")
                    : "Sent back for another try"}
                </Text>
              </View>
            )}
            <View className="flex-row flex-wrap items-center justify-between gap-2 pl-5">
              <Text className="text-caption text-muted-foreground">
                {formatWhen(item.created_at)}
              </Text>
              {!item.read_at && (
                <RowButton
                  icon="Check"
                  label="Seen it"
                  accessibilityLabel={"Mark " + item.title + " as seen"}
                  disabled={a.busy}
                  onPress={() =>
                    void a.run(async () => {
                      assertResult(
                        await supabase.rpc("bm_mark_notification_read", {
                          notification_id: item.id,
                        }),
                      );
                      await seen();
                    })
                  }
                />
              )}
            </View>
          </View>
        );
      }}
    />
  );
}

/* ───────────────────────────── Inbox helpers ───────────────────────────── */

/** Fallback line for inbox items the backend sends without a body. */
function inboxLine(type: string | null) {
  if (type === "reward") return "A new reward to earn.";
  if (type === "punishment") return "Penance has been set.";
  if (type === "habit") return "A new Good Girl task for you.";
  if (type === "quote") return "A question about something you wrote.";
  if (type === "points") return "Your points changed — see the history.";
  if (type === "house_rule") return "The house rules have changed.";
  if (type === "us") return "Something new about the two of you.";
  if (type === "bug") return "News about a bug report.";
  if (type === "reminder") return "About your daily reminders.";
  if (type === "favour") return "About his tasks and rewards.";
  if (type === "position") return "News from your circle of positions.";
  if (type === "baby_name") return "News from your baby names.";
  if (type === "initiate") return "Ready when you are.";
  return "Something new for you.";
}
