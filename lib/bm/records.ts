import { supabase } from "./client";
import type { Json, Tables } from "../bm-database";
import {
  REMINDER_CONTENT,
  RECORD_TABLES,
  RECORD_TYPES,
  type RecordRow,
  type RecordTable,
  type RecordType,
  TABLE_TYPES,
  isRecordType,
  jsonToRow,
  rowToJson,
} from "./record-map";

/**
 * Structured records (contract A4). Records are read from and written to their real tables; plain
 * love notes live in bm_notes and are read through the bm_love_notes view. Screens keep working
 * with `Note`-shaped values: each table row is turned back into the JSON the app used to write, so
 * every parser and its display defaults stay as they are.
 */
export type Note = Tables<"bm_notes">;

// ---------------------------------------------------------------------------------------------
// Reading

/** Tables a realtime event or a write has touched since they were last read. */
const dirty = new Set<string>();
export const markDirty = (table: string) => void dirty.add(table);
export const RECORD_TABLE_NAMES = Object.values(RECORD_TABLES) as RecordTable[];
/** Everything the record cache depends on (completions are reminder ticks). */
export const WATCHED_TABLES = [...RECORD_TABLE_NAMES, "bm_reminder_completions", "bm_notes"];

export const RECORD_SCOPES = {
  records: WATCHED_TABLES,
  lairRecords: ["bm_penance_submissions", "bm_penance_reviews", "bm_questions", "bm_question_replies"],
  submissionRecords: ["bm_task_submissions"],
  reminderRecords: ["bm_reminders", "bm_reminder_approvals", "bm_reminder_completions"],
  ruleRecords: ["bm_diary_days", "bm_alerts", "bm_experiences", "bm_permission_requests", "bm_permission_answers", "bm_permission_reports", "bm_notes"],
} as const;


