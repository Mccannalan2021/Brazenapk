import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import {onlineManager} from "@tanstack/react-query";
import {enqueueNotificationReads} from "~/lib/bm/offline-database";
import { router, useLocalSearchParams } from "expo-router";
import { Action, Card, Choice, Field, ErrorBox, Heading, Hint, Text, formatWhen, useAction, plural } from "./ui";
import {WidgetDeck} from "./lair-widgets";
import {archiveMatches} from "~/lib/bm/archive-search";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { assertResult, supabase } from "~/lib/bm/client";
import type { Tables } from "~/lib/bm-database";
import { isThreadNotice } from "~/lib/bm/threads";
import { ReviewPanel, reviewOf } from "./review";
import { FeedList, RowButton } from "./feed-parts";
import { R, inboxRoute, to } from "~/lib/bm/routes";
import { initiationRoute } from "~/lib/bm/initiate";
import { InitiateAnswerPanel } from "./initiate";

type Notice = Tables<"bm_notifications">;
/** One row of the feed: an inbox notification (updates and permission live in Notify partner's threads). */
type FeedItem = { kind: "notice"; key: string; at: string; unread: boolean; notice: Notice };

async function markSeen(list: Notice[]) {
  const ids = [...new Set(list.map(n => n.id))];
  for (let i = 0; i < ids.length; i += 100) {
    const result = await supabase.rpc("bm_mark_notifications_read", { notification_ids: ids.slice(i, i + 100) });
    // Older backends lack the batch RPC. Never fan out on access or transport errors.
    if (result.error?.code === "PGRST202") return markSeenIndividually(ids.slice(i));
    assertResult(result);
  }
}

async function markSeenIndividually(list: string[]) {
  // Bound concurrency so large unread collections do not block on a serial network waterfall.
  let failed = false;
  for (let i = 0; i < list.length; i += 8) {
    const results = await Promise.allSettled(list.slice(i, i + 8).map(async (id) =>
      assertResult(await supabase.rpc("bm_mark_notification_read", { notification_id: id })),
    ));
    if (results.some((result) => result.status === "rejected")) failed = true;
  }
  if (failed) throw new Error("Some notifications could not be marked as seen. Try again.");
}

