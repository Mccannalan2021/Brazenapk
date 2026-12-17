import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Action, Card, Choice, ErrorBox, Eyebrow, Figure, Heading, Text, formatWhen } from "./ui";
import { FeedList, TimelineRow } from "./feed-parts";
import { PointsLedger } from "./points";
import { useLocalSearchParams } from "expo-router";
import type { IconName } from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";

/** The system log's categories (contract B6), exactly these. */
const CATEGORIES = [
  { key: "all", label: "All", icon: "ScrollText" },
  { key: "good_girl", label: "Good Girl", icon: "Sparkles" },
  { key: "penance", label: "Penance", icon: "Gavel" },
  { key: "tasks", label: "Tasks", icon: "ListTodo" },
  { key: "rewards", label: "Rewards", icon: "Gift" },
  { key: "points", label: "Points", icon: "Coins" },
  { key: "reminders", label: "Reminders", icon: "ListChecks" },
  { key: "pet_tokens", label: "Pet Tokens", icon: "PawPrint" },
] as const satisfies readonly { key: string; label: string; icon: IconName }[];
type LogRow = {
  category: string;
  at: string;
  event: string;
  actor_role: string | null;
  title: string;
  detail: Record<string, unknown> | null;
  item_type?: string | null;
  item_id?: string | null;
};
const PAGE = 50;
/** What each server event reads as here; anything new falls back to tidied words. */
const EVENT_LABEL: Record<string, string> = {
  habit_created: "Demand set",
  habit_assigned: "Demand given",
  habit_updated: "Demand changed",
  habit_submitted: "Sent to be judged",
  habit_completed: "Done as told",
  habit_approved: "Approved",
  habit_returned: "Sent back",
  demand_not_completed: "Not completed — penance owed",
  demand_failed: "Demand failed",
  punishment_created: "Penance set",
  punishment_assigned: "Penance given",
  punishment_updated: "Penance changed",
  punishment_completed: "Penance paid",
  reward_created: "Reward on offer",
  reward_assigned: "Reward offered",
  reward_updated: "Reward changed",
  reward_requested: "Reward asked for",
  reward_proposed: "New reward requested",
  reward_proposal_countered: "Reward request changed",
  reward_proposal_declined: "Reward request declined",
  reward_proposal_withdrawn: "Reward request withdrawn",
  reward_approved: "Reward approved",
  reward_declined: "Reward declined",
  reward_claimed: "Reward claimed",
  reward_redeemed: "Reward redeemed",
  reward_timer_started: "Reward timer started",
  reward_timer_warning: "Reward timer nearly up",
  reward_grace_warning: "Last hour of grace",
  reward_refunded: "Reward refunded",
  reward_expired: "Reward expired · full penance",
  reward_done: "Reward marked done",
  reward_completed: "Reward complete",
  reward_fulfilled: "Reward delivered",
  points_earned: "Points earned",
  points_spent: "Points spent",
  points_adjusted: "Points nudged by hand",
  tokens_earned: "Pet Tokens earned",
  tokens_spent: "Pet Tokens spent",
  pet_settings_changed: "Pet logic tuned",
  petition_asked: "Petition made",
  petition_decided: "Petition answered",
  focus_set: "Focus pinned",
  safeword_pause: "Safeword — everything paused",
  safeword_lifted: "Pause lifted",
  check_in_shared: "Check In shared",
  limits_updated: "Limits updated",
  position_match: "A position you both want",
  album_media_added: "Photo added to an album",
  note_created: "Love note added",
  note_updated: "Love note updated",
  journal_entry_added: "Fantasy added",
  journal_note_added: "Fantasy note added",
  journal_recap_added: "Recap written",
  journal_recap_approved: "Recap approved",
  journal_recap_returned: "Recap sent back",
  developer_on: "Developer box opened",
  developer_off: "Developer box closed",
  engine_upgraded: "Moved to the new Scott.AI",
  relationship_created: "Your story began",
  partner_joined: "You two are linked",
};
/** "habit_completed" → "Done as told"; unknown events read as plain words, house names kept. */
const human = (e: string) => {
  if (EVENT_LABEL[e]) return EVENT_LABEL[e];
  const t = e
    .replace(/_/g, " ")
    .replace(/\bhabit\b/, "demand")
    .replace(/\bpunishment\b/, "penance")
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Her obedience record (display only): what his demands came to. */
export function ObedienceCard() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const her = wifeTitle(bm.relationship);
  const poll = usePoll(60000);
  const q = useQuery({
    queryKey: dataKey(uid, rid, "obedience"),
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: async () =>
      (assertResult(await supabase.rpc("bm_obedience_record")) ?? {}) as Record<string, number>,
  });
  if (!q.data) return null;
  const r = q.data;
  const stats: [string, number][] = [
    ["Done as told", r.demands_done ?? 0],
    ["On time", r.demands_done_on_time ?? 0],
    ["Not completed", r.demands_not_completed ?? 0],
    ["Penances served", r.penances_served ?? 0],
    ["Forgiven", r.penances_forgiven ?? 0],
  ];
  return (
    <Card glow>
      <Eyebrow>{her + "’s obedience"}</Eyebrow>
      <View className="flex-row items-baseline gap-2">
        <Figure value={r.current_streak ?? 0} size={36} className="text-secondary-foreground" />
        <Text className="text-h6 text-secondary-foreground">in a row, done as told</Text>
      </View>
      <View className="flex-row flex-wrap gap-x-5 gap-y-2">
        {stats.map(([label, n]) => (
          <View key={label} className="gap-0.5">
            <Figure value={n} size={18} />
            <Text className="text-caption text-muted-foreground">{label}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** /system-log: everything the app recorded, by category, newest first. */
export function SystemLogScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const role = bm.relationship?.role;
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const params = useLocalSearchParams<{ category?: string }>();
  const [category, setCategory] = useState(() =>
    CATEGORIES.some((c) => c.key === params.category) ? (params.category as string) : "all",
  );
  const [older, setOlder] = useState<LogRow[]>([]);
  const [more, setMore] = useState(true);
  const [pageError, setPageError] = useState("");
  const gen = useRef(0);
  useEffect(() => {
    gen.current++;
    setOlder([]);
    setMore(true);
  }, [category]);
  const page = async (before: string | null) =>
    (assertResult(
      await supabase.rpc("bm_system_log", {
        category,
        before: before ?? undefined,
        max_rows: PAGE,
      }),
    ) ?? []) as unknown as LogRow[];
  const poll = usePoll(30000);
  const q = useQuery({
    queryKey: dataKey(uid, rid, "systemLog:" + category),
    // Points is the ledger itself (PointsLedger), with balances and his bonus/correction.
    enabled: !!uid && !!rid && category !== "points",
    // Once older pages are loaded, a refresh would shift the first page and lose rows between them.
    refetchInterval: older.length ? false : poll,
    queryFn: () => page(null),
  });
  const rowKey = (r: LogRow) => r.at + r.event + r.title + (r.item_id ?? "");
  const rows = (() => {
    const seen = new Set<string>();
    return [...(q.data ?? []), ...older].filter((r) => !seen.has(rowKey(r)) && !!seen.add(rowKey(r)));
  })();
  const top = (
    <View className="gap-4">
      <Heading
        eyebrow="Us · Together"
        title="System log"
        subtitle="Every order, verdict, point and token, in the order it happened."
      />
      <ObedienceCard />
    </View>
  );
  const who = (r: LogRow) =>
    r.actor_role === role ? "You" : r.actor_role === "wife" ? her : r.actor_role === "husband" ? his : "";
  const chips = (
    <Choice
      row
      label="Category"
      choices={CATEGORIES.map((c) => c.key)}
      value={category}
      onChange={setCategory}
      display={(v) => CATEGORIES.find((c) => c.key === v)?.label ?? v}
    />
  );
  if (category === "points")
    return (
      <PointsLedger
        top={
          <>
            {top}
            {chips}
          </>
        }
      />
    );
  const amount = (r: LogRow) => {
    const a = r.detail?.amount;
    return typeof a === "number" ? (a > 0 ? "+" : "") + a : "";
  };
  return (
    <FeedList<LogRow>
      status={{
        ready: q.data !== undefined,
        error: q.error ? (q.error as Error).message : "",
        retry: async () => {
          await q.refetch();
        },
      }}
      loadingHeader={top}
      data={rows}
      keyExtractor={rowKey}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
      contentContainerClassName="pt-6 px-5 pb-12 w-full max-w-2xl self-center gap-2"
      header={
        <>
          {top}
          {chips}
          <ErrorBox message={pageError} />
        </>
      }
      empty="Nothing logged here yet."
      footer={
        more && rows.length >= PAGE ? (
          <Action
            label="Older"
            secondary
            onPress={() =>
              void (async () => {
                const g = gen.current;
                try {
                  const next = await page(rows[rows.length - 1]?.at ?? null);
                  if (g !== gen.current) return;
                  setOlder((p) => [...p, ...next]);
                  setMore(next.length === PAGE);
                } catch (e) {
                  setPageError(e instanceof Error ? e.message : "Couldn’t load older entries.");
                }
              })()
            }
          />
        ) : null
      }
      renderItem={({ item }) => (
        <TimelineRow
          icon={CATEGORIES.find((c) => c.key === item.category)?.icon ?? "ScrollText"}
          title={item.title || human(item.event)}
          subtitle={[item.title ? human(item.event) : "", who(item), formatWhen(item.at)]
            .filter(Boolean)
            .join(" · ")}
          trailing={
            amount(item) ? (
              <Text className="text-h6 text-tertiary" style={{ fontVariant: ["tabular-nums"] }}>
                {amount(item)}
              </Text>
            ) : undefined
          }
        />
      )}
    />
  );
}