const toNote = (type: RecordType, row: RecordRow, done?: string[]): Note => ({
  id: row.id,
  relationship_id: row.relationship_id,
  author_id: row.author_id,
  title: row.note_title,
  body: JSON.stringify(rowToJson(type, row, done)),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

async function pages<T>(
  read: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const all: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await read(from, from + 999);
    if (r.error) throw new Error(r.error.message);
    all.push(...(r.data ?? []));
    if ((r.data?.length ?? 0) < 1000) return all;
  }
}
const readTable = (table: RecordTable, rid: string) =>
  pages<RecordRow>(
    (from, to) =>
      supabase
        .from(table)
        .select("*")
        .eq("relationship_id", rid)
        .order("created_at")
        .order("id")
        .range(from, to) as unknown as PromiseLike<{
        data: RecordRow[] | null;
        error: { message: string } | null;
      }>,
  );

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Reminder ticks: one completion row per reminder and day (the last 120 days). */
async function reminderDone(rid: string) {
  const out = new Map<string, string[]>();
  const since = new Date();
  since.setDate(since.getDate() - 120);
  const rows = await pages<{ reminder_id: string; day: string }>((from, to) =>
    supabase
      .from("bm_reminder_completions")
      .select("reminder_id, day")
      .eq("relationship_id", rid)
      .gte("day", dayKey(since))
      .order("day")
      .range(from, to),
  );
  for (const { reminder_id, day } of rows) {
    const days = out.get(reminder_id);
    if (days) days.push(day);
    else out.set(reminder_id, [day]);
  }
  return out;
}

export type RecordCache = {
  rid: string;
  tables: Map<RecordTable, RecordRow[]>;
  done: Map<string, string[]>;
  loveNotes: Note[];
  readAt: Map<string, number>;
};

/**
 * Reads what changed since `prev` (everything when `full` or nothing is cached). A table read is
 * only marked clean once it has succeeded, so a failed read is retried on the next load.
 */
export async function loadRecords(
  rid: string,
  prev: RecordCache | null,
  scope: readonly string[],
  maxAge: number,
): Promise<RecordCache> {
  const now = Date.now();
  const want = new Set(scope.filter((table) => {
    const at = prev?.readAt.get(table);
    return dirty.has(table) || at === undefined || now - at >= maxAge;
  }));
  if (prev && !want.size) return prev;
  for (const t of want) dirty.delete(t);
  try {
    const tables = new Map(prev?.tables);
    const readNotes = want.has("bm_notes");
    const [rows, done, loveNotes] = await Promise.all([
      Promise.all(
        RECORD_TABLE_NAMES.filter((t) => want.has(t)).map(
          async (t) => [t, await readTable(t, rid)] as const,
        ),
      ),
      want.has("bm_reminder_completions")
        ? reminderDone(rid)
        : Promise.resolve(prev?.done ?? new Map<string, string[]>()),
      readNotes
        ? pages<Note>(
            (from, to) =>
              supabase
                .from("bm_love_notes")
                .select("*")
                .eq("relationship_id", rid)
                .order("created_at")
                .order("id")
                .range(from, to) as unknown as PromiseLike<{
                data: Note[] | null;
                error: { message: string } | null;
              }>,
          )
        : Promise.resolve(prev?.loveNotes ?? []),
    ]);
    for (const [t, list] of rows) tables.set(t, list);
    const readAt = new Map(prev?.readAt);
    for (const table of want) readAt.set(table, now);
    return { rid, tables, done, loveNotes, readAt };
  } catch (e) {
    for (const t of want) dirty.add(t);
    throw e;
  }
}

/** Love notes plus every structured record, as notes, in id order (as bm_notes was read). */
export function recordNotes(cache: RecordCache, scope: readonly string[]): Note[] {
  const out: Note[] = scope.includes("bm_notes") ? [...cache.loveNotes] : [];
  for (const [table, rows] of cache.tables) {
    if (!scope.includes(table)) continue;
    const type = TABLE_TYPES[table];
    for (const row of rows)
      out.push(
        toNote(type, row, type === "daily-reminder" ? (cache.done.get(row.id) ?? []) : undefined),
      );
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------
// Writing

type DbError = { message: string; code?: string };
const fail = (e: DbError): never => {
  throw Object.assign(new Error(e.message), { code: e.code });
};

const typeOf = (data: object) => (data as { type?: unknown }).type;
const cleanTitle = (title: string) => title.trim().slice(0, 160) || "Note";
function jsonBody(data: object) {
  const body = JSON.stringify(data);
  if (body.length > 20000) throw new Error("That’s too long to save. Shorten it a little.");
  return body;
}

/** Insert with a client id; a retry after an interrupted response finds the row already saved. */
export async function insertRecord(
  rid: string,
  uid: string,
  id: string,
  title: string,
  data: object,
) {
  const type = typeOf(data);
  const body = jsonBody(data);
  if (!isRecordType(type)) {
    const r = await supabase
      .from("bm_notes")
      .insert({ id, relationship_id: rid, author_id: uid, title: cleanTitle(title), body })
      .select("id")
      .single();
    if (r.error && r.error.code !== "23505") fail(r.error);
  } else {
    const r = await supabase
      .from(RECORD_TABLES[type])
      .insert({
        id,
        relationship_id: rid,
        author_id: uid,
        note_title: cleanTitle(title),
        ...jsonToRow(type, data as Record<string, unknown>),
      } as never)
      .select("id")
      .single();
    if (r.error && r.error.code !== "23505") fail(r.error);
    if (type === "daily-reminder") await syncTicks(rid, id, data);
  }
  touched(type);
}

/** Author-only update (the server refuses anyone else). */
export async function updateRecord(id: string, title: string, data: object) {
  const type = typeOf(data);
  const body = jsonBody(data);
  await (async () => {
    if (!isRecordType(type)) {
      const r = await supabase
        .from("bm_notes")
        .update({ title: cleanTitle(title), body })
        .eq("id", id)
        .select("id")
        .single();
      if (r.error) fail(r.error);
      return;
    }
    const cols = jsonToRow(type, data as Record<string, unknown>);
    if (type === "daily-reminder") {
      // A tick is a completion row, never an edit: her locked reminder refuses edits.
      const [cur, ticks] = await Promise.all([
        supabase.from("bm_reminders").select("*").eq("id", id).single(),
        readTicks(id),
      ]);
      if (cur.error) fail(cur.error);
      const row = cur.data as unknown as Record<string, unknown>;
      const changed = REMINDER_CONTENT.some((k) => (row[k] ?? null) !== (cols[k] ?? null));
      if (changed) {
        const r = await supabase
          .from("bm_reminders")
          .update(cols as never)
          .eq("id", id)
          .select("id")
          .single();
        if (r.error) fail(r.error);
      }
      await syncTicks(row.relationship_id as string, id, data, ticks);
      return;
    }
    const r = await supabase
      .from(RECORD_TABLES[type])
      .update({ note_title: cleanTitle(title), ...cols } as never)
      .eq("id", id)
      .select("id")
      .single();
    if (r.error) fail(r.error);
  })();
  touched(type);
}

/** After a write: its table and love notes. */
function touched(type: unknown) {
  markDirty("bm_notes");
  if (!isRecordType(type)) return;
  markDirty(RECORD_TABLES[type]);
  if (type === "daily-reminder") markDirty("bm_reminder_completions");
}

/**
 * Makes a reminder's completion rows match its `done` list. Days are only removed when they
 * are recent (the app only ever unticks today; older days aren't in the list once it's full).
 */
async function readTicks(reminderId: string) {
  const cur = await supabase
    .from("bm_reminder_completions")
    .select("day")
    .eq("reminder_id", reminderId);
  if (cur.error) fail(cur.error);
  return new Set((cur.data ?? []).map((r) => r.day));
}
async function syncTicks(rid: string, reminderId: string, data: object, known?: Set<string>) {
  const done = (data as { done?: unknown }).done;
  if (!Array.isArray(done)) return;
  const want = new Set(done.filter((d): d is string => typeof d === "string"));
  const have = known ?? (await readTicks(reminderId));
  const recent = new Date();
  recent.setDate(recent.getDate() - 2);
  const from = dayKey(recent);
  for (const day of want)
    if (!have.has(day)) {
      const r = await supabase
        .from("bm_reminder_completions")
        .insert({ reminder_id: reminderId, relationship_id: rid, day });
      if (r.error && r.error.code !== "23505") fail(r.error);
    }
  for (const day of have)
    if (!want.has(day) && day >= from) {
      const r = await supabase
        .from("bm_reminder_completions")
        .delete()
        .eq("reminder_id", reminderId)
        .eq("day", day);
      if (r.error) fail(r.error);
    }
  markDirty("bm_reminder_completions");
}

export { RECORD_TYPES, type Json };
