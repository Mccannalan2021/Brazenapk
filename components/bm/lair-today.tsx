import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Action,
  ErrorBox,
  Hint,
  Loading,
  MenuGroup,
  Meta,
  Section,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R, to } from "~/lib/bm/routes";
import { liveBucket, rowDeadline, tierLabel } from "~/lib/bm/demands";
import { DeadlineMeta, deadlineText } from "./countdown";
import { actorName, describeEvent, isNoteEvent, tidyActivity } from "./diary";

/** One row of rpc('bm_task_list') (contract B4). */
type TaskRow = {
  occurrence_id: string;
  habit_id: string;
  title: string;
  points: number;
  due_at: string;
  deadline: string | null;
  deadline_enabled: boolean;
  bucket: string;
  penance: { title: string; tier: string } | null;
};
/** What "today" means on the Lair: due today, overdue, or a penance she owes. */
const TODAY = new Set(["overdue", "today", "penance"]);
const BUCKET: Record<string, string> = { overdue: "Overdue", today: "Today", penance: "Penance owed" };

/** Sorts by his Today order (bm_flow_status().today_order holds habit ids); unlisted ones keep server order. */
function ordered(rows: TaskRow[], order: string[]) {
  const ranks = new Map<string, number>();
  order.forEach((id, i) => {
    if (!ranks.has(id)) ranks.set(id, i);
  });
  const rank = (t: TaskRow) => ranks.get(t.habit_id) ?? ranks.get(t.occurrence_id) ?? order.length;
  return rows
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t);
}

let tryLairFilterAfter = 0;

async function readTodayDemands(scope: "hers" | "mine") {
  if (Date.now() >= tryLairFilterAfter) {
    const result = await supabase.rpc("bm_task_list", { scope, filter: "lair" });
    if (result.error?.code !== "22023" || result.error.message !== "Unknown list") {
      return (assertResult(result) ?? []) as unknown as TaskRow[];
    }
    // Older backends use the same bucket rules through the general task list.
    tryLairFilterAfter = Date.now() + 10 * 60_000;
  }
  return (assertResult(await supabase.rpc("bm_task_list", { scope, filter: "all" })) ??
    []) as unknown as TaskRow[];
}

/**
 * His demands for today on the Lair (contracts B3/B7), in his order. Her Lair shows her own
 * list; his shows hers with the control to set that order.
 */
export function TodayDemands() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const husband = bm.relationship?.role === "husband";
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const flow = useData("flow");
  const [sorting, setSorting] = useState(false);
  const scope = husband ? "hers" : "mine";
  const poll = usePoll(60_000);
  const q = useQuery({
    queryKey: [...dataKey(uid, rid, "lairTaskList"), scope],
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: () => readTodayDemands(scope),
  });
  // Demands only: her little tasks live on the Tasks tab, never under "demands today".
  const rows = ordered(
    (q.data ?? []).filter((t) => TODAY.has(t.bucket) && !!t.penance),
    flow.flow?.todayOrder ?? [],
  );
  return (
    <Section
      title={husband ? her + "’s demands today" : his + "’s demands for today"}
      action={{ label: "See all", onPress: () => router.push(to(R.habits, { filter: "Today" })) }}
    >
      {q.data === undefined || !flow.ready ? (
        <Loading
          error={q.error ? (q.error as Error).message : flow.error}
          onRetry={async () => {
            await Promise.all([q.refetch(), flow.retry()]);
          }}
          rows={1}
        />
      ) : rows.length ? (
        <MenuGroup>
          {rows.map((t, i) => (
            <Pressable
              key={t.occurrence_id}
              accessibilityRole="button"
              accessibilityLabel={t.title + ", " + (BUCKET[liveBucket(t)] ?? t.bucket)}
              onPress={() => router.push(to(R.habits, { item: t.occurrence_id }))}
              className={
                "gap-1.5 px-4 py-3 active:bg-muted web:hover:bg-muted" +
                (i ? " border-t border-border" : "")
              }
            >
              <View className="flex-row items-center gap-2">
                <Text className="w-5 text-caption text-muted-foreground">{i + 1 + "."}</Text>
                <Text className="flex-1 text-h6" numberOfLines={1}>
                  {t.title}
                </Text>
                <Text className="text-caption text-tertiary">{"+" + t.points + " pts"}</Text>
              </View>
              <View className="flex-row flex-wrap gap-1.5 pl-7">
                <Meta icon="Flag" text={BUCKET[liveBucket(t)] ?? t.bucket} />
                {liveBucket(t) === "today" && rowDeadline(t) ? (
                  <DeadlineMeta at={rowDeadline(t)!} />
                ) : (
                  <Meta
                    icon="Clock"
                    text={rowDeadline(t) ? deadlineText(rowDeadline(t)!) : "Any time today"}
                  />
                )}
                {!!t.penance && (
                  <Meta icon="Gavel" text={t.penance.title + " · " + tierLabel(t.penance.tier)} />
                )}
              </View>
            </Pressable>
          ))}
        </MenuGroup>
      ) : (
        <Hint>
          {husband
            ? her + " has nothing owed today. Set her something to earn."
            : "Nothing from " + his + " for today. Enjoy it while it lasts."}
        </Hint>
      )}
      {husband && rows.length > 1 && (
        <View className="flex-row">
          <SmallButton icon="ArrowDownUp" label={"Set " + her + "’s order"} onPress={() => setSorting(true)} />
        </View>
      )}
      {husband && sorting && (
        <OrderSheet rows={rows} onClose={() => setSorting(false)} her={her} />
      )}
    </Section>
  );
}

