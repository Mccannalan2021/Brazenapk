import * as Device from "expo-device";
import {listBudget,usePerformanceMode} from "~/lib/bm/performance-mode";
import React, { useEffect, useMemo, useState } from "react";
import { FlatList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Field,
  BackBar,
  Glow,
  Heading,
  Hint,
  KIND_LABEL,
  Loading,
  Meta,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import type { ReviewStatus } from "./review";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { type SetName, useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import type { Tables } from "~/lib/bm-database";
import { type RewardStream, useHouse } from "~/lib/bm/house";
import { useDesire } from "~/lib/bm/desire";
import { usePetIdentity } from "~/lib/bm/pet";
import type { PenanceState } from "~/lib/bm/submissions";
import { R } from "~/lib/bm/routes";
import { useItemParam } from "~/lib/bm/approvals";
import LucideIcon from "~/lib/icons/LucideIcon";
import { DeadlineMeta } from "./countdown";
import {archiveMatches} from "~/lib/bm/archive-search";

export type AssignmentKind = "habit" | "reward" | "punishment";

export function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA");
}
export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const lower = (when: string) =>
  when.replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());

/** Filter chips, same order on every list (only Rewards differ). Stored values stay internal. */
export const FILTERS = [
  "All",
  "Today",
  "Overdue",
  "Awaiting review",
  "Upcoming",
  "Completed",
  "Inactive",
];
export const REWARD_FILTERS = ["All", "Available", "Claimed", "Inactive"];

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const tone =
    status === "Overdue" || status === "Sent back"
      ? "bg-destructive/15 text-destructive"
      : status === "Today" || status === "Available"
        ? "bg-primary/20 text-secondary-foreground"
        : status === "Awaiting review" || status === "Pending"
          ? "bg-tertiary/15 text-tertiary"
          : status === "Completed"
            ? "bg-success/15 text-success"
            : "bg-muted text-muted-foreground";
  return (
    <View className={"rounded-full px-2.5 py-1 " + tone.split(" ")[0]}>
      <Text className={"text-caption " + tone.split(" ")[1]}>
        {label ?? (status === "Inactive" ? "Archived" : status)}
      </Text>
    </View>
  );
}

/**
 * Where a `?item=<id>` link landed: "one" = showing just that item, "handled" = showing it but it no
 * longer needs anyone, "missing" = unknown/stale id (the normal list shows underneath).
 */
export type FocusState = "one" | "handled" | "missing";

/** The strip above a single linked item, with the way back to the full list. */
export function FocusBar({
  state,
  onClear,
  label = "Just this one",
}: {
  state: FocusState;
  onClear: () => void;
  label?: string;
}) {
  return (
    <View
      className={
        "flex-row items-center gap-3 rounded-2xl border px-4 py-3 " +
        (state === "one" ? "border-tertiary/40 bg-tertiary/10" : "border-border bg-muted")
      }
    >
      <LucideIcon
        name={state === "one" ? "Crosshair" : "CircleCheck"}
        className={"h-4 w-4 " + (state === "one" ? "text-tertiary" : "text-success")}
      />
      <Text className="flex-1 text-caption leading-5 text-foreground">
        {state === "one"
          ? label
          : state === "missing"
            ? "That one isn’t here any more."
            : "That one’s already been handled."}
      </Text>
      <SmallButton
        icon={state === "missing" ? "Check" : "List"}
        label={state === "missing" ? "OK" : "Show everything"}
        accessibilityLabel={state === "missing" ? "Dismiss" : "Show everything"}
        onPress={onClear}
      />
    </View>
  );
}

/** One card on a Good Girl / Rewards / Penance list. */
export type Row = {
  id: string;
  title: string;
  description: string;
  active: boolean;
  assigned_to: string | null;
  due?: string;
  completed?: string | null;
  points?: number;
  frequency?: string;
  habit?: Tables<"bm_habits">;
  occurrence?: Tables<"bm_habit_occurrences">;
  /** Penance rows: the demand occurrence it came from (switched couples). */
  source_occurrence?: string | null;
  status: string;
  cost?: number;
  availability_limit?: number | null;
  available?: boolean;
  pending?: boolean;
  /** He has put this reward on hold: no claims until he unlocks it. */
  locked?: boolean;
  /** "points" or "tokens" (her Pet Tokens, switched couples' pet care). */
  currency?: string;
  proofPath?: string | null;
  proofType?: string | null;
  review?: ReviewStatus;
  feedback?: string | null;
  stream?: RewardStream;
  penance?: PenanceState;
  penanceFeedback?: string;
};

