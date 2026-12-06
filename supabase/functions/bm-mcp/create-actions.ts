/** Create only records the existing app already supports. No service-role credentials,
 * arbitrary table names, relationship IDs, raw SQL, or client-supplied authors. */
type Args = Record<string, unknown>;
export type RelationshipContext = {
  relationship_id: string;
  role: string;
  members: { user_id: string; role: string }[];
};
const str = (description: string, maxLength: number) => ({ type: "string", description, maxLength });
const integer = (description: string, minimum: number, maximum: number) => ({ type: "integer", description, minimum, maximum });
const choice = (values: string[], description: string) => ({ type: "string", enum: values, description });
const requestId = { type: "string", format: "uuid", description: "Generate one UUID for each user-requested item; reuse it if retrying that same creation." };
const common = { request_id: requestId, title: str("Item title", 160) };
const frequencies = ["once", "daily", "weekly", "weekdays", "weekends", "custom"];
const repeats = ["once", "daily", "weekdays", "weekends"];
function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return {
    name, description: description + " Only call for an explicit user request to create this item. Do not infer or silently invent missing required values.",
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  };
}
export const createTools = [
  tool("app_create_task", "Create a normal task or repeating habit in the existing Tasks screen. Uses the same husband-side editor authorization as the app; no punishment or automatic enforcement is added.", {
    ...common, description: str("Task instructions", 10000),
    due_at: { type: "string", format: "date-time", description: "Due date and time including timezone offset" },
    timezone: str("IANA time zone, for example America/Edmonton", 100),
    frequency: choice(frequencies, "Repeat schedule; defaults to once"),
    interval_days: integer("Required only for custom repeat", 1, 365),
    points: integer("Optional task points, default zero", 0, 1000000),
    reminder_minutes: integer("Optional minutes before the deadline", 0, 10080),
  }, ["request_id", "title", "due_at", "timezone"]),
  tool("app_create_reward", "Create a reward using the existing Rewards editor's permissions. Does not directly change balances or approve claims.", {
    ...common, description: str("Reward description", 10000),
    cost: integer("Cost in the selected currency", 1, 1000000),
    stream: choice(["life", "pet"], "Life points or pet tokens; defaults to life"),
    availability_limit: integer("Optional maximum availability", 1, 1000000),
  }, ["request_id", "title", "cost"]),
  tool("app_create_reminder", "Create a reminder on the signed-in user's own checklist. Existing approval and lock rules still apply; it does not mark the item complete or promise a push notification.", {
    request_id: requestId, title: str("Reminder title", 120), details: str("Reminder details", 600),
    date: { type: "string", format: "date", description: "Local start date YYYY-MM-DD" },
    time: str("Local HH:MM in 24-hour format, or blank for any time", 5),
    repeat: choice(repeats, "Repeat schedule; defaults to once"),
  }, ["request_id", "title", "date"]),
  tool("app_create_shared_note", "Write a plain-text shared note visible to both partners. For private journal notes, use the existing journal action instead.", {
    ...common, body: str("Plain-text note", 20000),
  }, ["request_id", "title", "body"]),
  tool("app_create_album", "Create an empty shared photo album. This does not upload any files. Before retrying after a network error, check whether the album already exists.", {
    title: str("Album title", 80),
  }, ["title"]),
];
export function isCreateTool(value: unknown): value is string {
  return typeof value === "string" && createTools.some(t => t.name === value);
}
function text(a: Args, key: string, max: number, required = true) {
  if (!Object.hasOwn(a, key) && !required) return "";
  const v = a[key];
  if (typeof v !== "string" || v.length > max || (required && !v.trim())) throw new Error("Invalid " + key);
  return v.trim();
}
function number(a: Args, key: string, lo: number, hi: number, fallback: number | null) {
  if (!Object.hasOwn(a, key)) return fallback;
  const v = a[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi) throw new Error("Invalid " + key);
  return v;
}
function option(a: Args, key: string, values: string[], fallback: string) {
  if (!Object.hasOwn(a, key)) return fallback;
  const v = a[key];
  if (typeof v !== "string" || !values.includes(v)) throw new Error("Invalid " + key);
  return v;
}
function uuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
function dateOnly(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error("Use a valid date (YYYY-MM-DD).");
  const ms = Date.parse(v + "T00:00:00Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== v) throw new Error("Use a real calendar date.");
  return v;
}
type Plan =
  | { kind: "insert"; table: "bm_habits" | "bm_rewards" | "bm_reminders" | "bm_notes"; values: Args }
  | { kind: "album"; values: { album_id: null; title: string; archived: false } };
export function prepareCreation(name: string, a: Args, ctx: RelationshipContext | null, uid: string): Plan {
  const spec = createTools.find(t => t.name === name);
  if (!spec || !a || typeof a !== "object" || Array.isArray(a)) throw new Error("Unknown creation action.");
  for (const key of Object.keys(a)) if (!Object.hasOwn(spec.inputSchema.properties, key)) throw new Error("Unsupported parameter: " + key);
  for (const key of spec.inputSchema.required) if (!Object.hasOwn(a, key)) throw new Error("Missing required parameter: " + key);
  if (!uuid(uid) || !ctx || !uuid(ctx.relationship_id) || !Array.isArray(ctx.members) ||
      !ctx.members.some(m => m.user_id === uid && m.role === ctx.role)) throw new Error("An active relationship is required.");
  if (name === "app_create_album") return { kind: "album", values: { album_id: null, title: text(a, "title", 80), archived: false } };
  if (!uuid(a.request_id)) throw new Error("request_id must be a UUID.");
  const base = { id: a.request_id, relationship_id: ctx.relationship_id };
  if (name === "app_create_task" || name === "app_create_reward") {
    // Match the editor's role check, in addition to the database's own guard and RLS.
    if (ctx.role !== "husband") throw new Error("This action requires the same husband-side permission as the in-app editor.");
    const assignee = ctx.members.find(m => m.role === "wife");
    const fields = { ...base, created_by: uid, assigned_to: assignee?.user_id ?? null,
      title: text(a, "title", 160), description: text(a, "description", 10000, false), active: true };
    if (name === "app_create_reward") {
      const stream = option(a, "stream", ["life", "pet"], "life");
      return { kind: "insert", table: "bm_rewards", values: { ...fields, stream,
        currency: stream === "pet" ? "tokens" : "points",
        cost: number(a, "cost", 1, 1000000, null),
        availability_limit: number(a, "availability_limit", 1, 1000000, null) } };
    }
    const due = text(a, "due_at", 50);
    if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(due) || !Number.isFinite(Date.parse(due)))
      throw new Error("due_at must include a real date, time and timezone offset.");
    dateOnly(due.slice(0, 10));
    const timezone = text(a, "timezone", 100);
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { throw new Error("Invalid IANA timezone."); }
    const frequency = option(a, "frequency", frequencies, "once");
    const interval = number(a, "interval_days", 1, 365, null);
    if ((frequency === "custom") !== (interval !== null)) throw new Error("interval_days is required only for custom frequency.");
    return { kind: "insert", table: "bm_habits", values: { ...fields,
      due_at: new Date(due).toISOString(), timezone, frequency, interval_days: interval,
      points: number(a, "points", 0, 1000000, 0), reminder_minutes: number(a, "reminder_minutes", 0, 10080, null),
      penance_title: null, penance_instructions: "", penance_tier: null, deadline_enabled: false } };
  }
  if (name === "app_create_reminder") {
    const title = text(a, "title", 120);
    const time = text(a, "time", 5, false);
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Use HH:MM (24-hour time).");
    return { kind: "insert", table: "bm_reminders", values: { ...base, author_id: uid, note_title: title, title,
      details: text(a, "details", 600, false), time, repeat: option(a, "repeat", repeats, "once"),
      start_date: dateOnly(text(a, "date", 10)), status: "active", auto: null, link: null } };
  }
  if (name === "app_create_shared_note") {
    const body = text(a, "body", 20000);
    // Prevent this plain-text route from being used to smuggle structured records.
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { /* ordinary note */ }
    if (parsed && typeof parsed === "object" && Object.hasOwn(parsed, "type")) throw new Error("Use an approved structured action, not a JSON note.");
    return { kind: "insert", table: "bm_notes", values: { ...base, author_id: uid, title: text(a, "title", 160), body } };
  }
  throw new Error("Unknown creation action.");
}