/** His Today order (bm_today_order_set, his only): move her demands up or down, then save. */
function OrderSheet({ rows, onClose, her }: { rows: TaskRow[]; onClose: () => void; her: string }) {
  const [list, setList] = useState(rows);
  const a = useAction();
  const invalidate = useInvalidate();
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };
  return (
    <Sheet open onClose={onClose} eyebrow="Your order" title={"What " + her + " does first"}>
      <View className="gap-4">
        <Hint>She sees her demands in exactly this order on her Lair.</Hint>
        <MenuGroup>
          {list.map((t, i) => (
            <View
              key={t.occurrence_id}
              className={"flex-row items-center gap-2 px-4 py-2.5" + (i ? " border-t border-border" : "")}
            >
              <Text className="w-5 text-caption text-muted-foreground">{i + 1 + "."}</Text>
              <Text className="flex-1 text-body" numberOfLines={1}>
                {t.title}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Move " + t.title + " up"}
                disabled={i === 0}
                onPress={() => move(i, -1)}
                className={"h-9 w-9 items-center justify-center rounded-full active:bg-muted" + (i === 0 ? " opacity-30" : "")}
              >
                <LucideIcon name="ChevronUp" className="h-5 w-5 text-foreground" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Move " + t.title + " down"}
                disabled={i === list.length - 1}
                onPress={() => move(i, 1)}
                className={
                  "h-9 w-9 items-center justify-center rounded-full active:bg-muted" +
                  (i === list.length - 1 ? " opacity-30" : "")
                }
              >
                <LucideIcon name="ChevronDown" className="h-5 w-5 text-foreground" />
              </Pressable>
            </View>
          ))}
        </MenuGroup>
        <ErrorBox message={a.error} />
        <Action
          label={a.busy ? "Saving…" : "Save the order"}
          disabled={a.busy}
          onPress={() =>
            void a.run(async () => {
              assertResult(
                await supabase.rpc("bm_today_order_set", {
                  item_ids: Array.from(new Set(list.map((t) => t.habit_id))),
                }),
              );
              await invalidate("flow");
              onClose();
            })
          }
        />
        <Action label="Cancel" secondary onPress={onClose} />
      </View>
    </Sheet>
  );
}

/** His Lair: what she did most recently (her activity, newest first; contract B7 "her latest reports"). */
export function HerLatest() {
  const bm = useBM();
  const d = useData("activity");
  const her = wifeTitle(bm.relationship);
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const activity = d.activity.filter((e) => e.actor_id === wifeId);
  const records = useData(...(activity.some(isNoteEvent) ? ["records" as const] : []));
  if (!d.ready || !records.ready)
    return <Loading error={d.error || records.error} onRetry={async () => {
      await Promise.all([d.retry(), records.retry()]);
    }} rows={1} />;
  const notes = records.notes ?? [];
  const events = tidyActivity(activity, notes).slice(0, 4);
  return (
    <Section
      title={her + "’s latest"}
      action={{ label: "See all", onPress: () => router.push(R.history) }}
    >
      <MenuGroup>
        {events.length ? (
          events.map((event) => {
            const payload =
              event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
                ? event.payload
                : {};
            const e = describeEvent(event, typeof payload.title === "string" ? payload.title : "", notes);
            return (
              <View key={event.id} className="flex-row items-center gap-3 px-4 py-3">
                <LucideIcon name={e.icon} className="h-4 w-4 text-secondary-foreground" />
                <View className="flex-1 gap-0.5">
                  <Text className="text-h6" numberOfLines={1}>
                    {e.title ? e.label + ": " + e.title : e.label}
                  </Text>
                  <Text className="text-caption text-muted-foreground">
                    {actorName(bm.relationship, event.actor_id, bm.session?.user.id) + " · " + formatWhen(event.created_at)}
                  </Text>
                </View>
              </View>
            );
          })
        ) : (
          <View className="p-4">
            <Hint>{her + " hasn’t reported anything yet."}</Hint>
          </View>
        )}
      </MenuGroup>
    </Section>
  );
}