/** An archived item's own card; its done and awaiting-review history still shows normally. */
export const isArchived = (r: Row) =>
  !r.active &&
  r.status !== "Awaiting review" &&
  r.status !== "Completed" &&
  r.status !== "Sent back";

/** Good Girl / Penance: whatever needs the viewer's action comes first. */
export function taskRank(r: Row, husband: boolean) {
  if (!r.active && r.status !== "Awaiting review" && r.status !== "Sent back") return 9;
  const order = husband
    ? ["Awaiting review", "Overdue", "Today", "Sent back"]
    : ["Sent back", "Overdue", "Today", "Awaiting review"];
  const i = order.indexOf(r.status);
  return i === -1 ? (r.status === "Completed" ? 8 : 5) : i;
}

/** Good Girl / Penance filter match (the "All" and "Archived" filters are handled by the caller). */
export function taskMatches(r: Row, filter: string, today: string) {
  return filter === "Completed" || filter === "Awaiting review"
    ? r.status === filter
    : r.active &&
        (filter === "Today"
          ? !!r.due && day(r.due) === today && r.status !== "Completed"
          : r.status === filter);
}

const TABLE = { habit: "bm_habits", reward: "bm_rewards", punishment: "bm_punishments" } as const;
/** The data set each list reads its items from. */
export const KIND_SET: Record<AssignmentKind, SetName> = {
  habit: "tasks",
  reward: "rewards",
  punishment: "penance",
};

/** State, filtering and Archive/Delete shared by the three assignment lists. */
export function useAssignmentList(kind: AssignmentKind) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const { house, save: saveHouse, loaded: houseLoaded } = useHouse();
  const removed = new Set(house.removed);
  const desire = useDesire();
  const [filter, setFilter] = useState("All");
  // Links from the Lair and the inbox can open a list already filtered (e.g. Awaiting review).
  const params = useLocalSearchParams<{ filter?: string }>();
  useEffect(() => {
    if (params.filter) setFilter(params.filter);
  }, [params.filter]);
  // `?item=<id>` (from Needs you / the inbox) shows just that one item until cleared.
  const { item, browsing, clear: clearItem } = useItemParam();
  const a = useAction();
  // Pull-to-refresh shows its own spinner only, not the quiet 30-second background refresh.
  const pull = useAction();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const husband = bm.relationship?.role === "husband";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const rid = bm.relationship?.relationship_id ?? "";
  const pet = usePetIdentity();
  const petName = desire.ready && pet.name ? pet.name : "";
  const now = new Date();
  const today = day(now.toISOString());
  const status = (due: string, completed?: string | null) =>
    completed
      ? "Completed"
      : day(due) > today
        ? "Upcoming"
        : new Date(due) < now
          ? "Overdue"
          : "Today";
  const table = TABLE[kind];
  /** Archived cards only appear under the Archived filter, which only he has; then sorted. */
  function shown(
    rows: Row[],
    matches: (r: Row) => boolean,
    rank: (r: Row) => number,
    first: (x: Row, y: Row) => number = () => 0,
  ) {
    return rows
      .filter((r) => (husband && filter === "Inactive" ? isArchived(r) : !isArchived(r)))
      .filter((r) => filter === "All" || filter === "Inactive" || matches(r))
      .sort((x, y) => first(x, y) || rank(x) - rank(y) || (x.due || "").localeCompare(y.due || ""));
  }
  const itemId = (r: Row) => r.habit?.id || r.id;
  /**
   * Delete = archive + hide for good. Rows stay in the database (RLS has no delete), so the
   * points ledger, claims and diary keep their history. `check` throws when it's blocked.
   */
  async function remove(r: Row, check: (id: string) => void) {
    setConfirmDelete(null);
    const id = itemId(r);
    check(id);
    if (r.active || r.habit?.active)
      assertResult(
        await supabase.from(table).update({ active: false }).eq("id", id).select().single(),
      );
    await saveHouse((h) => ({ ...h, removed: [...h.removed.filter((x) => x !== id), id] }));
    await invalidate(KIND_SET[kind], "needs");
    a.setMessage("Deleted “" + r.title + "”. Points history stays as it was.");
  }
  async function toggleActive(r: Row) {
    setConfirmDelete(null);
    const id = r.habit?.id || r.id;
    assertResult(
      await supabase.from(table).update({ active: !r.active }).eq("id", id).select().single(),
    );
    await invalidate(KIND_SET[kind], "needs");
    a.setMessage(
      r.active
        ? "Archived “" + r.title + "”. It’s under Archived if you want it back."
        : "Restored “" + r.title + "”.",
    );
  }
  /**
   * Narrow a screen's full row list to the linked item. `isActionable` says whether it still
   * needs someone; otherwise the bar says it's been handled. Returns null when there's no link.
   */
  function focus(all: Row[], match: (r: Row) => boolean, isActionable: (r: Row) => boolean) {
    if (!item) return null;
    const hit = all.find(match);
    if (!hit) return { rows: null, state: "missing" as FocusState };
    // From the Diary it's just a look at the card, never "already handled".
    return {
      rows: [hit],
      state: (browsing || isActionable(hit) ? "one" : "handled") as FocusState,
    };
  }
  return {
    kind,
    bm,
    /** House settings (deleted items, difficulty, streams) have arrived. */
    houseLoaded,
    item,
    clearItem,
    focus,
    house,
    removed,
    filter,
    setFilter,
    a,
    pull,
    confirmDelete,
    setConfirmDelete,
    husband,
    his,
    her,
    rid,
    petName,
    now,
    today,
    status,
    shown,
    itemId,
    remove,
    toggleActive,
    invalidate,
    many: KIND_LABEL[kind].many,
    one: KIND_LABEL[kind].one,
  };
}

