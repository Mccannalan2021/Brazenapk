/**
 * The 28 structured record types and their real tables (backend contract A4).
 *
 * Until Part A Phase 4 every type was versioned JSON inside a bm_notes row. Each now has its own
 * table with the same id as the note it came from. The app's parsers still take the JSON shape,
 * so `rowToJson` rebuilds exactly the JSON the app used to write (the tables only ever hold
 * values those parsers accept) and `jsonToRow` turns that JSON into the table's columns for
 * couples on the new engine. Pure functions only: no React Native imports.
 */
import type { Database, Json } from "../bm-database";

type Tables = Database["public"]["Tables"];

export const RECORD_TABLES = {
  "partner-alert": "bm_alerts",
  "permission-request": "bm_permission_requests",
  "permission-answer": "bm_permission_answers",
  "permission-report": "bm_permission_reports",
  submission: "bm_task_submissions",
  "penance-submission": "bm_penance_submissions",
  "penance-review": "bm_penance_reviews",
  "calendar-entry": "bm_diary_days",
  experience: "bm_experiences",
  "experience-review": "bm_experience_reviews",
  "house-rule": "bm_house_rules",
  "house-settings": "bm_house_settings",
  "good-girl-level": "bm_good_girl_levels",
  "daily-reminder": "bm_reminders",
  "reminder-approval": "bm_reminder_approvals",
  "husband-task": "bm_favour_tasks",
  "husband-task-done": "bm_favour_task_done",
  "wifely-favour": "bm_favours",
  "favour-claim": "bm_favour_claims",
  "favour-given": "bm_favour_given",
  "pet-purchase": "bm_pet_purchases",
  "us-entry": "bm_entries",
  "scott-report": "bm_scott_reports",
  quote: "bm_questions",
  "quote-reply": "bm_question_replies",
  "bug-report": "bm_bug_reports",
  "bug-status": "bm_bug_status_events",
  "position-unlock": "bm_position_unlocks",
} as const satisfies Record<string, keyof Tables>;

export type RecordType = keyof typeof RECORD_TABLES;
export type RecordTable = (typeof RECORD_TABLES)[RecordType];
export const RECORD_TYPES = Object.keys(RECORD_TABLES) as RecordType[];
export const TABLE_TYPES = Object.fromEntries(
  RECORD_TYPES.map((t) => [RECORD_TABLES[t], t]),
) as Record<RecordTable, RecordType>;
export const isRecordType = (t: unknown): t is RecordType =>
  typeof t === "string" && Object.prototype.hasOwnProperty.call(RECORD_TABLES, t);

/** Columns every record table shares. */
export type RecordRow = {
  id: string;
  relationship_id: string;
  author_id: string | null;
  note_title: string;
  created_at: string;
  updated_at: string;
  [column: string]: unknown;
};

type J = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Keeps optional keys out of the JSON when the column is empty, as the app wrote them. */
const opt = (key: string, v: unknown): J =>
  v === null || v === undefined || v === "" ? {} : { [key]: v };
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const pathOf = (v: unknown) =>
  v && typeof v === "object" && typeof (v as J).path === "string"
    ? ((v as J).path as string)
    : null;
const where = (x: J) => (x.where && typeof x.where === "object" ? (x.where as J) : {});
const record = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});

