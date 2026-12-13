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

/** Older backends or oversized snapshots retain the exact original paginated path. */
async function readRecordBatch(rid: string): Promise<Record<string, unknown> | null> {
  try {
    const result = await supabase.rpc("bm_records_snapshot_v1", { scope_id: rid });
    const data = result.data;
    if (result.error || !data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}
function batchRows(batch: Record<string, unknown> | null, table: RecordTable, rid: string): RecordRow[] | null {
  const rows = batch?.[table];
  if (!Array.isArray(rows) || rows.length > 1000) return null;
  if (!rows.every(row => row && typeof row === "object" && row.relationship_id === rid)) return null;
  return rows as RecordRow[];
}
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
      .order("reminder_id")
      .range(from, to),
  );
  for (const r of rows) {
    const days = out.get(r.reminder_id);
    if (days) days.push(r.day);
    else out.set(r.reminder_id, [r.day]);
  }
  return out;
}

export type RecordCache = {
  rid: string;
  tables: Map<RecordTable, RecordRow[]>;
  done: Map<string, string[]>;
  loveNotes: Note[];
  at: number;
};

/**
 * Reads what changed since `prev` (everything when `full` or nothing is cached). A table read is
 * only marked clean once it has succeeded, so a failed read is retried on the next load.
 */
export async function loadRecords(
  rid: string,
  prev: RecordCache | null,
  full: boolean,
): Promise<RecordCache> {
  const fresh = full || !prev || prev.rid !== rid;
  const want = new Set<string>(fresh ? WATCHED_TABLES : [...dirty]);
  // A clean incremental poll has no work. Preserve the snapshot and its derived notes.
  if (!fresh && prev && want.size === 0) return prev;
  for (const t of want) dirty.delete(t);
  try {
    const tables = new Map(fresh ? [] : prev!.tables);
    const readNotes = want.has("bm_notes");
    const [rows, done, loveNotes] = await Promise.all([
      (async () => {
        const batch = fresh ? await readRecordBatch(rid) : null;
        return Promise.all(
          RECORD_TABLE_NAMES.filter((t) => want.has(t)).map(
            async (t) => [t, batchRows(batch, t, rid) ?? await readTable(t, rid)] as const,
          ),
        );
      })(),
      want.has("bm_reminders") || want.has("bm_reminder_completions")
        ? reminderDone(rid)
        : Promise.resolve(prev!.done),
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
        : Promise.resolve(prev!.loveNotes),
    ]);
    for (const [t, list] of rows) tables.set(t, list);
    return { rid, tables, done, loveNotes, at: Date.now() };
  } catch (e) {
    for (const t of want) dirty.add(t);
    throw e;
  }
}

// Weak keys keep derived notes tied to their own account/relationship snapshot.
const noteSnapshots = new WeakMap<RecordCache, Note[]>();
// Incremental reads preserve unchanged row arrays. Reuse their converted notes instead
// of serializing every record again when just one table changes.
const tableNotes = new WeakMap<RecordRow[], { type: RecordType; done?: Map<string, string[]>; notes: Note[] }>();

/** Love notes plus every structured record, as notes, in id order (as bm_notes was read). */
export function recordNotes(cache: RecordCache | null): Note[] {
  if (!cache) return [];
  const existing = noteSnapshots.get(cache);
  if (existing) return existing;
  const out: Note[] = [...cache.loveNotes];
  for (const [table, rows] of cache.tables) {
    const type = TABLE_TYPES[table];
    const done = type === "daily-reminder" ? cache.done : undefined;
    let converted = tableNotes.get(rows);
    if (!converted || converted.type !== type || converted.done !== done) {
      converted = { type, done, notes: rows.map(row => toNote(type, row, done?.get(row.id) ?? (done ? [] : undefined))) };
      tableNotes.set(rows, converted);
    }
    for (const note of converted.notes) out.push(note);
  }
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  noteSnapshots.set(cache, out);
  return out;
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
