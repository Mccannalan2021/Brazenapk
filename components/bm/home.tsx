import { worldEnabled } from "~/lib/bm/pet-world";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  ErrorBox,
  Eyebrow,
  Figure,
  Heading,
  Hint,
  LinkTile,
  Loading,
  Page,
  RefreshButton,
  TileGrid,
  TodoRow,
  Text,
  MenuGroup,
  NavigationRow,
  Section,
  Sheet,
  plural,
  useAction,
} from "./ui";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { markHomeDataReady, markHomeMounted } from "~/lib/bm/performance";
import { UpdateNotice } from "./update-notice";
import { VERSE_TESTING } from "~/lib/bm/brazenverse";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { PartnerCode } from "./setup";
import { FreeUseCard } from "./free-use";
import { PartnerLastActive } from "./presence";
import { ReviewCard, reviewOf } from "./review";
import { useCoupleIds } from "./assignments-penance";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useDesire } from "~/lib/bm/desire";
import { openQuestions } from "~/lib/bm/quotes";
import { indexPenanceStates } from "~/lib/bm/submissions";
import { awarded, todayList, useReminders } from "~/lib/bm/reminders";
import { dayKey } from "~/lib/bm/calendar";
import { TaskBox } from "./reminders";
import { FocusPin, HerFocusPin } from "./demands";
import { isThreadNotice, useThreads } from "~/lib/bm/threads";
import { R, to } from "~/lib/bm/routes";
import { HerLatest, TodayDemands } from "./lair-today";
import { PERSONAS, usePersona } from "~/lib/bm/persona";
import { OpenInitiationComposer } from "./initiate";
import { LairWidgets } from "./lair-widgets";
// Parse only when the snapshot changes, but compare with the current local day on every render.
function dueCounts(deadlines: number[], now: number) {
  const end = new Date(now).setHours(23, 59, 59, 999);
  let overdue = 0;
  let toDo = 0;
  for (const due of deadlines) {
    if (due < now) overdue++;
    if (due <= end) toDo++;
  }
  return { overdue, toDo };
}