/** The note-format JSON of one table row. `done` is a reminder's ticked days (oldest first). */
export function rowToJson(type: RecordType, r: J, done: string[] = []): J {
  const base = { type, version: 1 };
  switch (type) {
    case "partner-alert":
      return {
        type,
        version: r.version === 2 ? 2 : 1,
        event: r.event,
        message: s(r.message),
        notes: s(r.notes),
        ...(r.proof_path ? { proof: { path: r.proof_path } } : {}),
      };
    case "permission-request":
      return { ...base, act: r.act, message: s(r.message) };
    case "permission-answer":
      return {
        ...base,
        request_id: r.request_id,
        decision: r.decision,
        note: s(r.note),
        ...opt("spot", r.spot),
        ...opt("spot_other", r.spot_other),
      };
    case "permission-report":
      return {
        ...base,
        request_id: r.request_id,
        spot: r.spot,
        ...opt("spot_other", r.spot_other),
        description: s(r.description),
        ...(r.proof_path ? { proof: { path: r.proof_path } } : {}),
      };
    case "submission":
      return { ...base, occurrence_id: r.occurrence_id, text: s(r.text), ...opt("photo", r.photo) };
    case "penance-submission":
      return { ...base, punishment_id: r.punishment_id, text: s(r.text), ...opt("photo", r.photo) };
    case "penance-review":
      return {
        ...base,
        punishment_id: r.punishment_id,
        verdict: r.verdict,
        feedback: s(r.feedback),
      };
    case "calendar-entry":
      return {
        ...base,
        date: r.day,
        positions: s(r.positions),
        toys: s(r.toys),
        acts: s(r.acts),
        orgasm: s(r.orgasm),
        liked: s(r.liked),
        disliked: s(r.disliked),
        notes: s(r.notes),
        stress: n(r.stress),
        loved: n(r.loved),
        period: s(r.period) || "Not shared",
        ...opt("photo", r.photo),
      };
    case "experience":
      return {
        ...base,
        category: r.category,
        status: r.status,
        date: s(r.date_text),
        notes: s(r.notes),
        ...opt("photo", r.photo),
      };
    case "experience-review":
      return { ...base, entry_id: r.entry_id, feeling: s(r.feeling), notes: s(r.notes) };
    case "house-rule":
      return {
        ...base,
        title: s(r.title),
        body: s(r.body),
        category: s(r.category),
        status: r.status,
      };
    case "house-settings":
      return {
        ...base,
        economy: {
          ...opt("basePoints", n(r.base_points)),
          ...opt("bonusPoints", n(r.bonus_points)),
          ...opt("multipliers", r.multipliers),
        },
        penance: {
          ...opt("categories", r.penance_categories),
          ...opt("tiers", r.penance_tiers),
          ...opt("restitution", r.restitution),
        },
        pet: {
          ...opt("fullHours", n(r.pet_full_hours)),
          ...opt("xpCurve", n(r.pet_xp_curve)),
          ...opt("hungerAlert", n(r.pet_hunger_alert)),
          ...opt("foodValue", n(r.pet_food_value)),
        },
        ...opt("rewards", r.reward_streams),
        ...opt("penances", r.penance_overrides),
        ...opt("tasks", r.task_difficulty),
        ...opt("removed", r.removed_ids),
      };
    case "good-girl-level":
      return { ...base, level: n(r.level), ...opt("updated_at", r.level_updated_at) };
    case "daily-reminder":
      return {
        ...base,
        title: s(r.title),
        details: s(r.details),
        time: s(r.time),
        repeat: r.repeat,
        date: r.start_date,
        status: r.status,
        done,
        ...opt("auto", r.auto),
        ...opt("link", r.link),
        rev: n(r.rev) ?? 0,
      };
    case "reminder-approval":
      return {
        ...base,
        reminder_id: r.reminder_id,
        rev: n(r.rev) ?? 0,
        status: r.status,
        points: n(r.points) ?? 0,
        ...opt("tokens", n(r.tokens)),
        note: s(r.note),
        approved_on: s(r.approved_on),
      };
    case "husband-task":
      return {
        ...base,
        title: s(r.title),
        details: s(r.details),
        time: s(r.time),
        repeat: r.repeat,
        date: r.start_date,
        status: r.status,
        points: n(r.points) ?? 0,
        ...opt("auto", r.auto),
        ...opt("link", r.link),
      };
    case "husband-task-done":
      return { ...base, task_id: r.task_id, day: r.day, points: n(r.points) ?? 0 };
    case "wifely-favour":
      return {
        ...base,
        title: s(r.title),
        details: s(r.details),
        cost: n(r.cost) ?? 0,
        status: r.status,
      };
    case "favour-claim":
      return { ...base, favour_id: r.favour_id, title: s(r.title), cost: n(r.cost) ?? 0 };
    case "favour-given":
      return { ...base, claim_id: r.claim_id };
    case "pet-purchase":
      return { ...base, item: r.item, cost: n(r.cost) ?? 0 };
    case "us-entry":
      return { ...base, category: r.category, text: s(r.text), ...opt("photo", r.photo) };
    case "scott-report":
      return {
        ...base,
        report: s(r.report),
        generated_at: s(r.generated_at),
        entry_count: n(r.entry_count) ?? 0,
      };
    case "quote":
      return {
        ...base,
        excerpt: s(r.excerpt),
        question: s(r.question),
        where: { path: s(r.where_path), breadcrumb: s(r.where_breadcrumb) },
      };
    case "quote-reply":
      return { ...base, quote_id: r.quote_id, body: s(r.body) };
    case "bug-report":
      return {
        ...base,
        title: s(r.title),
        details: s(r.details),
        severity: r.severity,
        where: { path: s(r.where_path), breadcrumb: s(r.where_breadcrumb) },
        ...opt("photo", r.photo),
        ...(r.photo_failed === true ? { photo_failed: true } : {}),
        diagnostics: r.diagnostics ?? null,
        role: r.reporter_role,
        logged_at: s(r.logged_at),
        ...opt("key", r.bug_key),
        ...(r.kind === "feature" ? { kind: "feature" } : {}),
      };
    case "bug-status":
      return { ...base, report_id: r.report_id, status: r.status, by_role: r.by_role };
    case "position-unlock":
      return { ...base, position_id: r.position_id, name: s(r.name), category: r.category ?? null };
  }
}