export type AssignmentList = ReturnType<typeof useAssignmentList>;

/** Status pill plus the when/repeat chips every card shows; kind-specific chips follow. */
export function CardMeta({
  r,
  pill,
  label,
  timer,
  children,
}: {
  r: Row;
  pill: string;
  label?: string;
  /** `r.due` is a running task deadline: count down to it on its last day. */
  timer?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <StatusPill status={pill} label={label} />
      {!!r.due && !r.completed && (timer ? <DeadlineMeta at={r.due} /> : <Meta icon="Clock" text={formatWhen(r.due)} />)}
      {!!r.completed && <Meta icon="Check" text={"Done " + lower(formatWhen(r.completed))} />}
      {!!r.frequency && <Meta icon="Repeat" text={cap(r.frequency)} />}
      {children}
    </View>
  );
}

/** His Edit · Archive/Restore · Delete row (Delete needs a second tap). */
export function OwnerButtons({
  list,
  r,
  onRemove,
}: {
  list: AssignmentList;
  r: Row;
  onRemove: () => Promise<void>;
}) {
  const { a, confirmDelete, setConfirmDelete, itemId, kind } = list;
  return (
    <View className="flex-row flex-wrap gap-2">
      <SmallButton
        icon="Pencil"
        label="Edit"
        accessibilityLabel={"Edit " + r.title}
        onPress={() =>
          router.push({ pathname: R.editor, params: { kind, id: r.habit?.id || r.id } })
        }
      />
      <SmallButton
        icon={r.active ? "Archive" : "ArchiveRestore"}
        label={r.active ? "Archive" : "Restore"}
        accessibilityLabel={(r.active ? "Archive: " : "Restore: ") + r.title}
        disabled={a.busy}
        onPress={() => void a.run(() => list.toggleActive(r))}
      />
      <SmallButton
        danger
        icon="Trash2"
        label={confirmDelete === itemId(r) ? "Tap again to delete" : "Delete"}
        accessibilityLabel={"Delete: " + r.title}
        disabled={a.busy}
        onPress={() =>
          confirmDelete === itemId(r) ? void a.run(onRemove) : setConfirmDelete(itemId(r))
        }
      />
    </View>
  );
}

