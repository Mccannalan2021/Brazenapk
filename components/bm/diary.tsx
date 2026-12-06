import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Action,
  Choice,
  ErrorBox,
  Heading,
  Hint,
  Figure,
  Text,
  formatWhen,
  useAction,
  formatDay,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useBM, memberName } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { assertResult, supabase } from "~/lib/bm/client";
import type { Tables } from "~/lib/bm-database";
import { journalData } from "~/lib/bm/journal";
import { calendarData } from "~/lib/bm/calendar";
import { alertData } from "~/lib/bm/alerts";
import { permissionData } from "~/lib/bm/permission";
import { isStructuredNote, noteType } from "~/lib/bm/notes";
import { UNLOCK_NOTE, unlockData } from "~/lib/bm/positions";
import { CalendarScreen } from "./calendar";
import { JournalScreen } from "./journal";
import { FantasyScreen } from "./fantasy";
import { FeedList, TimelineRow } from "./feed-parts";
import { R, type RoutePath, inboxRoute, to } from "~/lib/bm/routes";
import type { Href } from "expo-router";
import { RawEntriesSection } from "./raw-entries";
import { NotifyLog, QuestionsLog } from "./diary-logs";
import { isDemand } from "~/lib/bm/demands";

/** Diary filter chips → bm_activity.item_type (Good Girl and Tasks are both `habit`). */
const FILTER_TYPE: Record<string, string> = {
  Habits: "habit",
  Tasks: "habit",
  Rewards: "reward",
  Punishments: "punishment",
  Points: "points",
};
/** The Entries filters, in the owners' order; Notify, Questions and Permissions are their own logs. */
const FILTERS = [
  "All Activity",
  "Habits",
  "Punishments",
  "Tasks",
  "Rewards",
  "Points",
  "Notify",
  "Questions",
  "Permissions",
];
const FILTER_LABEL: Record<string, string> = {
  "All Activity": "Everything",
  Habits: "Good Girl",
  Punishments: "Penance",
};
/** A failed demand is where its penance is set, so the Penance log shows it too. */
const PENANCE_EVENTS = ["demand_failed"];
/** A little task (not a demand). Rows carry `payload.kind` as it was when written (backend 20261024215046); older or
 * copied rows without it fall back to the habit as it is now. */
function isLittleRow(a: Tables<"bm_activity">, little: Set<string>) {
  const kind = payloadOf(a).kind;
  if (kind === "task") return true;
  if (kind === "demand") return false;
  return !!a.item_id && little.has(a.item_id);
}
function inFilter(a: Tables<"bm_activity">, filter: string, little: Set<string>) {
  if (filter === "All Activity") return true;
  if (filter === "Punishments")
    return a.item_type === "punishment" || PENANCE_EVENTS.includes(a.event_type);
  if (a.item_type !== FILTER_TYPE[filter]) return false;
  if (filter === "Tasks") return isLittleRow(a, little);
  if (filter === "Habits") return !isLittleRow(a, little);
  return true;
}

/** How many activity rows the provider preloads (see lib/bm/provider.tsx). */
const ACTIVITY_PREVIEW = 30;

/** The Diary's four sections, driven by `/history?section=…` (Entries is the default). */
const SECTIONS = [
  { key: "entries", label: "Entries", icon: "ScrollText" },
  { key: "experiences", label: "Experiences", icon: "BookHeart" },
  { key: "fantasies", label: "Fantasies", icon: "Feather" },
  { key: "calendar", label: "Calendar", icon: "CalendarHeart" },
  { key: "raw", label: "Raw", icon: "Library" },
] as const satisfies readonly { key: string; label: string; icon: IconName }[];
export type DiarySection = (typeof SECTIONS)[number]["key"];
const isSection = (x: unknown): x is DiarySection => SECTIONS.some((s) => s.key === x);

/**
 * Switch sections in place: the tab stays /history and the URL keeps a deep-linkable `section`.
 * One-shot params from the old section (`add`, `tab`) are dropped unless passed again.
 */
function goToSection(section: DiarySection, extra: { add?: string; tab?: string } = {}) {
  router.setParams({
    section: section === "entries" ? undefined : section,
    add: extra.add,
    tab: extra.tab,
  });
}

