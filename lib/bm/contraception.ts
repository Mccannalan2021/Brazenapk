import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { supabase } from "./client";
export const METHODS = [
  { key: "external_condom", label: "External condoms", group: "Barrier methods" },
  { key: "internal_condom", label: "Internal condoms", group: "Barrier methods" },
  { key: "diaphragm_cap", label: "Diaphragm or cervical cap", group: "Barrier methods" },
  { key: "sponge", label: "Contraceptive sponge", group: "Barrier methods" },
  { key: "spermicide", label: "Spermicide", group: "Barrier methods" },
  { key: "combined_pill", label: "Combined pill", group: "Hormonal methods" },
  { key: "progestogen_pill", label: "Progestogen-only pill", group: "Hormonal methods" },
  { key: "patch", label: "Patch", group: "Hormonal methods" },
  { key: "ring", label: "Vaginal ring", group: "Hormonal methods" },
  { key: "injection", label: "Injection", group: "Hormonal methods" },
  { key: "implant", label: "Implant", group: "Longer-term methods" },
  { key: "hormonal_iud", label: "Hormonal coil (IUD / IUS)", group: "Longer-term methods" },
  { key: "copper_iud", label: "Copper coil (IUD)", group: "Longer-term methods" },
  { key: "sterilisation", label: "Sterilisation or vasectomy", group: "Longer-term methods" },
  {
    key: "fertility_awareness",
    label: "Natural cycle planning",
    group: "Other approaches",
    hint: "Fertility awareness needs careful tracking and guidance. This app doesn’t predict fertile or safe days.",
  },
  {
    key: "withdrawal",
    label: "Pulling out",
    group: "Other approaches",
    hint: "Withdrawal can fail and doesn’t protect against STIs.",
  },
  {
    key: "none",
    label: "Winging it (no contraception)",
    group: "Other approaches",
    hint: "This is not birth control. Pregnancy can happen.",
  },
  { key: "other", label: "Other method", group: "Other approaches" },
] as const;
export type MethodKey = (typeof METHODS)[number]["key"];
export type ContraceptionProposal = {
  id: string;
  revision: number;
  methods: MethodKey[];
  note: string;
  status: "pending" | "approved" | "changes_requested";
  feedback: string;
  submitted_at: string;
  reviewed_at: string | null;
};
export type ContraceptionState = { proposal: ContraceptionProposal | null };
type ContraceptionDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      bm_contraception_status: { Args: { relationship_id: string }; Returns: Json };
      bm_propose_contraception: {
        Args: { relationship_id: string; methods: string[]; note: string };
        Returns: Json;
      };
      bm_review_contraception: {
        Args: {
          relationship_id: string;
          proposal_id: string;
          revision: number;
          approved: boolean;
          feedback: string;
        };
        Returns: Json;
      };
    };
  };
};
// Intended contract: Supabase Backend task 604ae3bbe3. Review roles/version checks live on server.
const client = supabase as unknown as SupabaseClient<ContraceptionDatabase>;
export const contraceptionNotReady = (e: { code?: string; message?: string }) =>
  e.code === "PGRST202" ||
  /could not find the function.*bm_(contraception_status|propose_contraception|review_contraception)/i.test(
    e.message ?? "",
  );
export function parseContraception(raw: Json): ContraceptionState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Your contraception plan couldn’t be confirmed. Refresh to try again.");
  if (raw.proposal === null) return { proposal: null };
  const p = raw.proposal;
  if (
    !p ||
    typeof p !== "object" ||
    Array.isArray(p) ||
    typeof p.id !== "string" ||
    typeof p.revision !== "number" ||
    !Number.isInteger(p.revision) ||
    p.revision < 1 ||
    !Array.isArray(p.methods) ||
    !p.methods.length ||
    !p.methods.every((k) => METHODS.some((m) => m.key === k)) ||
    typeof p.note !== "string" ||
    typeof p.feedback !== "string" ||
    !["pending", "approved", "changes_requested"].includes(String(p.status)) ||
    typeof p.submitted_at !== "string" ||
    !(p.reviewed_at === null || typeof p.reviewed_at === "string") ||
    (p.status !== "pending" && !p.feedback.trim())
  )
    throw new Error("Your contraception plan couldn’t be confirmed. Refresh to try again.");
  return { proposal: p as unknown as ContraceptionProposal };
}
export async function contraceptionStatus(rid: string) {
  const r = await client.rpc("bm_contraception_status", { relationship_id: rid });
  if (r.error) throw r.error;
  return parseContraception(r.data);
}
export async function proposeContraception(rid: string, methods: MethodKey[], note: string) {
  if (!methods.length) throw new Error("Choose at least one method first.");
  if (methods.includes("none") && methods.length > 1)
    throw new Error(
      "Winging it means no contraception. Choose it on its own, or select your methods instead.",
    );
  const r = await client.rpc("bm_propose_contraception", {
    relationship_id: rid,
    methods,
    note: note.trim(),
  });
  if (r.error)
    throw new Error(
      refusal(r.error) ?? "Your proposal wasn’t confirmed. Refresh before trying again.",
    );
  return parseContraception(r.data);
}
export async function reviewContraception(
  rid: string,
  p: ContraceptionProposal,
  approved: boolean,
  feedback: string,
) {
  if (!feedback.trim()) throw new Error("Add feedback before approving or requesting changes.");
  const r = await client.rpc("bm_review_contraception", {
    relationship_id: rid,
    proposal_id: p.id,
    revision: p.revision,
    approved,
    feedback: feedback.trim(),
  });
  if (r.error)
    throw new Error(
      refusal(r.error) ??
        "Your review wasn’t confirmed. Refresh to check whether the proposal changed, then try again.",
    );
  return parseContraception(r.data);
}

/** A permanent backend refusal, worded for people; null when a retry may help. */
function refusal(error: { code?: string; message?: string }) {
  if (error.code === "22023" && error.message) return error.message.replace(/\.?$/, ".");
  if (error.code === "42501")
    return "That’s not possible right now — your shared space may have closed. Refresh and check.";
  return null;
}