/**
 * Table columns for one record written in the note format (switched couples only). Columns the
 * server sets (author, timestamps, reminder rev, favour claim title/cost, task-done points, pet
 * price, bug reporter role) are left out.
 */
export function jsonToRow(type: RecordType, x: J): Record<string, Json | null> {
  switch (type) {
    case "partner-alert":
      throw new Error("Share alerts from the Notify partner screen.");
    case "permission-request":
      return { act: s(x.act), message: s(x.message) };
    case "permission-answer":
      return {
        request_id: s(x.request_id),
        decision: s(x.decision),
        note: s(x.note),
        spot: str(x.spot),
        spot_other: str(x.spot_other),
      };
    case "permission-report":
      return {
        request_id: s(x.request_id),
        spot: s(x.spot),
        spot_other: str(x.spot_other),
        description: s(x.description),
        proof_path: pathOf(x.proof),
      };
    case "submission":
      return { occurrence_id: s(x.occurrence_id), text: s(x.text), photo: str(x.photo) };
    case "penance-submission":
      return { punishment_id: s(x.punishment_id), text: s(x.text), photo: str(x.photo) };
    case "penance-review":
      return { punishment_id: s(x.punishment_id), verdict: s(x.verdict), feedback: s(x.feedback) };
    case "calendar-entry":
      return {
        day: s(x.date),
        positions: s(x.positions),
        toys: s(x.toys),
        acts: s(x.acts),
        orgasm: s(x.orgasm),
        liked: s(x.liked),
        disliked: s(x.disliked),
        notes: s(x.notes),
        stress: n(x.stress),
        loved: n(x.loved),
        period: s(x.period) || "Not shared",
        photo: str(x.photo),
      };
    case "experience":
      return {
        category: s(x.category),
        status: s(x.status),
        date_text: s(x.date),
        notes: s(x.notes),
        photo: str(x.photo),
      };
    case "experience-review":
      return { entry_id: s(x.entry_id), feeling: s(x.feeling), notes: s(x.notes) };
    case "house-rule":
      return {
        title: s(x.title),
        body: s(x.body),
        category: s(x.category) || "Other",
        status: s(x.status) || "draft",
      };
    case "house-settings": {
      const e = record(x.economy);
      const p = record(x.penance);
      const pet = record(x.pet);
      const json = (v: unknown) => (v === undefined ? null : (v as Json));
      return {
        base_points: n(e.basePoints),
        bonus_points: n(e.bonusPoints),
        multipliers: json(e.multipliers),
        penance_categories: json(p.categories),
        penance_tiers: json(p.tiers),
        restitution: json(p.restitution),
        pet_full_hours: n(pet.fullHours),
        pet_xp_curve: n(pet.xpCurve),
        pet_hunger_alert: n(pet.hungerAlert),
        pet_food_value: n(pet.foodValue),
        reward_streams: json(x.rewards),
        penance_overrides: json(x.penances),
        task_difficulty: json(x.tasks),
        removed_ids: json(x.removed),
      };
    }
    case "good-girl-level":
      return { level: n(x.level), level_updated_at: str(x.updated_at) };
    case "daily-reminder":
      return {
        title: s(x.title),
        details: s(x.details),
        time: s(x.time),
        repeat: s(x.repeat) || "daily",
        start_date: s(x.date),
        status: x.status === "archived" ? "archived" : "active",
        auto: str(x.auto),
        link: str(x.link),
      };
    case "reminder-approval":
      return {
        reminder_id: s(x.reminder_id),
        rev: n(x.rev) ?? 0,
        status: s(x.status),
        points: n(x.points) ?? 0,
        tokens: n(x.tokens),
        note: s(x.note),
        approved_on: str(x.approved_on),
      };
    case "husband-task":
      return {
        title: s(x.title),
        details: s(x.details),
        time: s(x.time),
        repeat: s(x.repeat) || "daily",
        start_date: s(x.date),
        status: x.status === "archived" ? "archived" : "active",
        points: n(x.points) ?? 0,
        auto: str(x.auto),
        link: str(x.link),
      };
    case "husband-task-done":
      return { task_id: s(x.task_id), day: s(x.day) };
    case "wifely-favour":
      return {
        title: s(x.title),
        details: s(x.details),
        cost: n(x.cost) ?? 0,
        status: x.status === "archived" ? "archived" : "active",
      };
    case "favour-claim":
      return { favour_id: s(x.favour_id) };
    case "favour-given":
      return { claim_id: s(x.claim_id) };
    case "pet-purchase":
      return { item: s(x.item) };
    case "us-entry":
      return { category: s(x.category), text: s(x.text), photo: str(x.photo) };
    case "scott-report":
      return {
        report: s(x.report),
        generated_at: s(x.generated_at),
        entry_count: n(x.entry_count) ?? 0,
      };
    case "quote":
      return {
        excerpt: s(x.excerpt),
        question: s(x.question),
        where_path: str(where(x).path),
        where_breadcrumb: str(where(x).breadcrumb),
      };
    case "quote-reply":
      return { quote_id: s(x.quote_id), body: s(x.body) };
    case "bug-report":
      return {
        kind: x.kind === "feature" ? "feature" : "bug",
        title: s(x.title),
        details: s(x.details),
        severity: s(x.severity) || "broken",
        where_path: str(where(x).path),
        where_breadcrumb: str(where(x).breadcrumb),
        photo: str(x.photo),
        photo_failed: x.photo_failed === true,
        diagnostics: (x.diagnostics as Json) ?? null,
        logged_at: str(x.logged_at),
        bug_key: str(x.key),
      };
    case "bug-status":
      return { report_id: s(x.report_id), status: s(x.status) };
    case "position-unlock":
      return { position_id: s(x.position_id), name: s(x.name), category: str(x.category) };
  }
}

/** Reminder columns a save may change (anything else is a tick, stored as a completion row). */
export const REMINDER_CONTENT = [
  "title",
  "details",
  "time",
  "repeat",
  "start_date",
  "status",
  "auto",
  "link",
] as const;