/** The list screen: heading, kind-specific header blocks, New button, filters and cards. */
export function AssignmentListScreen({
  list,
  status,
  rows,
  subtitle,
  header,
  filters,
  emptyTitle,
  renderItem,
  after,
  focus,
  title,
  newLabel,
  newParams,
}: {
  /** Overrides the kind's display name as the heading (e.g. "Tasks"). */
  title?: string;
  /** Overrides the "New <one>" button label and adds editor params (e.g. a prefill). */
  newLabel?: string;
  newParams?: Record<string, string>;
  list: AssignmentList;
  /** The screen's data: until it's `ready`, only the heading and the loading state show. */
  status: { ready: boolean; error: string; retry: () => Promise<void> };
  rows: Row[];
  /** Set when a `?item=` link is open (see useAssignmentList().focus). */
  focus?: FocusState | null;
  subtitle: string;
  header?: React.ReactNode;
  filters: string[];
  /** Shown under the "All" filter when there's nothing. */
  emptyTitle: string;
  renderItem: (r: Row, index: number) => React.ReactElement;
  after?: React.ReactNode;
}) {
  const { bm, a, pull, husband, his, filter, setFilter, kind, many, one } = list;
  const ready = status.ready;
  const budget=listBudget(usePerformanceMode(),Device.totalMemory);
  const canSearch=filter==="Inactive"||filter==="Completed"||filter==="Claimed";
  const searchScope=JSON.stringify([bm.session?.user.id,list.rid,kind,filter]);
  const [search,setSearch]=useState({scope:"",value:""});
  const term=canSearch&&!focus&&search.scope===searchScope?search.value:"";
  const visibleRows=useMemo(()=>term.trim()?rows.filter(r=>archiveMatches(term,r.title,r.description,r.feedback,r.penanceFeedback)):rows,[rows,term]);
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        {...budget}
        data={ready ? visibleRows : []}
        keyExtractor={(r) => r.id}
        showsVerticalScrollIndicator={false}
        contentContainerClassName="px-5 pt-6 pb-12 gap-4 w-full max-w-2xl self-center"
        onRefresh={() => void pull.run(() => bm.refresh())}
        refreshing={pull.busy}
        ListHeaderComponent={
          <View className="gap-4 mb-2">
            <Heading title={title ?? many} subtitle={subtitle} />
            {ready && !!focus && <FocusBar state={focus} onClear={list.clearItem} />}
            {/* A single linked item stands alone: no header blocks, New button or filters. */}
            {ready && focus !== "one" && focus !== "handled" && (
              <>
                {header}
                {husband && (
                  <Action
                    label={newLabel ?? "New " + one}
                    icon="Plus"
                    onPress={() =>
                      router.push({ pathname: R.editor, params: { kind, ...(newParams ?? {}) } })
                    }
                  />
                )}
                <Choice
                  label="Show"
                  choices={filters.filter((f) => husband || f !== "Inactive")}
                  value={filter}
                  onChange={setFilter}
                  display={(v) =>
                    v === "Inactive"
                      ? "Archived"
                      : v === "Awaiting review" && !husband
                        ? "Awaiting his word"
                        : v
                  }
                />
                {canSearch&&<Field label="Search archive" value={term} onChange={value=>setSearch({scope:searchScope,value})} placeholder="Title, details or feedback" maxLength={100}/>}
              </>
            )}
            {ready && <ErrorBox message={status.error || bm.error || a.error} />}
            {!!a.message && <Hint>{a.message}</Hint>}
          </View>
        }
        ListEmptyComponent={
          !ready ? (
            <Loading error={status.error} onRetry={status.retry} />
          ) : (
          <Card>
            <Text className="text-h3">
              {term.trim() ? "No matching entries." : filter === "Inactive"
                ? "Nothing archived."
                : filter !== "All"
                  ? "Nothing here."
                  : emptyTitle}
            </Text>
            <Hint>
              {term.trim() ? "Try another search." : filter === "Inactive"
                ? "Archive something to tuck it away here. Deleted items don’t come back."
                : filter !== "All"
                  ? "Try another filter."
                  : husband
                    ? "Create your first " + one + " and set the tone."
                    : "Nothing assigned yet. Enjoy the calm before " + his + " gets ideas."}
            </Hint>
          </Card>
          )
        }
        renderItem={({ item, index }) => renderItem(item, index)}
      />
      {after}
    </SafeAreaView>
  );
}