export function HomeScreen() {
  const bm = useBM();
  useEffect(() => { markHomeMounted(); }, []);
  // "/home?section=moment" (e.g. the retired /tonight) scrolls to "In the moment".
  const { section } = useLocalSearchParams<{ section?: string }>();
  const scroll = useRef<ScrollView>(null);
  const [momentY, setMomentY] = useState<number | null>(null);
  const [afterDarkOpen, setAfterDarkOpen] = useState(false);
  useEffect(() => {
    if (section !== "moment" || momentY === null) return;
    scroll.current?.scrollTo({ y: Math.max(0, momentY - 16), animated: true });
    router.setParams({ section: undefined });
  }, [section, momentY]);
  const husband = bm.relationship?.role === "husband";
  // His Lair shortcut to the AI chat, named after the bot he picked (Scott or Isabel).
  const bot = PERSONAS[usePersona().persona];
  const desire = useDesire();
  const { refreshIfStale: refreshDesire } = desire;
  // Home stays mounted as a tab; refresh the free-use card when it comes back into view.
  useFocusEffect(
    useCallback(() => {
      void refreshDesire();
    }, [refreshDesire]),
  );
  const ids = useCoupleIds();
  const work = useData("tasks", "penance");
  const attention = useData("needs", "records");
  const inbox = useData("unread");
  const balance = useData("balances");
  // Her balance: the ledger sum from the server (bm_balances).
  const points = balance.ready ? balance.balances?.wife?.points : undefined;
  // Good Girl is hers; the tasks she sets him (switched couples) are on His rewards.
  const habitTitle = useMemo(() => new Map(work.habits.map((h) => [h.id, h.title])), [work.habits]);
  const activeIds = useMemo(() => new Set(work.habits.filter((h) => h.active).map((h) => h.id)), [work.habits]);
  const deadlines = useMemo(() => {
    const dates: number[] = [];
    for (const o of work.occurrences) {
      if (!o.completed_at && activeIds.has(o.habit_id) && (!o.assigned_to || o.assigned_to === ids.wifeId))
        dates.push(Date.parse(o.due_at));
    }
    return dates;
  }, [work.occurrences, activeIds, ids.wifeId]);
  const { overdue, toDo } = dueCounts(deadlines, Date.now());
  // Reviews still count when the task is on ice; she already did the work. Oldest first.
  const pendingReviews = useMemo(
    () => work.occurrences
      .filter((o) => reviewOf(o) === "pending" && (!o.assigned_to || o.assigned_to === ids.wifeId))
      .sort((a, b) => (a.completed_at ?? "").localeCompare(b.completed_at ?? "")),
    [work.occurrences, ids.wifeId],
  );
  const { toServe, penanceSentBack } = useMemo(() => {
    let toServe = 0;
    let penanceSentBack = 0;
    const completed = new Set(work.completions.map((c) => c.punishment_id));
    const lookup = completed.size ? indexPenanceStates(attention.notes, ids.wifeId, ids.husbandId) : null;
    for (const p of work.punishments) {
      if (completed.has(p.id)) {
        if (lookup?.(p.id, true).state === "revise") penanceSentBack++;
      } else if (p.active && p.assigned_to) toServe++;
    }
    return { toServe, penanceSentBack };
  }, [work.punishments, work.completions, attention.notes, ids.wifeId, ids.husbandId]);
  // What's waiting on me, as the server counts it (the same list as Needs you).
  const needsCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of attention.needs) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
    return counts;
  }, [attention.needs]);
  const waiting = (type: string) => needsCounts.get(type) ?? 0;
  const title = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const joined = !!bm.relationship?.partner_joined;
  // Unread updates and permission asks show on Notify partner; the inbox counts the rest.
  const inboxOff = bm.profile?.in_app_notifications === false;
  const threadCount = useMemo(() => inbox.unread.filter(isThreadNotice).length, [inbox.unread]);
  const unread = inboxOff ? 0 : inbox.unread.length - threadCount;
  const threadsUnread = inboxOff ? 0 : threadCount;
  const hour = new Date().getHours();
  const greeting =
    hour < 5
      ? "Up late"
      : hour < 12
        ? "Good morning"
        : hour < 18
          ? "Good afternoon"
          : "Good evening";
  const name = bm.profile?.display_name || (husband ? husbandTitle(bm.relationship) : title);
  const myId = bm.session?.user.id;
  const notifications = inbox.unread;
  const liveInvite = notifications.some(
    (n) => n.item_type === "live_session" && n.kind === "live_invite",
  );
  const questions = useMemo(() => openQuestions(attention.notes, myId), [attention.notes, myId]);
  // The ledger says which locked reminders already paid today.
  const reminders = useReminders(["ledger"]);
  const myReminders = todayList(
    reminders.rows,
    reminders.ctx,
    myId,
    reminders.approvals,
    reminders.wifeId,
  ).filter((x) => x.standing.state === "own" || x.standing.state === "approved");
  const remindersLeft = myReminders.filter((x) => !x.checked).length;
  // The Lair shows her list for today: hers to do (her view) or hers to watch (his view).
  const herCtx = husband
    ? { ...reminders.ctx, me: reminders.wifeId, partnerId: myId, husband: false }
    : reminders.ctx;
  const herList = reminders.wifeId
    ? todayList(reminders.rows, herCtx, reminders.wifeId, reminders.approvals, reminders.wifeId)
    : [];
  const todayKey = dayKey(new Date());
  const reminderAct = useAction();
  // Her own asks still waiting on him: open threads plus pending petitions.
  const asks = useThreads("waiting_on_partner", !husband);
  const petitions = useData(...((!husband ? ["petitions"] : []) as "petitions"[]));
  const asksReady = husband || (asks.data !== undefined && petitions.ready);
  const myAsks = !husband && asksReady
    ? (asks.data?.length ?? 0) + petitions.petitions.filter((p) => p.status === "pending").length
    : 0;
  // Rewards she owes him: the engine's claims (once marked done, for her feedback).
  const owed = waiting("reward_claim");
  const rewardsDone = attention.needs.some((x) => x.type === "reward_claim" && !!x.stage);
  // His Good Girl reviews render inline (a few at most); the rest are one tap away.
  const INLINE_REVIEWS = 3;
  const reviewsReady = work.ready && attention.ready && !work.error && !attention.error;
  const inlineReviews = husband && reviewsReady ? pendingReviews.slice(0, INLINE_REVIEWS) : [];
  const summaryError = work.error || attention.error || inbox.error ||
    (!husband && (petitions.error || (asks.isError ? "Your requests could not load." : ""))) || "";
  const summaryReady = work.ready && attention.ready && inbox.ready && asksReady && !summaryError;
  const remindersReady = reminders.loaded && !reminders.error;
  const ready = summaryReady && remindersReady && balance.ready && !balance.error;
  useEffect(() => { if (ready) markHomeDataReady(); }, [ready]);
  async function retrySummary() {
    await Promise.all([
      work.error && work.retry(),
      attention.error && attention.retry(),
      inbox.error && inbox.retry(),
      !husband && petitions.error && petitions.retry(),
      !husband && asks.isError && asks.refetch(),
    ]);
  }
  const todos: React.ComponentProps<typeof TodoRow>[] = [];
  if (liveInvite)
    todos.push({
      icon: "Radio",
      label: (husband ? title : his) + " wants you live",
      href: R.live,
      urgent: true,
    });
  if (husband) {
    if (pendingReviews.length > INLINE_REVIEWS)
      todos.push({
        icon: "Sparkles",
        label: "More Good Girl to review",
        count: pendingReviews.length - INLINE_REVIEWS,
        href: to(R.habits, { filter: "Awaiting review" }),
      });
    if (waiting("penance_review"))
      todos.push({
        icon: "Gavel",
        label: "Penance to review",
        count: waiting("penance_review"),
        href: R.approvals,
      });
    if (waiting("reminder_approval"))
      todos.push({
        icon: "ListChecks",
        label: "Reminders to approve",
        count: waiting("reminder_approval"),
        href: R.approvals,
      });
    if (waiting("reward_claim"))
      todos.push({
        icon: "Gift",
        label: rewardsDone ? "Rewards waiting on you" : "Rewards to deliver",
        count: waiting("reward_claim"),
        href: R.approvals,
      });
  } else {
    if (overdue)
      todos.push({
        icon: "AlarmClock",
        label: "Overdue Good Girl tasks",
        count: overdue,
        href: to(R.habits, { filter: "Overdue" }),
        urgent: true,
      });
    if (toDo > overdue)
      todos.push({
        icon: "Sparkles",
        label: "Today’s Good Girl",
        count: toDo - overdue,
        href: to(R.habits, { filter: "Today" }),
      });
    if (work.ready && attention.ready && penanceSentBack)
      todos.push({
        icon: "Undo2",
        label: his + " wants more penance",
        count: penanceSentBack,
        href: to(R.punishments, { filter: "All" }),
        urgent: true,
      });
    if (waiting("task_submission"))
      todos.push({
        icon: "ListChecks",
        label: "Good Boy Duties to review",
        count: waiting("task_submission"),
        href: R.approvals,
      });
    if (owed)
      todos.push({
        icon: "Gem",
        label: rewardsDone ? his + "’s rewards waiting on you" : "Rewards to give " + his,
        count: owed,
        href: R.approvals,
      });
    if (toServe)
      todos.push({
        icon: "Gavel",
        label: "Penance to serve",
        count: toServe,
        href: to(R.punishments, { filter: "All" }),
      });
  }
  if (waiting("reward_proposal"))
    todos.push({
      icon: "Sparkles",
      label: "Reward requests",
      count: waiting("reward_proposal"),
      href: R.approvals,
    });
  // Asks are threads; the server says what's waiting on whom (contract B7).
  if (waiting("permission"))
    todos.push({
      icon: "HandHeart",
      label: "Permission to answer",
      count: waiting("permission"),
      href: R.approvals,
    });
  if (waiting("permission_report"))
    todos.push({
      icon: "Send",
      label: "Report back to " + title,
      count: waiting("permission_report"),
      href: R.approvals,
    });
  if (waiting("petition"))
    todos.push({
      icon: "HandHeart",
      label: title + "’s asks",
      count: waiting("petition"),
      href: R.approvals,
    });
  if (!husband && myAsks)
    todos.push({
      icon: "Hourglass",
      label: "Your asks, waiting on " + his,
      count: myAsks,
      href: R.alerts,
    });
  if (questions)
    todos.push({
      icon: "MessageCircleQuestionMark",
      label: "Questions to answer",
      count: questions,
      href: R.questions,
    });
  if (unread)
    todos.push({
      icon: "Bell",
      label: "Unread in your inbox",
      count: unread,
      href: R.notifications,
    });
  // Contract B7: her demands get their own list and her asks close the Lair.
  const LISTED = ["Overdue Good Girl tasks", "Today’s Good Girl"];
  const ASKS = "Your asks, waiting on " + his;
  const herUrgent = todos.filter((t) => t.urgent && !LISTED.includes(t.label));
  const herRest = todos.filter((t) => !t.urgent && !LISTED.includes(t.label) && t.label !== ASKS);
  const herAsks = todos.filter((t) => t.label === ASKS);
  const balanceUnavailable = balance.error || balance.ready;
  const balanceLabel = points !== undefined ? points + " points" : balanceUnavailable ? "unavailable" : "loading";
  const balanceValue = points ?? (balanceUnavailable ? "—" : "…");
  const balanceChip = (
    // The balance is a one-line chip in the header (README decision 1) that opens the ledger in
    // System log → Points. It is always her balance; his own points sit on his Us screen.
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        (husband ? title + "’s balance: " : "Your balance: ") + balanceLabel + ". Open System log"
      }
      onPress={() => router.push(to(R.systemLog, { category: "points" }))}
      className="h-11 flex-shrink flex-row items-center gap-1.5 rounded-full border border-tertiary/40 bg-secondary px-3 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <LucideIcon name="Coins" className="h-4 w-4 text-tertiary" />
      {husband && (
        <Text className="flex-shrink text-caption text-muted-foreground" numberOfLines={1}>
          {title}
        </Text>
      )}
      <Figure value={balanceValue} size={15} className="text-secondary-foreground" />
      <Text className="text-caption text-secondary-foreground">pts</Text>
    </Pressable>
  );
  const needsBlock =
    todos.length || inlineReviews.length ? (
      <Section title="Needs you" action={{ label: "See all", onPress: () => router.push(R.approvals) }}>
        {inlineReviews.map((o) => (
          <ReviewCard key={o.id} occurrence={o} title={habitTitle.get(o.habit_id) ?? "Good Girl task"} />
        ))}
        {!!todos.length && (
          <MenuGroup>
            {todos.map((t) => (
              <TodoRow key={t.label} {...t} />
            ))}
          </MenuGroup>
        )}
      </Section>
    ) : !summaryReady ? null : (
      <View className="flex-row items-center gap-2">
        <LucideIcon name="CircleCheck" className="h-4 w-4 text-success" />
        <Text className="flex-1 text-caption text-muted-foreground">
          All caught up — nothing needs you right now.
        </Text>
      </View>
    );
  const momentBlock = (
    <View onLayout={(e) => setMomentY(e.nativeEvent.layout.y)}>
      <Section title="In the moment">
        <TileGrid
          tiles={[
            { icon: "Radio", label: "Live", href: R.live, badge: liveInvite ? "!" : undefined },
            { icon: "HeartPulse", label: "Check in", href: R.partnerNow },
            { icon: "Pin", label: "Focus", href: R.focus },
            // Permission asks are a Send type inside Notify partner; its threads live there too.
            {
              icon: "Send",
              label: "Notify partner",
              href: R.alerts,
              badge: threadsUnread ? (threadsUnread > 9 ? "9+" : String(threadsUnread)) : undefined,
            },
          ]}
        />
        {joined && <FreeUseCard desire={desire} />}
      </Section>
    </View>
  );
  const remindersBlock = (
    <Section
      title={husband ? title + "’s reminders" : "Today’s reminders"}
      action={{ label: "See all", onPress: () => router.push(R.reminders) }}
    >
      {herList.length ? (
        <View className="gap-2">
          {/* Done ones leave the Lair; See all keeps them under "Done today". */}
          {herList.some((item) => item.checked) && (
            <Text className="text-caption text-muted-foreground">
              {herList.filter((item) => item.checked).length +
                " done today" +
                (herList.every((item) => item.checked) ? " — all of them. Good girl." : "")}
            </Text>
          )}
          {herList.filter((item) => !item.checked).map((item) => (
            <TaskBox
              key={item.note.id}
              item={item}
              his={his}
              paid={awarded(reminders.payouts, item.note.id, todayKey)}
              busy={reminderAct.busy}
              readOnly={husband}
              decider={husband}
              onToggle={() => reminderAct.run(() => reminders.toggle(item, !item.checked))}
              onClaim={() => reminderAct.run(() => reminders.toggle(item, true, true))}
              onEdit={() => router.push(R.reminders)}
            />
          ))}
          <ErrorBox message={reminderAct.error} />
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push(husband ? R.reminders : { pathname: R.reminders, params: { add: "1" } })
          }
          className="flex-row items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-3.5 active:bg-muted"
        >
          <LucideIcon name="ListChecks" className="h-5 w-5 text-tertiary" />
          <Text className="flex-1 text-body text-muted-foreground">
            {husband
              ? title + " hasn’t picked any reminders for today yet."
              : "Pick your reminders for " + his + " to approve."}
          </Text>
          <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
        </Pressable>
      )}
      {!husband && remindersLeft > 0 && (
        <Text className="text-caption text-muted-foreground">
          {plural(remindersLeft, "reminder") + " still red today."}
        </Text>
      )}
    </Section>
  );
  // The same three relationship actions are available to both partners. Each shortcut opens
  // the existing consent/request flow with the right role-specific destination.
  const workflowBlock = (
    <Section title="Start something together">
      <TileGrid
        tiles={[
          {
            icon: "Gift",
            label: "Request a reward",
            href: husband ? R.favours : R.rewards,
          },
          {
            icon: "HandHeart",
            label: "Ask permission",
            href: to(R.alerts, { compose: "permission" }),
          },
          {
            icon: "Send",
            label: "Send an update",
            href: to(R.alerts, { compose: "1" }),
          },
          {
            icon: "ClipboardCheck",
            label: "Review requests",
            href: R.approvals,
          },
        ]}
      />
      <OpenInitiationComposer />
    </Section>
  );
  const setMoodBlock = (
    <Section title="Set the mood">
      <View className="flex-row gap-3">
        {(
          [
            { kind: "habit", label: "Good Girl", icon: "Sparkles" },
            { kind: "reward", label: "Reward", icon: "Gift" },
            { kind: "punishment", label: "Penance", icon: "Gavel" },
          ] as const
        ).map((x) => (
          <LinkTile
            key={x.kind}
            icon={x.icon}
            title={x.label}
            caption="Create new"
            accessibilityLabel={"Create a " + (x.kind === "habit" ? "Good Girl task" : x.label.toLowerCase())}
            onPress={() => router.push({ pathname: R.editor, params: { kind: x.kind } })}
          />
        ))}
      </View>
    </Section>
  );
  // The Lair (README decisions 1–4, contract B7). The pet, Scott,
  // Our story, Keepsakes and From the diary live on Us and Diary instead.
  const arcade = bm.profile?.ui_mode === "arcade";
  const accountability = joined ? <MenuGroup>
    <NavigationRow title="Accountability" subtitle="Progress, tasks, skips, penance, rewards and points for both of you" icon="ClipboardCheck" onPress={() => router.push(R.accountability)} />
    <NavigationRow title="Good Boy Duties" subtitle="His duties, rewards and points" icon="Gift" onPress={() => router.push(R.favours)} />
  </MenuGroup> : null;
  const asksWidget = joined && (summaryReady || herAsks.length || herRest.length) ? <Section title="Your asks & to-dos" action={{ label: "See all", onPress: () => router.push(R.approvals) }}>
    {herAsks.length || herRest.length ? <MenuGroup>{[...herAsks, ...herRest].map(t => <TodoRow key={t.label} {...t} />)}</MenuGroup> : <Hint>{"Nothing waiting on " + his + ", and nothing waiting on you."}</Hint>}
  </Section> : null;
  const arcadeBoard = <><Section title="Arcade board">
        <View className="rounded-3xl border border-primary/30 bg-card p-4 gap-3">
          <Eyebrow>YOUR PROGRESS</Eyebrow>
          <View className="flex-row items-end justify-between gap-3">
            <View className="gap-1">
              <Text className="text-caption text-muted-foreground">Shared journey, your own view</Text>
              <View className="flex-row items-baseline gap-1">
                <Figure value={balanceValue} size={30} />
                <Text className="text-caption text-muted-foreground">points</Text>
              </View>
            </View>
            <View className="items-end gap-1">
              <Text className="text-caption text-muted-foreground">On your board</Text>
              <Text className="text-h3">{work.ready ? toDo + toServe : "…"}</Text>
              <Text className="text-caption text-muted-foreground">active tasks</Text>
            </View>
          </View>
          <Hint>See real completion and skip rates in Accountability.</Hint>
          <Hint>Every task, reward and point still comes from your shared Brazen account.</Hint>
        </View>
      </Section>
      <Section title="Choose your next quest">
        <TileGrid
          tiles={[
            { icon: "Sparkles", label: "Daily challenges", href: to(R.habits, { filter: "Today" }), badge: work.ready && toDo ? String(toDo) : undefined },
            { icon: "Gift", label: "Reward shop", href: husband ? R.favours : R.rewards },
            { icon: "Gavel", label: "Penance trials", href: R.punishments, badge: work.ready && toServe ? String(toServe) : undefined },
            { icon: "Trophy", label: "Points & history", href: to(R.systemLog, { category: "points" }) },
            { icon: "BookHeart", label: "Your story", href: R.history },
            { icon: "Users", label: "Play together", href: R.dateNight },
          ]}
        />
      </Section></>;
  const common = [
    { id: "accountability", title: "Accountability & Good Boy Duties", content: accountability },
    { id: "focus", title: "Focus", fixed:true, content: joined ? <><FocusPin /><HerFocusPin compact={husband || arcade} /></> : null },
    { id:"pet-world", title:"Our Little World", halfSafe:true, content:joined && worldEnabled ? <MenuGroup><NavigationRow icon="Sparkles" title="Our Little World" onPress={()=>router.push(R.petWorld)}/></MenuGroup> : null },
    { id:"brazenverse",title:"Brazenverse",halfSafe:true,content:joined && VERSE_TESTING ?<MenuGroup><NavigationRow icon="Sparkles" title="Brazenverse · In testing" onPress={()=>router.push(R.brazenverse)}/></MenuGroup>:null },
    { id:"app-centre",title:"App centre",halfSafe:true,content:joined?<MenuGroup><NavigationRow icon="Search" title="App centre" onPress={()=>router.push(R.appCentre)}/></MenuGroup>:null },
    { id: "demands", title: "Today's demands", content: joined ? <TodayDemands /> : null },
    { id: "moment", title: "In the moment", content: momentBlock },
    { id: "together", title: "Start something together", content: joined ? workflowBlock : null },
    { id: "reminders", title: "Reminders", content: remindersReady ? remindersBlock : (
      <Section title={husband ? title + "’s reminders" : "Today’s reminders"}>
        <Loading error={reminders.error} onRetry={reminders.retry} rows={1} />
      </Section>
    ) },
  ];
  const husbandWidgets = [
    { id: "needs", title: "Needs you", fixed:true, content: joined ? needsBlock : null },
    { id: "latest", title: "Latest updates", content: joined ? <HerLatest /> : null },
    { id: "ai", title: "AI companion", content: <View className="flex-row"><LinkTile icon={bot.icon} title={"Talk to " + bot.name} caption="Open the chat" onPress={() => router.push(R.host)} /></View> },
    { id: "mood", title: "Set the mood", content: setMoodBlock },
  ];
  const wifeWidgets = [
    { id: "urgent", title: "Urgent items", fixed:true, content: joined && herUrgent.length ? <MenuGroup>{herUrgent.map(t => <TodoRow key={t.label} {...t} />)}</MenuGroup> : null },
    { id: "asks", title: "Your asks & to-dos", content: asksWidget },
  ];
  const widgets = [
    ...(arcade ? [{ id: "arcade", title: "Arcade board", content: arcadeBoard }] : []),
    ...common.slice(0,1),
    ...(husband || arcade ? husbandWidgets : wifeWidgets),
    ...common.slice(1),
  ];
  const body = <>
    {!joined && husband && <PartnerCode />}
    <LairWidgets scope={(myId ?? "guest") + "." + (arcade ? "arcade" : "original")} widgets={widgets} forceVisible={section === "moment" ? "moment" : undefined} />
  </>;
  return (
    <Page scrollRef={scroll}>
      <View className="flex-row items-center justify-between gap-3">
        {joined ? (
          <View className="flex-shrink flex-row items-center gap-2 rounded-full border border-primary/25 bg-secondary px-3 py-1.5">
            <View className="h-2 w-2 rounded-full bg-success" />
            <Text className="text-caption text-secondary-foreground" numberOfLines={1}>
              {"Just you & " + (husband ? title : his)}
            </Text>
          </View>
        ) : (
          <Eyebrow>Your private world</Eyebrow>
        )}
        <View className="flex-shrink flex-row items-center gap-2">
          {balanceChip}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="After dark secret menu"
            accessibilityHint="Opens a private collection of intimacy and date-night features."
            onPress={() => setAfterDarkOpen(true)}
            className="h-11 w-11 items-center justify-center rounded-full border border-tertiary/50 bg-tertiary/10 active:bg-tertiary/20 web:hover:bg-tertiary/20 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <Text className="text-xl">🧦</Text>
          </Pressable>
          <RefreshButton />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={unread ? "Inbox, " + unread + " unread" : "Inbox"}
            onPress={() => router.push(R.notifications)}
            className="h-11 w-11 items-center justify-center rounded-full border border-border bg-card active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <LucideIcon name="Bell" className="h-5 w-5 text-foreground" />
            {unread > 0 && (
              <View className="absolute -right-0.5 -top-0.5 h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1">
                <Figure
                  value={unread > 9 ? "9+" : unread}
                  size={10}
                  className="text-primary-foreground"
                />
              </View>
            )}
          </Pressable>
        </View>
      </View>
      <Heading
        title={bm.profile?.ui_mode === "arcade" ? "Arcade · " + name : husband ? greeting + ", " + name + "." : "Come closer, " + name + "."}
        subtitle={
          bm.profile?.ui_mode === "arcade"
            ? "Your shared world. Your quests. Your progress."
            : husband
              ? "Obedient or wicked — it’s all written down."
              : his + " is watching. Be good — or be bad, beautifully."
        }
      />
      {joined && <PartnerLastActive />}
      {myId && <UpdateNotice key={myId} uid={myId} />}
      <ErrorBox message={bm.error} />
      {!!balance.error && <Loading error={balance.error} onRetry={balance.retry} rows={1} />}
      {/* Keep shortcuts available while the summary is incomplete. Widgets with
          their own data can load immediately, including partner setup and reminders. */}
      {!summaryReady && (
        <>
          {joined && <Section title="Quick access">
            <TileGrid tiles={[
              {icon:"ListChecks",label:"Tasks",href:husband ? R.favours : R.habits},
              {icon:"Calendar",label:"Calendar",href:R.calendar},
              {icon:"Bell",label:"Inbox",href:R.notifications},
              {icon:"ClipboardCheck",label:"Accountability",href:R.accountability},
              {icon:"ListTodo",label:"Reminders",href:R.reminders},
              {icon:"Search",label:"App centre",href:R.appCentre},
            ]}/></Section>}
          <Loading error={summaryError} onRetry={retrySummary} rows={1} />
        </>
      )}
      {body}
      <Sheet
        open={afterDarkOpen}
        onClose={() => setAfterDarkOpen(false)}
        eyebrow="A little secret"
        title="After dark"
      >
        <Text className="text-body leading-6 text-muted-foreground">
          A private shortcut to the things you explore together. Every activity stays optional and
          either of you can pause or stop a live experience.
        </Text>
        <MenuGroup>
          <NavigationRow
            icon="Radio"
            title="Live together"
            subtitle="Start a shared session, set the pace and use STOP any time"
            onPress={() => { setAfterDarkOpen(false); router.push(R.live); }}
          />
          <NavigationRow
            icon="Heart"
            title="The Circle"
            subtitle="Explore shared preferences and ideas"
            onPress={() => { setAfterDarkOpen(false); router.push(R.positions); }}
          />
          <NavigationRow
            icon="CalendarHeart"
            title="Date night"
            subtitle="Plan something special together"
            onPress={() => { setAfterDarkOpen(false); router.push(R.dateNight); }}
          />
          <NavigationRow
            icon="ShieldCheck"
            title="Contraception"
            subtitle="Keep your safer-sex plan close"
            onPress={() => { setAfterDarkOpen(false); router.push(R.contraception); }}
          />
          <NavigationRow
            icon="BookHeart"
            title="Fantasy journal"
            subtitle="Private ideas and things to explore"
            onPress={() => { setAfterDarkOpen(false); router.push(R.fantasy); }}
          />
        </MenuGroup>
      </Sheet>
      <View className="flex-row items-center justify-center gap-2 pt-1">
        <LucideIcon name="Hand" className="h-3.5 w-3.5 text-muted-foreground" />
        <Text className="text-caption text-muted-foreground">
          Press and hold any line to ask about it.
        </Text>
      </View>
    </Page>
  );
}
