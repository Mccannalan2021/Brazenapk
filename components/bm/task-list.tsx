import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Choice, Hint, Loading, Meta, SmallButton, Text } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { wifeTitle } from "~/lib/bm/titles";
import { R, to } from "~/lib/bm/routes";
import { liveBucket, rowDeadline, tierLabel } from "~/lib/bm/demands";
import { DeadlineMeta, deadlineText } from "./countdown";

/** The six filters (contract B4) and their bm_task_list keys. */
const FILTERS = [
  { key: "all", label: "All" },
  { key: "today", label: "Today" },
  { key: "overdue", label: "Overdue" },
  { key: "awaiting_review", label: "Awaiting Review" },
  { key: "upcoming", label: "Upcoming" },
  { key: "completed", label: "Completed" },
];
const BUCKET: Record<string, { label: string; tone?: "success" | "gold" }> = {
  today: { label: "Today" },
  overdue: { label: "Overdue" },
  awaiting_review: { label: "Awaiting review", tone: "gold" },
  upcoming: { label: "Upcoming" },
  completed: { label: "Completed", tone: "success" },
  penance: { label: "Penance owed" },
};
type TaskRow = {
  occurrence_id: string;
  title: string;
  points: number;
  due_at: string;
  deadline: string | null;
  deadline_enabled: boolean;
  state: string;
  outcome?: string | null;
  bucket: string;
  penance: { title: string; tier: string } | null;
  paused: boolean;
};
const FIRST = 6;
const PAGE = 24;

/**
 * His administration of her demands on Good Girl: the six filters,
 * as the server buckets them (deadline switch, extensions and her safeword pause respected).
 * Each row opens the demand itself on Good Girl.
 */
export function HerTaskMenu() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const her = wifeTitle(bm.relationship);
  const [filter, setFilter] = useState("today");
  const [visible, setVisible] = useState(FIRST);
  const poll = usePoll(30000);
  const q = useQuery({
    queryKey: dataKey(uid, rid, "taskList:hers:" + filter),
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: async () =>
      (assertResult(await supabase.rpc("bm_task_list", { scope: "hers", filter })) ??
        []) as unknown as TaskRow[],
  });
  // Demands only (penance attached); her little tasks have their own tab.
  const rows = useMemo(() => (q.data ?? []).filter((t) => !!t.penance && !(t.state === "skipped" && t.outcome === "not_completed")), [q.data]);
  return (
    <View className="gap-3 rounded-3xl border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name="ListTodo" className="h-4 w-4 text-tertiary" />
        <Text accessibilityRole="header" className="flex-1 text-h5">
          {her + "’s demands"}
        </Text>
        <SmallButton
          icon="Plus"
          label="Set one"
          onPress={() => router.push({ pathname: R.editor, params: { kind: "habit" } })}
        />
      </View>
      <Choice
        row
        label="Show"
        choices={FILTERS.map((f) => f.key)}
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setVisible(FIRST);
        }}
        display={(v) => FILTERS.find((f) => f.key === v)?.label ?? v}
      />
      {q.data === undefined ? (
        <Loading
          error={q.error ? String((q.error as Error).message) : ""}
          onRetry={async () => {
            await q.refetch();
          }}
          rows={1}
        />
      ) : rows.length ? (
        <View className="overflow-hidden rounded-2xl border border-border">
          {rows.slice(0, visible).map((t, i) => {
            const bucket = liveBucket(t);
            const b = BUCKET[bucket] ?? { label: bucket };
            return (
              <Pressable
                key={t.occurrence_id}
                accessibilityRole="button"
                accessibilityLabel={t.title + ", " + b.label}
                onPress={() => router.push(to(R.habits, { item: t.occurrence_id }))}
                className={
                  "gap-1.5 px-4 py-3 active:bg-muted web:hover:bg-muted" +
                  (i ? " border-t border-border" : "")
                }
              >
                <View className="flex-row items-center gap-2">
                  <Text className="flex-1 text-h6" numberOfLines={1}>
                    {t.title}
                  </Text>
                  <Text className="text-caption text-tertiary">{"+" + t.points + " pts"}</Text>
                </View>
                <View className="flex-row flex-wrap gap-1.5">
                  <Meta icon="Flag" text={b.label} tone={b.tone} />
                  {bucket === "today" && rowDeadline(t) ? (
                    <DeadlineMeta at={rowDeadline(t)!} />
                  ) : (
                    <Meta
                      icon="Clock"
                      text={rowDeadline(t) ? deadlineText(rowDeadline(t)!) : "Any time"}
                    />
                  )}
                  {!!t.penance && (
                    <Meta icon="Gavel" text={t.penance.title + " · " + tierLabel(t.penance.tier)} />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Hint>Nothing in this list.</Hint>
      )}
      {rows.length > visible && (
        <View className="flex-row">
          <SmallButton icon="ChevronDown" label={"Show " + Math.min(PAGE,rows.length-visible) + " more (" + visible + "/" + rows.length + ")"} onPress={() => setVisible(n=>n+PAGE)} />
        </View>
      )}
      {visible > FIRST && <SmallButton icon="ChevronUp" label="Show fewer" onPress={()=>setVisible(FIRST)} />}
    </View>
  );
}
