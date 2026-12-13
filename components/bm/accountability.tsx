import {WidgetDeck} from "./lair-widgets";
import React, { useMemo, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { isOverdue } from "~/lib/bm/demands";
import { indexPenanceStates } from "~/lib/bm/submissions";
import { isOpenClaim } from "~/lib/bm/reward-claims";
import { R, to } from "~/lib/bm/routes";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { Action, Card, Choice, ErrorBox, Figure, Heading, Hint, Loading, MenuGroup, NavigationRow, Page, Section, Text } from "./ui";

type Period = "Today" | "7 days" | "30 days" | "All time";
type Bucket = "completed" | "review" | "skipped" | "notCompleted" | "penance" | "returned" | "overdue" | "open";
const LABELS: Record<Bucket, string> = { completed: "Approved completed", review: "Awaiting review", skipped: "Approved skips", notCompleted: "Recorded not completed", penance: "Penance follow-up", returned: "Returned for review", overdue: "Overdue", open: "Open" };
const PACE: Period[] = ["Today", "7 days", "30 days", "All time"];
function inPeriod(value: string, start: number, end: number) {
  const t = Date.parse(value);
  return Number.isFinite(t) && t >= start && t <= end;
}
function Metric({ label, value }: { label: string; value: number | string }) {
  return <View className="min-w-0 flex-1 rounded-2xl bg-muted/40 p-3 gap-1"><Text className="text-caption text-muted-foreground">{label}</Text><Figure value={value} size={25} /></View>;
}
export function AccountabilityScreen() {
  const bm = useBM();
  const d = useData("tasks", "penance", "records", "rewards", "ledger", "balances", "flow", "petitions");
  const [role, setRole] = useState(bm.relationship?.role === "husband" ? "Husband" : "Wife");
  const [period, setPeriod] = useState<Period>("7 days");
  const wifeId = bm.relationship?.members.find(m => m.role === "wife")?.user_id;
  const husbandId = bm.relationship?.members.find(m => m.role === "husband")?.user_id;
  const uid = role === "Wife" ? wifeId : husbandId;
  const now = Date.now();
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  if (period === "7 days") day.setDate(day.getDate() - 6);
  if (period === "30 days") day.setDate(day.getDate() - 29);
  const start = period === "All time" ? 0 : day.getTime();
  const lookup = useMemo(() => role === "Wife" ? indexPenanceStates(d.notes, wifeId, husbandId) : null,
    [role, d.notes, wifeId, husbandId]);
  const result = useMemo(() => {
    const counts: Record<Bucket, number> = { completed: 0, review: 0, skipped: 0, notCompleted: 0, penance: 0, returned: 0, overdue: 0, open: 0 };
    const habits = new Map(d.habits.map(h => [h.id, h]));
    if (uid) for (const o of d.occurrences) {
      if (!inPeriod(o.due_at, start, now)) continue;
      const h = habits.get(o.habit_id);
      if (!h || (o.assigned_to ?? h.assigned_to) !== uid) continue;
      // Archived unfinished schedules are not outstanding obligations.
      if (!h.active && !o.completed_at && !o.reviewed_at && o.state !== "skipped" && o.state !== "penance_approved") continue;
      const bucket: Bucket =
        o.state === "skipped" ? "skipped" :
        o.state === "approved_not_completed" || o.state === "penance_approved" ? "notCompleted" :
        o.state === "penance_active" || o.state === "penance_submitted" ? "penance" :
        o.review_status === "returned" ? "returned" :
        o.review_status === "pending" || o.state === "submitted" ? "review" :
        o.outcome === "not_completed" && (o.review_status === "approved" || !!o.completed_at) ? "notCompleted" :
        o.state === "approved_done" || o.review_status === "approved" || (!!o.completed_at && !o.review_status) ? "completed" :
        isOverdue(o, h, role === "Wife" && !!d.flow?.paused, now) ? "overdue" : "open";
      counts[bucket]++;
    }
    const penances = uid ? d.punishments.filter(p => p.assigned_to === uid && inPeriod(p.created_at, start, now)) : [];
    const completed = new Set(d.completions.map(c => c.punishment_id));
    const p = { accepted: 0, awaiting: 0, revise: 0, open: 0, inactive: 0 };
    for (const row of penances) {
      // Existing penance review contract is wife-assigned only. Do not invent husband verdicts.
      const state = lookup ? lookup(row.id, completed.has(row.id)).state : (completed.has(row.id) ? "awaiting" : "open");
      if (state === "accepted") p.accepted++;
      else if (!row.active || row.cleared_at) p.inactive++;
      else p[state]++;
    }
    const claims = uid ? d.claims.filter(c => c.claimed_by === uid && inPeriod(c.claimed_at, start, now)) : [];
    const entries = uid ? d.ledger.filter(l => l.user_id === uid && inPeriod(l.created_at, start, now)) : [];
    const petitions = uid ? d.petitions.filter(p => p.author_id === uid && inPeriod(p.created_at, start, now)) : [];
    return { counts, p, fulfilled: claims.filter(c => c.status === "fulfilled").length, pending: claims.filter(isOpenClaim).length, declined: claims.filter(c => c.status === "declined").length, added: entries.reduce((n,l) => n + Math.max(0,l.amount), 0), removed: entries.reduce((n,l) => n + Math.max(0,-l.amount), 0), asks: petitions.filter(p => p.status === "pending").length, total: Object.values(counts).reduce((a,b) => a+b,0) };
  }, [d.habits, d.occurrences, d.flow, d.punishments, d.completions, lookup, d.claims, d.ledger, d.petitions, uid, role, start, now]);
  const { counts, p, total } = result;
  const eligible = total - counts.skipped;
  const percentage = eligible ? Math.round(100 * counts.completed / eligible) : null;
  const balance = role === "Wife" ? d.balances?.wife : d.balances?.husband;
  const penanceTotal = p.accepted + p.awaiting + p.revise + p.open;
  const acceptedRate = role === "Wife" && penanceTotal ? Math.round(100 * p.accepted / penanceTotal) + "%" : "—";
  const skippedRate = total ? Math.round(100 * counts.skipped / total) + "%" : "—";
  return <Page>
    <Heading eyebrow="OUR SHARED JOURNEY" title="Accountability" subtitle="See what is done, what needs attention and what can be put away." />
    <Choice label="Whose progress?" choices={["Wife", "Husband"]} value={role} onChange={setRole} display={v => v === "Wife" ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship)} />
    <Choice label="Period" choices={PACE} value={period} onChange={v => setPeriod(v as Period)} row />
    {!d.ready ? <Loading error={d.error} onRetry={d.retry} /> : !uid ? <Hint>This partner has not joined yet.</Hint> : <>
      <ErrorBox message={d.error} />
      <WidgetDeck id="accountability" title="Progress" widgets={[
        {id:"completion",title:"Approved task completion",content:<Card glow>
        <Text className="text-h5">Approved task completion</Text>
        <Figure value={percentage === null ? "—" : percentage + "%"} size={46} className="text-tertiary" />
        <View accessibilityLabel={percentage === null ? "No eligible tasks" : percentage + " percent approved"} className="h-3 overflow-hidden rounded-full bg-muted"><View className="h-full rounded-full bg-primary" style={{ width: (percentage ?? 0) + "%" as `${number}%` }} /></View>
        <Hint>{counts.completed + " approved of " + eligible + " due or started occurrences, excluding approved skips. Future occurrences are not counted. A safety pause is not an overdue task."}</Hint>
        <View className="flex-row gap-2"><Metric label="Approved skip rate" value={skippedRate} /><Metric label="Occurrences counted" value={total} /></View>
        {Object.entries(LABELS).map(([k, label]) => <View key={k} className="flex-row items-center justify-between gap-2"><Text className="flex-1 text-body">{label}</Text><Text className="text-h6">{counts[k as Bucket]}</Text></View>)}
      </Card>},
      {id:"penance",title:"Penance & follow-up",content:<Section title="Penance & follow-up">
        <Card><Text className="text-caption text-muted-foreground">Accepted penance rate</Text><Figure value={acceptedRate} size={35} className="text-tertiary" /><Hint>Accepted divided by accepted and outstanding penance. Inactive records are excluded.</Hint></Card>
        <View className="flex-row gap-2"><Metric label="Accepted" value={p.accepted} /><Metric label="Awaiting review" value={p.awaiting} /></View>
        <View className="flex-row gap-2"><Metric label="Open" value={p.open} /><Metric label="Returned" value={p.revise} /></View>
        <Hint>{p.inactive + " inactive/cleared in selected period. "} {role === "Husband" ? "Reciprocal penance verdicts are not supported by the current review contract." : "Only accepted verdicts count as finished."}</Hint>
      </Section>},
      {id:"points",title:"Points & rewards",content:<Section title="Points & rewards">
        <View className="flex-row gap-2"><Metric label="Current balance" value={balance?.points ?? "—"} /><Metric label="Points added" value={result.added} /></View>
        <View className="flex-row gap-2"><Metric label="Points removed" value={result.removed} /><Metric label="Rewards fulfilled" value={result.fulfilled} /></View>
        <View className="flex-row gap-2"><Metric label="Rewards pending" value={result.pending} /><Metric label="Requests pending" value={result.asks} /></View>
        <Hint>{result.declined + " declined reward requests. Reward counts use claim date; penance counts use creation date; points use ledger entry date."}</Hint>
      </Section>}
      ]}/>
    </>}
    <Section title="Manage & history"><MenuGroup>
      <NavigationRow title="Good Girl" subtitle="Demands, submissions and completed history" icon="Sparkles" onPress={() => router.push(R.habits)} />
      <NavigationRow title="Tasks" subtitle="Daily and recurring tasks" icon="ListTodo" onPress={() => router.push(R.tasks)} />
      <NavigationRow title="Good Boy Duties" subtitle="His duties, rewards and points" icon="Gift" onPress={() => router.push(R.favours)} />
      <NavigationRow title="Penance" icon="Gavel" onPress={() => router.push(R.punishments)} />
      <NavigationRow title="Rewards" icon="Gift" onPress={() => router.push(R.rewards)} />
      <NavigationRow title="Needs you" icon="ClipboardCheck" onPress={() => router.push(R.approvals)} />
      <NavigationRow title="Points history" icon="Coins" onPress={() => router.push(to(R.systemLog, { category: "points" }))} />
      <NavigationRow title="Daily reminders" icon="Bell" onPress={() => router.push(R.reminders)} />
      <NavigationRow title="Completed history" icon="Archive" onPress={() => router.push(R.history)} />
    </MenuGroup></Section>
    <Hint>These are record summaries, not a score of either partner’s worth. Agreed skips, boundaries and withdrawal of consent remain respected.</Hint>
    <Action secondary label="Refresh dashboard" disabled={d.refreshing} onPress={() => void d.retry()} />
  </Page>;
}
