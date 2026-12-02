import { randomUUID } from "expo-crypto";
import { useBM } from "./provider";
import { useData } from "./data";
import { type Note, insertNote, notesOfType, notifyAboutNote, updateNote } from "./notes";

/**
 * House rules: standing rules the Husband sets (posture, attire, greetings, bedtime check-ins…).
 * Each rule is one Husband-authored bm_notes row with JSON
 *   {type:"house-rule", version:1, title, body, category, status}
 * RLS: both members read, only the author edits, nobody deletes — so rules are archived, never
 * removed. Rows written by anyone other than the Husband are ignored.
 */
export type RuleStatus = "draft" | "active" | "archived";
export type HouseRule = {
  type: "house-rule";
  version: 1;
  title: string;
  body: string;
  category: string;
  status: RuleStatus;
};
export const RULE_TITLE_MAX = 120;
export const RULE_BODY_MAX = 1000;
export const RULE_CATEGORY_MAX = 40;
export const RULE_CATEGORIES = [
  "Posture",
  "Attire",
  "Greetings",
  "Bedtime",
  "Speech",
  "Service",
  "Rituals",
  "Other",
];
export const RULE_STATUS: { key: RuleStatus; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "draft", label: "Drafts" },
  { key: "archived", label: "Archived" },
];

export function parseRule(x: Record<string, unknown>): HouseRule | null {
  if (x.type !== "house-rule") return null;
  const title = typeof x.title === "string" ? x.title.trim().slice(0, RULE_TITLE_MAX) : "";
  if (!title) return null;
  const status: RuleStatus =
    x.status === "active" || x.status === "archived" ? x.status : "draft";
  return {
    type: "house-rule",
    version: 1,
    title,
    body: typeof x.body === "string" ? x.body.trim().slice(0, RULE_BODY_MAX) : "",
    category:
      typeof x.category === "string" && x.category.trim()
        ? x.category.trim().slice(0, RULE_CATEGORY_MAX)
        : "Other",
    status,
  };
}

export type RuleRow = { note: Note; data: HouseRule };

/** Only rules he wrote count; newest first within each status. */
export function useHouseRules() {
  const bm = useBM();
  const d = useData("records");
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const rules = notesOfType(d.notes, "house-rule", parseRule).filter(
    (r) => !!husbandId && r.note.author_id === husbandId,
  );
  const canEdit = bm.relationship?.role === "husband";

  /** Husband only. `id` null creates a rule; otherwise updates his existing one. */
  async function save(id: string | null, rule: Omit<HouseRule, "type" | "version">) {
    const rid = bm.relationship?.relationship_id;
    const uid = bm.session?.user.id;
    if (!rid || !uid || !canEdit) throw new Error("Only he can write the house rules.");
    const title = rule.title.replace(/\s+/g, " ").trim();
    if (!title) throw new Error("Give the rule a short title.");
    if (title.length > RULE_TITLE_MAX)
      throw new Error("Keep the title under " + RULE_TITLE_MAX + " characters.");
    if (rule.body.trim().length > RULE_BODY_MAX)
      throw new Error("Keep the details under " + RULE_BODY_MAX + " characters.");
    const data: HouseRule = {
      type: "house-rule",
      version: 1,
      title,
      body: rule.body.trim(),
      category: rule.category.trim().slice(0, RULE_CATEGORY_MAX) || "Other",
      status: rule.status,
    };
    const before = id ? rules.find((r) => r.note.id === id)?.data : undefined;
    const noteId = id ?? randomUUID();
    if (id) await updateNote(id, "House rule", data);
    else await insertNote(rid, uid, noteId, "House rule", data);
    // Let her know when a rule takes effect (silently skipped if the backend doesn't know the type).
    if (data.status === "active" && before?.status !== "active")
      void notifyAboutNote(noteId).catch(() => false);
    await bm.refresh();
  }

  return { rules, canEdit, save, loaded: d.ready };
}