/**
 * The Diary tab, the home of the couple's story: Entries (the activity timeline), Experiences,
 * Fantasies and the shared Calendar. Each section renders its own screen with the Diary's title
 * and section switcher as the first thing in its scroll content.
 */
export function DiaryScreen() {
  const params = useLocalSearchParams<{ section?: string }>();
  const section: DiarySection = isSection(params.section) ? params.section : "entries";
  const top = (
    <View className="gap-4">
      <Heading title="The diary" />
      <SectionSwitcher value={section} />
    </View>
  );
  if (section === "raw")
    return <RawEntriesSection top={top} onAdd={() => goToSection("calendar", { add: "today" })} />;
  if (section === "experiences") return <JournalScreen header={top} />;
  if (section === "fantasies") return <FantasyScreen header={top} />;
  if (section === "calendar") return <CalendarScreen header={top} />;
  return <EntriesSection top={top} />;
}

/** Compact four-way switcher at the top of the Diary (same look as the Us tab's segments). */
function SectionSwitcher({ value }: { value: DiarySection }) {
  return (
    <View
      accessibilityRole="tablist"
      className="flex-row gap-1 rounded-full border border-border bg-card p-1"
    >
      {SECTIONS.map((s) => {
        const on = s.key === value;
        return (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityLabel={s.label}
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (!on) goToSection(s.key);
            }}
            className={
              "min-h-11 flex-1 items-center justify-center gap-0.5 rounded-full px-1 py-1.5 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
              (on ? "bg-primary" : "active:bg-muted web:hover:bg-muted")
            }
          >
            <LucideIcon
              name={s.icon}
              className={"h-4 w-4 " + (on ? "text-primary-foreground" : "text-tertiary")}
            />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              className={
                "text-center text-caption font-medium " +
                (on ? "text-primary-foreground" : "text-foreground")
              }
            >
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Entries: the couple's activity, newest first, with filters and older pages on demand. */
function EntriesSection({ top }: { top: React.ReactNode }) {
  const bm = useBM();
  // The newest events and the records that name them; the page stays a skeleton until both arrive.
  const d = useData("activity", "records", "tasks", "rewards");
  const [filter, setFilter] = useState("All Activity");
  const [events, setEvents] = useState<Tables<"bm_activity">[]>([]);
  const [hasMore, setHasMore] = useState(true);
  // True once a page has been fetched here; before that the provider's preview is all we have.
  const [paged, setPaged] = useState(false);
  const [pageError, setPageError] = useState("");
  const [turning, setTurning] = useState(false);
  const pageLock = useRef(false);
  const pull = useAction();
  const rid = bm.relationship?.relationship_id;
  const log = filter === "Notify" || filter === "Questions" || filter === "Permissions";
  // Bumped whenever the list resets, so pages requested for an older filter are dropped.
  const pageGeneration = useRef(0);
  useEffect(() => {
    pageGeneration.current++;
    pageLock.current = false;
    setEvents([]);
    setHasMore(true);
    setPaged(false);
    setPageError("");
    // The preview holds only the newest few events: a filter reads its own first page.
    if (FILTER_TYPE[filter]) void more(true);
  }, [rid, filter]);
  // Little tasks are the habits without penance; everything else on `habit` is Good Girl.
  const little = useMemo(
    () => new Set(d.habits.filter((h) => !isDemand(h)).map((h) => h.id)),
    [d.habits],
  );
  const titles = useMemo(
    () => new Map<string, string>([...d.habits, ...d.rewards].map((x) => [x.id, x.title])),
    [d.habits, d.rewards],
  );
  const historyRows = events.length || paged ? events : d.activity;
  // Points shows every ledger move, so it skips the folding that hides them under their task.
  const data = (filter === "Points" ? historyRows : tidyActivity(historyRows, d.notes)).filter(
    (x) => inFilter(x, filter, little),
  );
  // The preview holds the newest ACTIVITY_PREVIEW rows; a shorter list means there's nothing older.
  const canTurnPage = paged
    ? hasMore
    : filter === "All Activity" && d.activity.length >= ACTIVITY_PREVIEW;
  async function more(reset = false) {
    if (pageLock.current || !rid || (!reset && !hasMore)) return;
    pageLock.current = true;
    const generation = pageGeneration.current;
    setPageError("");
    setTurning(true);
    try {
      let q = supabase
        .from("bm_activity")
        .select("*")
        .eq("relationship_id", rid)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      const type = FILTER_TYPE[filter];
      if (filter === "Punishments")
        q = q.or(
          "item_type.eq.punishment," + PENANCE_EVENTS.map((e) => "event_type.eq." + e).join(","),
        );
      else if (type) q = q.eq("item_type", type);
      // Pages hold only their own kind; rows without one are sorted by inFilter.
      if (filter === "Tasks") q = q.or("payload->>kind.is.null,payload->>kind.eq.task");
      if (filter === "Habits") q = q.or("payload->>kind.is.null,payload->>kind.neq.task");
      const offset = reset ? 0 : events.length;
      const rows = assertResult(await q.range(offset, offset + 49)) || [];
      if (generation !== pageGeneration.current) return;
      setEvents((prev) => {
        const kept = reset ? [] : prev;
        const seen = new Set(kept.map((x) => x.id));
        return [...kept, ...rows.filter((x) => !seen.has(x.id))];
      });
      setHasMore(rows.length === 50);
      setPaged(true);
    } catch (e) {
      if (generation === pageGeneration.current)
        setPageError(e instanceof Error ? e.message : "The diary wouldn’t open. Try again.");
    } finally {
      if (generation === pageGeneration.current) {
        pageLock.current = false;
        setTurning(false);
      }
    }
  }
  const subtitle = "Everything you two got up to, written down in ink.";
  const chips = (
    <Choice
      label="Filter"
      row
      display={(x) => FILTER_LABEL[x] ?? x}
      choices={FILTERS}
      value={filter}
      onChange={setFilter}
    />
  );
  if (log) {
    const header = (
      <>
        {top}
        <Hint>
          {filter === "Notify"
            ? "Every Notify either of you sent, with the answers and replies."
            : filter === "Permissions"
              ? "Every permission ask, newest first. Tap one for everything that followed — answer it from there if it’s still waiting."
              : "Every question either of you asked, with the answers."}
        </Hint>
        {chips}
      </>
    );
    return filter === "Notify" ? (
      <NotifyLog key="notify" top={top} header={header} />
    ) : filter === "Permissions" ? (
      <NotifyLog
        key="permissions"
        top={top}
        header={header}
        filter="permission"
        empty="No asks yet. Ask permission from Send in the Inbox and the whole story lands here."
      />
    ) : (
      <QuestionsLog top={top} header={header} />
    );
  }
  return (
    <FeedList<Tables<"bm_activity">>
      status={d}
      loadingHeader={top}
      data={data}
      keyExtractor={(x) => String(x.id)}
      onRefresh={() => {
        setEvents([]);
        setHasMore(true);
        void pull.run(() => bm.refresh());
      }}
      refreshing={pull.busy}
      contentContainerClassName="pt-6 px-5 pb-12 w-full max-w-2xl self-center gap-2"
      header={
        <>
          {top}
          <View className="flex-row items-center gap-3">
            <View className="flex-1">
              <Hint>{subtitle}</Hint>
            </View>
          </View>
          {chips}
          <ErrorBox message={d.error || bm.error || pageError} />
        </>
      }
      empty={
        turning && !paged
          ? "Turning the pages…"
          : filter === "All Activity"
            ? "The pages are blank. Give them something to blush about."
            : "Nothing written here yet."
      }
      footer={
        canTurnPage ? <Action label="Turn the page" secondary onPress={() => void more()} /> : null
      }
      renderItem={({ item }) => {
        const payload =
          item.payload && typeof item.payload === "object" && !Array.isArray(item.payload)
            ? item.payload
            : {};
        const described = describeEvent(
          item,
          typeof payload.title === "string"
            ? payload.title
            : // Points rows name their task or reward only by id.
              (titles.get(String(payload.habit_id ?? payload.reward_id ?? "")) ?? ""),
          d.notes,
        );
        const { title, icon } = described;
        // Little tasks share `habit` events with demands; only demands are Good Girl.
        const label =
          item.item_type === "habit" && isLittleRow(item, little)
            ? described.label.replace("Good Girl task", "Task")
            : described.label;
        const href = diaryTarget(item, little);
        const row = (
          <TimelineRow
            icon={icon}
            title={title || label}
            // Long-press to ask about it, unless a tap opens the card.
            quote={href ? undefined : "Diary › " + label}
            subtitle={
              (title ? label + " · " : "") +
              actorName(bm.relationship, item.actor_id, bm.session?.user.id) +
              " · " +
              formatWhen(item.created_at)
            }
            trailing={
              typeof payload.amount === "number" ? (
                <Figure
                  size={16}
                  className={payload.amount > 0 ? "text-success" : "text-foreground"}
                  value={(payload.amount > 0 ? "+" : "") + payload.amount}
                />
              ) : undefined
            }
          />
        );
        return href ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={"Open: " + (title || label)}
            onPress={() => router.push(href)}
            className="active:opacity-80"
          >
            {row}
          </Pressable>
        ) : (
          row
        );
      }}
    />
  );
}

/** Where tapping a diary event opens: the card itself for tasks, rewards and penance. */
function diaryTarget(item: Tables<"bm_activity">, little: Set<string>): Href | null {
  const id = item.item_id;
  const card = (path: RoutePath) => (id ? to(path, { item: id, from: "diary" }) : path);
  switch (item.item_type) {
    case "habit":
      return card(isLittleRow(item, little) ? R.tasks : R.habits);
    case "reward":
      return card(R.rewards);
    case "punishment":
      return card(R.punishments);
    default: {
      const href = inboxRoute(item.item_type, false, id);
      return href === R.home ? null : href;
    }
  }
}

/* ───────────────────────────── Diary helpers ───────────────────────────── */

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
type Note = Tables<"bm_notes">;

type Activity = Tables<"bm_activity">;
const payloadOf = (a: Activity) =>
  a.payload && typeof a.payload === "object" && !Array.isArray(a.payload) ? a.payload : {};
/**
 * Structured note types the Diary describes in words. Every other structured note (house
 * settings, house rules, bug reports, quotes, submissions, penance reviews, Us entries, Scott
 * reports…) is internal bookkeeping and never appears in the Diary.
 */
const DIARY_NOTE_TYPES = new Set([
  "calendar-entry",
  "experience",
  "experience-review",
  "partner-alert",
  "permission-request",
  "permission-answer",
  "permission-report",
  UNLOCK_NOTE,
]);
export const isNoteEvent = (a: Activity) => a.item_type === "note" || a.event_type.startsWith("note");
/**
 * Latest notes seen by these helpers, so a caller that doesn't pass notes to tidyActivity still
 * hides internal records once describeEvent has run (pass `notes` to be exact on first render).
 */
let knownNotes: Note[] = [];
/**
 * The backend logs one action as several rows (created + assigned; approved + completed +
 * points earned; claimed + points spent). Show each action once, carrying the points across.
 * With `notes`, activity for internal structured notes is dropped too.
 */
/** "You" for the viewer's own actions; the partner by their chosen title/name. */
export function actorName(
  relationship: Parameters<typeof memberName>[0],
  actorId: string | null,
  me: string | undefined,
): string {
  return !!actorId && actorId === me ? "You" : memberName(relationship, actorId);
}

export function tidyActivity(rows: Activity[], notes?: Note[]): Activity[] {
  if (notes) knownNotes = notes;
  const byId = new Map((notes ?? knownNotes).map((n) => [n.id, n]));
  const has = (type: string, test: (a: Activity) => boolean) =>
    rows.some((a) => a.event_type === type && test(a));
  const amountFor = (type: string, key: string, a: Activity) =>
    rows.find(
      (x) =>
        x.event_type === type && x.created_at === a.created_at && payloadOf(x)[key] === a.item_id,
    );
  return rows.flatMap((a) => {
    if (isNoteEvent(a) && a.item_id) {
      const type = noteType(byId.get(a.item_id)?.body);
      if (type !== null && !DIARY_NOTE_TYPES.has(type)) return [];
    }
    const kind = a.event_type.replace(/_(assigned|completed)$/, "");
    if (
      a.event_type.endsWith("_assigned") &&
      has(kind + "_created", (x) => x.item_id === a.item_id)
    )
      return [];
    if (
      a.event_type === "habit_completed" &&
      has("habit_approved", (x) => x.item_id === a.item_id && x.created_at === a.created_at)
    )
      return [];
    if (
      a.event_type === "points_earned" &&
      has(
        "habit_approved",
        (x) => x.created_at === a.created_at && x.item_id === payloadOf(a).habit_id,
      )
    )
      return [];
    if (
      a.event_type === "points_spent" &&
      has(
        "reward_claimed",
        (x) => x.created_at === a.created_at && x.item_id === payloadOf(a).reward_id,
      )
    )
      return [];
    const pts =
      a.event_type === "habit_approved"
        ? amountFor("points_earned", "habit_id", a)
        : a.event_type === "reward_claimed"
          ? amountFor("points_spent", "reward_id", a)
          : undefined;
    const amount = pts ? payloadOf(pts).amount : undefined;
    return typeof amount === "number" ? [{ ...a, payload: { ...payloadOf(a), amount } }] : [a];
  });
}
/** Turn a raw activity row into words: structured notes (calendar, experiences, alerts…) get their own label. */
export function describeEvent(
  item: Tables<"bm_activity">,
  payloadTitle: string,
  notes: Note[],
): { label: string; title: string; icon: IconName } {
  knownNotes = notes;
  const verb = /updated|edited/.test(item.event_type) ? "updated" : "added";
  if (isNoteEvent(item)) {
    const note = notes.find((n) => n.id === item.item_id);
    const body = note?.body ?? "";
    const name = note?.title ?? payloadTitle;
    const cal = /^Calendar · (\d{4}-\d{2}-\d{2})$/.exec(name);
    if (calendarData(body) || cal)
      return {
        label: "Calendar entry " + verb,
        title: cal ? formatDay(cal[1]) : "",
        icon: "CalendarHeart",
      };
    const journal = journalData(body);
    if (journal)
      return journal.type === "experience"
        ? { label: "Experience " + verb, title: name, icon: "BookHeart" }
        : { label: "Experience feedback", title: "", icon: "BookHeart" };
    if (alertData(body)) return { label: "Alert sent", title: "", icon: "BellRing" };
    if (permissionData(body)) return { label: "Permission", title: "", icon: "HandHeart" };
    const drawn = unlockData(body);
    if (drawn) return { label: "Position unlocked", title: drawn.name, icon: "LockOpen" };
    // Internal records are normally filtered out by tidyActivity; never show their raw titles.
    if (isStructuredNote(body))
      return { label: "Kept behind closed doors", title: "", icon: "Lock" };
    return { label: "Love note " + verb, title: name, icon: "NotebookPen" };
  }
  // Baby names: the payload carries the name ({ name, gender }).
  if (item.event_type === "baby_name_match" || item.event_type === "baby_name_decided") {
    const raw = (item.payload as { name?: unknown } | null)?.name;
    const name = typeof raw === "string" ? raw : "";
    return item.event_type === "baby_name_match"
      ? { label: "It’s a match", title: name ? name + " 💞" : "", icon: "HeartHandshake" }
      : { label: "Decided", title: name ? name + " 👑" : "", icon: "Crown" };
  }
  // Us → Together → Take a break (rpc bm_take_break): who asked shows as the actor.
  if (item.event_type === "take_break")
    return { label: "Asked to take a break", title: "", icon: "Coffee" };
  if (item.event_type === "relationship_created")
    return { label: "Your story began", title: "", icon: "HeartHandshake" };
  if (item.event_type === "partner_joined")
    return { label: "You two are linked", title: "", icon: "HeartHandshake" };
  if (
    item.event_type === "points_spent" &&
    (item.payload as { kind?: unknown } | null)?.kind === "pet_shop"
  )
    return { label: "Paw coins for the pet", title: "", icon: "PawPrint" };
  const label = cap(
    item.event_type
      .replace(/_/g, " ")
      .replace(/\bhabit\b/, "Good Girl task")
      .replace(/\bpunishment\b/, "penance")
      .replace(/\bjournal entry\b/, "fantasy")
      .replace(/\bjournal note\b/, "journal note")
      .replace(/\bcreated\b/, "added"),
  );
  return { label, title: payloadTitle, icon: eventIcon(item.event_type) };
}
function eventIcon(type: string): IconName {
  if (type.includes("habit")) return "Sparkles";
  if (type.includes("reward")) return "Gift";
  if (type.includes("punishment")) return "Gavel";
  if (type.includes("note")) return "NotebookPen";
  if (type.includes("point")) return "Gem";
  if (type.includes("partner") || type.includes("relationship")) return "HeartHandshake";
  return "Heart";
}
