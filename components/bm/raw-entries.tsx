import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import {
  Action,
  Choice,
  ErrorBox,
  Hint,
  Loading,
  Meta,
  Sheet,
  Text,
  formatDate,
  formatWhen,
} from "./ui";
import { PhotoView } from "./photo";
import { FeedList } from "./feed-parts";
import { CYCLE_LABELS } from "./diary-entry";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { validPhotoPath } from "~/lib/bm/photos";

/** Raw Entries' categories (contract B5), exactly these. */
const CATEGORIES = [
  { key: "all", label: "All" },
  { key: "check_in", label: "Check In" },
  { key: "experiences", label: "Experiences" },
  { key: "fantasies", label: "Fantasies" },
  { key: "calendar_days", label: "Calendar Days" },
  { key: "love_notes", label: "Love Notes" },
];
const ICON: Record<string, IconName> = {
  check_in: "HeartPulse",
  experience: "BookHeart",
  experience_review: "MessageCircleHeart",
  fantasy: "Feather",
  recap: "Feather",
  fantasy_note: "Feather",
  diary_day: "CalendarHeart",
  words: "PenLine",
  love_note: "NotebookPen",
};
/** The row each source opens, read from its own table. */
const TABLE: Record<string, string> = {
  check_in: "bm_check_ins",
  experience: "bm_experiences",
  experience_review: "bm_experience_reviews",
  fantasy: "bm_journal_entries",
  recap: "bm_journal_recaps",
  fantasy_note: "bm_journal_notes",
  diary_day: "bm_diary_days",
  words: "bm_entries",
  love_note: "bm_love_notes",
};
export type RawEntry = {
  category: string;
  source: string;
  id: string;
  author_role: string | null;
  kind: string;
  title: string;
  preview: string;
  at: string;
};
const PAGE = 40;

/**
 * Raw Entries (a Diary section, switched couples): every personal entry in its category, with a
 * whose-words filter; tap one for the full record. `onAdd` opens today's diary entry.
 */
export function RawEntriesSection({ top, onAdd }: { top: React.ReactNode; onAdd: () => void }) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const role = bm.relationship?.role;
  const partnerRole = role === "husband" ? "wife" : "husband";
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const [category, setCategory] = useState("all");
  const [whose, setWhose] = useState("both");
  const [older, setOlder] = useState<RawEntry[]>([]);
  const [more, setMore] = useState(true);
  const [pageError, setPageError] = useState("");
  const [open, setOpen] = useState<RawEntry | null>(null);
  const author = whose === "both" ? null : whose === "mine" ? role : partnerRole;
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setOlder([]);
    setMore(true);
    setPageError("");
  }, [category, whose]);
  const fetchPage = async (before: string | null) =>
    (assertResult(
      await supabase.rpc("bm_raw_entries", {
        category,
        author_role: author ?? undefined,
        before: before ?? undefined,
        max_rows: PAGE,
      }),
    ) ?? []) as unknown as RawEntry[];
  const poll = usePoll(30000);
  const q = useQuery({
    queryKey: dataKey(uid, rid, "raw:" + category + ":" + (author ?? "both")),
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: () => fetchPage(null),
  });
  const first = q.data ?? [];
  const rows = [...first, ...older.filter((o) => !first.some((f) => f.id === o.id))];
  async function next() {
    const last = rows[rows.length - 1];
    if (!last) return;
    const g = generation.current;
    try {
      const page = await fetchPage(last.at);
      if (g !== generation.current) return;
      setOlder((prev) => [...prev, ...page]);
      setMore(page.length === PAGE);
    } catch (e) {
      setPageError(e instanceof Error ? e.message : "Couldn’t turn the page.");
    }
  }
  const who = (r: RawEntry) =>
    r.author_role === role ? "You" : r.author_role === "wife" ? her : r.author_role === "husband" ? his : "";
  return (
    <FeedList<RawEntry>
      status={{
        ready: q.data !== undefined,
        error: q.error ? (q.error as Error).message : "",
        retry: async () => {
          await q.refetch();
        },
      }}
      loadingHeader={top}
      data={rows}
      keyExtractor={(r) => r.source + ":" + r.id}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
      contentContainerClassName="pt-6 px-5 pb-12 w-full max-w-2xl self-center gap-2"
      header={
        <>
          {top}
          <Hint>Every word you’ve both written, unfiltered. Tap one to read it whole.</Hint>
          <Action label="Add an entry" icon="Plus" onPress={onAdd} />
          <Choice
            row
            label="Category"
            choices={CATEGORIES.map((c) => c.key)}
            value={category}
            onChange={setCategory}
            display={(v) => CATEGORIES.find((c) => c.key === v)?.label ?? v}
          />
          <Choice
            row
            label="Whose words"
            choices={["both", "mine", "partner"]}
            value={whose}
            onChange={setWhose}
            display={(v) =>
              v === "both" ? "Both of us" : v === "mine" ? "Mine" : role === "husband" ? her + "’s" : his + "’s"
            }
          />
          <ErrorBox message={pageError} />
        </>
      }
      empty="Nothing written here yet."
      footer={
        more && rows.length >= PAGE ? (
          <Action label="Older entries" secondary onPress={() => void next()} />
        ) : null
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={(item.title || item.kind) + ", " + who(item) + ". Open"}
          onPress={() => setOpen(item)}
          className="flex-row items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
            <LucideIcon name={ICON[item.source] ?? "ScrollText"} className="h-4 w-4 text-secondary-foreground" />
          </View>
          <View className="flex-1 gap-0.5">
            <Text className="text-h6" numberOfLines={1}>
              {item.title || item.kind}
            </Text>
            {!!item.preview && (
              <Text className="text-caption leading-5 text-foreground" numberOfLines={2}>
                {item.preview}
              </Text>
            )}
            <Text className="text-caption text-muted-foreground" numberOfLines={1}>
              {[item.title ? item.kind : "", who(item), formatWhen(item.at)].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <LucideIcon name="ChevronRight" className="mt-2 h-4 w-4 text-muted-foreground" />
        </Pressable>
      )}
    >
      <RecordSheet entry={open} onClose={() => setOpen(null)} who={open ? who(open) : ""} />
    </FeedList>
  );
}