/** The inbox: conversations, then one feed of notifications, unread first, with Send on top. */
export function InboxScreen() {
  const bm = useBM();
  return <ScopedInbox key={JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id])}/>;
}
function ScopedInbox(){
  const bm = useBM();
  const [filter,setFilter]=useState("All");
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{ const timer=setInterval(()=>setClock(Date.now()),60_000); return ()=>clearInterval(timer); },[]);
  const [search,setSearch]=useState("");
  const d = useData("notifications", "tasks", "penance", "rewards", "initiations");
  const invalidate = useInvalidate();
  const seen = () => invalidate("notifications", "unread");
  const scope = JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id]);
  const [optimistic,setOptimistic] = useState<{scope:string; ids:ReadonlySet<string>}>({scope,ids:new Set()});
  const inFlight = useRef(new Set<string>());
  const pending = useMemo(()=>optimistic.scope===scope ? optimistic.ids : new Set<string>(),[optimistic,scope]);
  async function queueSeen(ids:string[]){
    const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
    if(Platform.OS==="web"||!uid||!rid)throw Error("Reconnect before marking notifications as seen.");
    await enqueueNotificationReads(uid,rid,ids);
    a.setMessage("Queued to mark seen after reconnecting.");
  }
  async function markOne(n:Notice) {
    if(!onlineManager.isOnline()){await queueSeen([n.id]);return;}
    const key=JSON.stringify([scope,n.id]);
    if(inFlight.current.has(key))return;
    inFlight.current.add(key);
    setOptimistic(prev=>({scope,ids:new Set([...(prev.scope===scope?prev.ids:[]),n.id])}));
    try {
      assertResult(await supabase.rpc("bm_mark_notification_read",{notification_id:n.id}));
      await seen();
    } finally {
      inFlight.current.delete(key);
      setOptimistic(prev=>{
        if(prev.scope!==scope)return prev;
        const ids=new Set(prev.ids); ids.delete(n.id);
        return {scope,ids};
      });
    }
  }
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
  const showNotices = bm.profile?.in_app_notifications !== false;
  // Keep optimistic UI local to the current scope; failure removes the overlay.
  const feed = useMemo(()=>showNotices ? d.notifications.filter(n=>!isThreadNotice(n)).map(n=>pending.has(n.id)&&!n.read_at?{...n,read_at:n.created_at}:n) : [],[showNotices,d.notifications,pending]);
  const unread = useMemo(()=>feed.filter(n=>!n.read_at),[feed]);
  const archived = useMemo(()=>new Set(feed.filter(n=>!!n.read_at && !pending.has(n.id) && Date.parse(n.read_at) <= clock - 3*24*60*60*1000).map(n=>n.id)),[feed,pending,clock]);
  const husband = bm.relationship?.role === "husband";
  const title = "Your inbox";
  const data: FeedItem[] = useMemo(()=>feed
    .map((n) => ({
      kind: "notice" as const,
      key: "notice:" + n.id,
      at: n.created_at,
      unread: !n.read_at,
      notice: n,
    }))
    // What still needs you comes first: unread items, then the newest.
    .sort((x, y) => Number(y.unread) - Number(x.unread) || y.at.localeCompare(x.at)),[feed]);
  const visible=useMemo(()=>data.filter(row=>(filter==="Archive"?archived.has(row.notice.id):!archived.has(row.notice.id)&&(filter==="All"||(filter==="Unread"?row.unread:!row.unread)))&&archiveMatches(search,row.notice.title,row.notice.body)),[data,filter,search,archived]);
  const subtitle = husband
    ? "What she’s done and what’s waiting on your verdict. Tap one to deal with it."
    : "New orders and reminders. Read them, then obey them.";
  const me = bm.session?.user.id;
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  /** Items about his tasks and rewards (switched couples) open His rewards; the rest as before. */
  function routeFor(n: Notice, pending: boolean) {
    if (n.item_type === "habit") {
      const occ = d.occurrences.find((o) => o.id === n.item_id);
      const habit = d.habits.find((h) => h.id === (occ?.habit_id ?? n.item_id));
      if (husbandId && habit?.assigned_to === husbandId)
        return occ && pending ? to(R.favours, { item: occ.id }) : R.favours;
    }
    if (n.kind === "reward_expired") return R.punishments;
    if (n.item_type === "reward") {
      const reward = d.rewards.find((r) => r.id === n.item_id);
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
    <FeedList<FeedItem>
      status={d}
      loadingHeader={<Heading title={title} subtitle={subtitle} />}
      data={visible}
      keyExtractor={(x) => x.key}
      onRefresh={() => void pull.run(() => bm.refresh())}
      refreshing={pull.busy}
      contentContainerClassName="pt-3 px-5 pb-12 w-full max-w-2xl self-center gap-3"
      header={
        <>
          <Heading title={title} subtitle={subtitle} />
          <WidgetDeck id="inbox-tools" title="Inbox tools" widgets={[
            {id:"inbox-filter",title:"Find notifications",fixed:true,content:<Card><Choice label="Show" choices={["All","Unread","Seen","Archive"]} value={filter} onChange={setFilter}/><Field label="Search notifications" value={search} onChange={setSearch} maxLength={100}/><Hint>{visible.length} shown · {unread.length} unread · {archived.size} archived</Hint>{(filter!=="All"||!!search)&&<Action secondary label="Show all notifications" onPress={()=>{setFilter("All");setSearch("");}}/>}</Card>},
            {id:"inbox-summary",title:"Inbox overview",halfSafe:true,content:<Card><Text className="text-h5">{unread.length} unread</Text><Text>{feed.length-unread.length-archived.size} seen · {archived.size} archived</Text><Hint>Read items automatically move to Archive 72 hours after being seen. Unread items remain in your inbox.</Hint></Card>}
          ]}/>
          {!!a.message && <Hint>{a.message}</Hint>}
          {unread.length > 1 && (
            <View className="flex-row justify-end">
              <RowButton
                icon="CheckCheck"
                label={"Mark all " + unread.length + " as seen (entire inbox)"}
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    try { if(!onlineManager.isOnline())await queueSeen(unread.map(n=>n.id));else await markSeen(unread); }
                    finally { await seen(); }
                  })
                }
              />
            </View>
          )}
          <ErrorBox message={d.error || bm.error || a.error} />
        </>
      }
      empty={filter==="Archive"?"No archived messages match your search.":filter!=="All"||!!search.trim()?"No matching notifications. Clear filters to view the full inbox.":"All caught up. Suspiciously well-behaved."}
      footer={null}
      renderItem={({ item: row }) => {
        const item = row.notice;
        // Review requests point at an occurrence: answer it right here, or show it's done.
        const occurrence =
          item.item_type === "habit" && item.kind === "review_requested"
            ? d.occurrences.find((o) => o.id === item.item_id)
            : undefined;
        const verdict = occurrence ? reviewOf(occurrence) : null;
        // Only whoever set the task judges it.
        const canReview = verdict === "pending" && occurrence?.assigned_to !== me;
        const taskTitle = d.habits.find((h) => h.id === occurrence?.habit_id)?.title ?? item.title;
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
                  void markOne(item).catch(e => a.setMessage(e instanceof Error?e.message:"Could not mark this notification as seen."));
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
                    void a.run(()=>markOne(item))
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
