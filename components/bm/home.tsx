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
import { markHomeDataReady } from "~/lib/bm/performance";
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
export function HomeScreen() {
  const bm = useBM();
  // "/home?section=moment" (e.g. the retired /tonight) scrolls to "In the moment".
  const { section } = useLocalSearchParams<{ section?: string }>();
  const scroll = useRef<ScrollView>(null);
  const [momentY, setMomentY] = useState<number | null>(null);
  const [afterDarkOpen, setAfterDarkOpen] = useState(false);
  const [extrasReady, setExtrasReady] = useState(false);
  // Let the first Home paint and its navigation win over non-urgent widget reads.
  // Cancel if the user leaves before the widgets start; once mounted, keep their state.
  useFocusEffect(useCallback(() => {
    if (extrasReady) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timeout = setTimeout(() => setExtrasReady(true), 400);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, [extrasReady]));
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
  const balanceData=useData("balances");
  const inboxData=useData("unread");
  const d = useData("homeTasks", "penance", "needs", "records");
  // Her balance: the ledger sum from the server (bm_balances).
  const points = balanceData.balances?.wife?.points ?? 0;
  // Good Girl is hers; the tasks she sets him (switched couples) are on His rewards.
  const habitTitle = useMemo(() => new Map(d.habits.map((h) => [h.id, h.title])), [d.habits]);
  const activeIds = useMemo(() => new Set(d.habits.filter((h) => h.active).map((h) => h.id)), [d.habits]);
  const occurrences = useMemo(
    () => d.occurrences.filter((o) => activeIds.has(o.habit_id) && (!o.assigned_to || o.assigned_to === ids.wifeId)),
    [d.occurrences, activeIds, ids.wifeId],
  );
  // Reviews still count when the task is on ice; she already did the work. Oldest first.
  const pendingReviews = useMemo(
    () => d.occurrences
      .filter((o) => reviewOf(o) === "pending" && (!o.assigned_to || o.assigned_to === ids.wifeId))
      .sort((a, b) => (a.completed_at ?? "").localeCompare(b.completed_at ?? "")),
    [d.occurrences, ids.wifeId],
  );
  const now=Date.now();
  const overdue = occurrences.filter((o) => !o.completed_at && Date.parse(o.due_at)<now);
  const penance = useMemo(() => {
    const completed = new Set(d.completions.map((c) => c.punishment_id));
    const status=indexPenanceStates(d.notes,{wifeId:ids.wifeId,husbandId:ids.husbandId});
    return d.punishments.map((p) => {
      const done = completed.has(p.id);
      return { p, done, state: status(p.id,done) };
    });
  }, [d.punishments, d.completions, d.notes, ids.wifeId, ids.husbandId]);
  const toServe = useMemo(()=>penance.filter((x) => x.p.active && x.p.assigned_to && !x.done),[penance]);
  const penanceSentBack = useMemo(()=>penance.filter((x) => x.state === "revise").length,[penance]);
  // What's waiting on me, as the server counts it (the same list as Needs you).
  const needsCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of d.needs) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
    return counts;
  }, [d.needs]);
  const waiting = (type: string) => needsCounts.get(type) ?? 0;
  const title = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const joined = !!bm.relationship?.partner_joined;
  // Unread updates and permission asks show on Notify partner; the inbox counts the rest.
  const inboxOff = bm.profile?.in_app_notifications === false;
  const threadCount = useMemo(() => inboxData.unread.filter(isThreadNotice).length, [inboxData.unread]);
  const unread = inboxOff ? 0 : inboxData.unread.length - threadCount;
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
  const notifications = inboxData.unread;
  const liveInvite = notifications.some(
    (n) => n.item_type === "live_session" && n.kind === "live_invite",
  );
  const questions = useMemo(() => openQuestions(d.notes, myId), [d.notes, myId]);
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
  const loadAsks = !husband && joined && extrasReady;
  const asks = useThreads("waiting_on_partner", loadAsks);
  const petitions = useData(...((loadAsks ? ["petitions"] : []) as "petitions"[]));
  const myAsks =
    (asks.data?.length ?? 0) + (petitions.petitions ?? []).filter((p) => p.status === "pending").length;
  // Rewards she owes him: the engine's claims (once marked done, for her feedback).
  const owed = waiting("reward_claim");
  const rewardsDone = d.needs.some((x) => x.type === "reward_claim" && !!x.stage);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const toDo = occurrences.filter((o) => !o.completed_at && new Date(o.due_at) <= endOfToday);
  // His Good Girl reviews render inline (a few at most); the rest are one tap away.
  const INLINE_REVIEWS = 3;
  const inlineReviews = husband ? pendingReviews.slice(0, INLINE_REVIEWS) : [];
  const summaryReady = d.ready && inboxData.ready;
  const allHomeDataReady = summaryReady && reminders.loaded && balanceData.ready;
  const summaryLoading = <Loading error={d.error || inboxData.error} onRetry={async()=>{await Promise.all([d.retry(),inboxData.retry()]);}} rows={1} />;
  useEffect(() => { if (allHomeDataReady) markHomeDataReady(); }, [allHomeDataReady]);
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
    if (overdue.length)
      todos.push({
        icon: "AlarmClock",
        label: "Overdue Good Girl tasks",
        count: overdue.length,
        href: to(R.habits, { filter: "Overdue" }),
        urgent: true,
      });
    if (toDo.length > overdue.length)
      todos.push({
        icon: "Sparkles",
        label: "Today’s Good Girl",
        count: toDo.length - overdue.length,
        href: to(R.habits, { filter: "Today" }),
      });
    if (penanceSentBack)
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
    if (toServe.length)
      todos.push({
        icon: "Gavel",
        label: "Penance to serve",
        count: toServe.length,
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
  const balanceChip = (
    // The balance is a one-line chip in the header (README decision 1) that opens the ledger in
    // System log → Points. It is always her balance; his own points sit on his Us screen.
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        (husband ? title + "’s balance: " : "Your balance: ") + (balanceData.ready ? points + " points" : "loading") + ". Open System log"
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
      <Figure value={balanceData.ready ? points : "…"} size={15} className="text-secondary-foreground" />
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
    ) : (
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
  const asksWidget = joined ? !summaryReady ? summaryLoading : !extrasReady ? <Hint>Loading your asks…</Hint> : !petitions.ready || (!husband && asks.data === undefined) ? <Loading error={petitions.error || (asks.error instanceof Error ? asks.error.message : "")} onRetry={async()=>{await Promise.all([petitions.retry(),!husband?asks.refetch():Promise.resolve()]);}} rows={1}/> : <Section title="Your asks & to-dos" action={{ label: "See all", onPress: () => router.push(R.approvals) }}>
    {herAsks.length || herRest.length ? <MenuGroup>{[...herAsks, ...herRest].map(t => <TodoRow key={t.label} {...t} />)}</MenuGroup> : <Hint>{"Nothing waiting on " + his + ", and nothing waiting on you."}</Hint>}
  </Section> : null;
  const arcadeBoard = <><Section title="Arcade board">
        <View className="rounded-3xl border border-primary/30 bg-card p-4 gap-3">
          <Eyebrow>YOUR PROGRESS</Eyebrow>
          <View className="flex-row items-end justify-between gap-3">
            <View className="gap-1">
              <Text className="text-caption text-muted-foreground">Shared journey, your own view</Text>
              <View className="flex-row items-baseline gap-1">
                <Figure value={balanceData.ready ? points : "…"} size={30} />
                <Text className="text-caption text-muted-foreground">points</Text>
              </View>
            </View>
            <View className="items-end gap-1">
              <Text className="text-caption text-muted-foreground">On your board</Text>
              <Text className="text-h3">{toDo.length + toServe.length}</Text>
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
            { icon: "Sparkles", label: "Daily challenges", href: to(R.habits, { filter: "Today" }), badge: toDo.length ? String(toDo.length) : undefined },
            { icon: "Gift", label: "Reward shop", href: husband ? R.favours : R.rewards },
            { icon: "Gavel", label: "Penance trials", href: R.punishments, badge: toServe.length ? String(toServe.length) : undefined },
            { icon: "Trophy", label: "Points & history", href: to(R.systemLog, { category: "points" }) },
            { icon: "BookHeart", label: "Your story", href: R.history },
            { icon: "Users", label: "Play together", href: R.dateNight },
          ]}
        />
      </Section></>;
  const common = [
    { id: "accountability", title: "Accountability & Good Boy Duties", content: accountability },
    { id: "focus", title: "Focus", fixed:true, content: joined ? <><FocusPin /><HerFocusPin compact={husband || arcade} /></> : null },
    { id:"brazenverse",title:"Brazenverse",halfSafe:true,content:joined&&VERSE_TESTING?<MenuGroup><NavigationRow icon="Sparkles" title="Brazenverse · In testing" onPress={()=>router.push(R.brazenverse)}/></MenuGroup>:null },
    { id:"app-centre",title:"App centre",halfSafe:true,content:joined?<MenuGroup><NavigationRow icon="Search" title="App centre" onPress={()=>router.push(R.appCentre)}/></MenuGroup>:null },
    { id: "demands", title: "Today's demands", content: joined ? extrasReady ? <TodayDemands /> : <Hint>Loading today’s demands…</Hint> : null },
    { id: "moment", title: "In the moment", content: momentBlock },
    { id: "together", title: "Start something together", content: joined ? workflowBlock : null },
    { id: "reminders", title: "Reminders", content: reminders.loaded ? remindersBlock : <Loading error={reminders.error} onRetry={reminders.retry} rows={1}/> },
  ];
  const husbandWidgets = [
    { id: "needs", title: "Needs you", fixed:true, content: joined ? summaryReady ? needsBlock : summaryLoading : null },
    { id: "latest", title: "Latest updates", content: joined ? extrasReady ? <HerLatest /> : <Hint>Loading latest updates…</Hint> : null },
    { id: "ai", title: "AI companion", content: <View className="flex-row"><LinkTile icon={bot.icon} title={"Talk to " + bot.name} caption="Open the chat" onPress={() => router.push(R.host)} /></View> },
    { id: "mood", title: "Set the mood", content: setMoodBlock },
  ];
  const wifeWidgets = [
    { id: "urgent", title: "Urgent items", fixed:true, content: joined ? !summaryReady ? summaryLoading : herUrgent.length ? <MenuGroup>{herUrgent.map(t => <TodoRow key={t.label} {...t} />)}</MenuGroup> : null : null },
    { id: "asks", title: "Your asks & to-dos", content: asksWidget },
  ];
  const widgets = [
    ...(arcade ? [{ id: "arcade", title: "Arcade board", content: summaryReady ? arcadeBoard : summaryLoading }] : []),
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

      <ErrorBox message={bm.error || balanceData.error} />
      <Section title="Quick access">
        <TileGrid tiles={[
          {icon:"ClipboardCheck",label:"Tasks",href:R.habits},
          {icon:"ListChecks",label:"Reminders",href:R.reminders},
          {icon:"Bell",label:"Inbox",href:R.notifications},
          {icon:"Search",label:"App centre",href:R.appCentre},
        ]}/>
      </Section>
      {/* Each data-backed widget waits for its own confirmed data, not the whole dashboard. */}
      {body}
      {afterDarkOpen&&<Sheet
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
      </Sheet>}
      <View className="flex-row items-center justify-center gap-2 pt-1">
        <LucideIcon name="Hand" className="h-3.5 w-3.5 text-muted-foreground" />
        <Text className="text-caption text-muted-foreground">
          Press and hold any line to ask about it.
        </Text>
      </View>
    </Page>
  );
}