/** Field names shown in a full record, in order; anything else internal is skipped. */
const LABELS: Record<string, string> = {
  entry_type: "What it is",
  note_title: "Title",
  title: "Title",
  category: "Category",
  status: "Status",
  date_text: "When",
  mood: "Mood",
  wants: "Wants",
  feedback: "Feedback",
  happiness: "Happiness",
  horniness: "Horniness",
  feeling: "Feeling",
  notes: "In a few words",
  body: "Words",
  story: "Story",
  text: "Words",
  location: "Where",
  people: "Who",
  words: "Words",
  acts: "Acts",
  positions: "Positions",
  toys: "Toys",
  orgasm: "Orgasm notes",
  liked: "Liked",
  disliked: "Didn’t like",
  stress: "Stress",
  loved: "Felt loved",
  period: "Period",
};
const CYCLE_FIELDS: Record<string, string> = {
  flow: "Flow",
  symptoms: "Symptoms",
  pain: "Pain",
  mucus: "Cervical mucus",
  temperature: "Basal temperature",
  ovulation_test: "Ovulation test",
  signs: "Signs",
};
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v))
    return v
      .map((x) => (typeof x === "string" ? (CYCLE_LABELS[x] ?? x) : JSON.stringify(x)))
      .filter(Boolean)
      .join(", ");
  if (typeof v === "string") return CYCLE_LABELS[v] ?? v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
};

/** The whole record behind one Raw Entries row: every field, the author, the time and its media. */
function RecordSheet({ entry, onClose, who }: { entry: RawEntry | null; onClose: () => void; who: string }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const q = useQuery({
    queryKey: dataKey(uid, rid, "record:" + (entry?.source ?? "") + ":" + (entry?.id ?? "")),
    enabled: !!entry && !!TABLE[entry.source],
    queryFn: async () => {
      const table = TABLE[entry!.source];
      const row = assertResult(
        await supabase
          .from(table as "bm_entries")
          .select("*")
          .eq("id", entry!.id)
          .maybeSingle(),
      ) as Record<string, unknown> | null;
      let cycle: Record<string, unknown> | null = null;
      if (entry!.source === "diary_day" && row)
        cycle = assertResult(
          await supabase
            .from("bm_cycle_days")
            .select("*")
            .eq("relationship_id", rid)
            .eq("subject_id", String(row.author_id ?? ""))
            .eq("day", String(row.day ?? ""))
            .maybeSingle(),
        ) as Record<string, unknown> | null;
      return { row, cycle };
    },
  });
  const row = q.data?.row;
  const answers = Array.isArray(row?.answers) ? (row!.answers as { answer?: string }[]) : [];
  const photo = [row?.photo, row?.proof_path].find((p) => typeof p === "string" && validPhotoPath(p, rid)) as
    | string
    | undefined;
  const testPhoto = q.data?.cycle?.test_photo;
  return (
    <Sheet
      open={!!entry}
      onClose={onClose}
      eyebrow={entry ? entry.kind + (who ? " · " + who : "") : ""}
      title={entry?.title || entry?.kind || ""}
    >
      {!entry ? null : q.data === undefined ? (
        <Loading
          error={q.error ? (q.error as Error).message : ""}
          onRetry={async () => {
            await q.refetch();
          }}
          rows={2}
        />
      ) : !row ? (
        <Hint>That entry is gone.</Hint>
      ) : (
        <>
          <View className="flex-row flex-wrap gap-2">
            <Meta icon="Clock" text={formatDate(entry.at)} />
            <Meta icon="Tag" text={CATEGORIES.find((c) => c.key === entry.category)?.label ?? entry.category} />
          </View>
          {Object.entries(LABELS).map(([k, label]) => {
            const v = show(row[k]);
            if (!v || (k === "title" && v === entry.title) || (k === "note_title" && v === entry.title))
              return null;
            if (k === "period" && v === "Not shared") return null;
            return (
              <View key={k} className="gap-1">
                <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">{label}</Text>
                <Text quote={"Diary › " + entry.kind} className="text-body leading-6">
                  {v + (k === "stress" || k === "loved" || k === "horniness" ? "/10" : k === "happiness" ? "%" : "")}
                </Text>
              </View>
            );
          })}
          {answers.length > 0 && (
            <View className="gap-1">
              <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">His questions</Text>
              {answers.map((x, i) => (
                <Text key={i} className="text-body leading-6">
                  {"· " + (x.answer ?? "")}
                </Text>
              ))}
            </View>
          )}
          {!!q.data?.cycle &&
            Object.entries(CYCLE_FIELDS).map(([k, label]) => {
              const v = show(q.data!.cycle![k]);
              if (!v) return null;
              return (
                <View key={k} className="gap-1">
                  <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">{label}</Text>
                  <Text className="text-body leading-6">
                    {v + (k === "pain" ? "/10" : k === "temperature" ? " °C" : "")}
                  </Text>
                </View>
              );
            })}
          {typeof testPhoto === "string" && validPhotoPath(testPhoto, rid) && (
            <View className="gap-1">
              <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">Ovulation test photo</Text>
              <PhotoView path={testPhoto} />
            </View>
          )}
          {!!photo && <PhotoView path={photo} />}
        </>
      )}
    </Sheet>
  );
}
