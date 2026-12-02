import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { supabase } from "./client";
import { markDirty } from "./records";
/** Each preset: the line your partner sees, plus a short description shown when choosing it. */
export const ALERT_OPTIONS = [
  {
    key: "masturbation",
    label: "I masturbated",
    blurb: "A little solo fun — confessed, not hidden.",
  },
  { key: "orgasm", label: "I just orgasmed", blurb: "Just came undone. You’re the first to know." },
  {
    key: "touch",
    label: "I want to be touched",
    blurb: "Skin-hungry. Hands wanted — preferably yours.",
  },
  { key: "cuddle", label: "I’d love a cuddle", blurb: "Arms open, no agenda. Just hold me." },
  { key: "kiss", label: "I want a kiss", blurb: "One kiss. Maybe more. Come find me." },
  { key: "miss_you", label: "I miss you", blurb: "The room feels too quiet without you." },
  { key: "thinking", label: "I’m thinking of you", blurb: "You’re on my mind — no reason needed." },
  {
    key: "playful",
    label: "I’m feeling playful",
    blurb: "Mischief is brewing. Consider yourself warned.",
  },
  {
    key: "time",
    label: "I’d love some time together",
    blurb: "Let’s steal a little time, just us two.",
  },
  { key: "support", label: "I need reassurance", blurb: "Tell me we’re okay. I need to hear it." },
  {
    key: "aftercare",
    label: "I’d like some aftercare",
    blurb: "Soft voice, warm blanket, stay close.",
  },
  {
    key: "space",
    label: "I need a little space",
    blurb: "Nothing’s wrong — I just need a breather.",
  },
  { key: "talk", label: "Can we talk?", blurb: "Something’s on my mind. Find me when you can." },
  { key: "custom", label: "Something else", blurb: "Say it in your own words below." },
] as const;
export type AlertKey = (typeof ALERT_OPTIONS)[number]["key"];
export type PartnerAlert = {
  type: "partner-alert";
  version: 1 | 2;
  event: AlertKey;
  message: string;
  notes: string;
  proof?: { path: string };
};
export function alertData(body: string): PartnerAlert | null {
  try {
    const x = JSON.parse(body);
    return x?.type === "partner-alert" &&
      (x.version === 1 ||
        (x.version === 2 &&
          !!x.message?.trim() &&
          (x.proof === undefined || x.proof === null || typeof x.proof?.path === "string"))) &&
      ALERT_OPTIONS.some((a) => a.key === x.event) &&
      typeof x.message === "string" &&
      typeof x.notes === "string"
      ? (x as PartnerAlert)
      : null;
  } catch {
    return null;
  }
}
/** Replace (not intersect) the generated entries: generated RPC args can't express SQL nulls. */
type AlertFunctions = {
  bm_register_partner_alert: {
    Args: {
      relationship_id: string;
      alert_id: string;
      event: string;
      description: string;
      /** Optional: text-only alerts send null. */
      proof_path: string | null;
    };
    Returns: Json;
  };
  bm_partner_alert_capabilities: { Args: { relationship_id: string }; Returns: Json };
};
type AlertDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], keyof AlertFunctions> & AlertFunctions;
  };
};
const client = supabase as unknown as SupabaseClient<AlertDatabase>;
export async function alertCapabilities(rid: string) {
  const r = await client.rpc("bm_partner_alert_capabilities", { relationship_id: rid });
  if (r.error) {
    if (r.error.code === "PGRST202")
      return {
        email: false,
        dispatch: false,
        proof: false,
        permissionProof: false,
        textOnly: false,
      };
    throw new Error("Couldn’t check notification availability. Refresh to try again.");
  }
  const x = r.data;
  return {
    email: !!x && typeof x === "object" && !Array.isArray(x) && x.email_available === true,
    dispatch: true,
    proof: !!x && typeof x === "object" && !Array.isArray(x) && x.proof_available === true,
    permissionProof:
      !!x && typeof x === "object" && !Array.isArray(x) && x.permission_proof_available === true,
    /** True once the backend accepts alerts without a photo (shipped). */
    textOnly: !!x && typeof x === "object" && !Array.isArray(x) && x.text_only_available === true,
  };
}
export async function saveAlert(
  rid: string,
  id: string,
  event: AlertKey,
  message: string,
  proofPath: string | null,
) {
  if (!ALERT_OPTIONS.some((x) => x.key === event)) throw new Error("Choose an update first.");
  if (!message.trim()) throw new Error("Add a few words before sharing your alert.");
  if (message.trim().length > 600) throw new Error("Keep your message under 600 characters.");
  const r = await client.rpc("bm_register_partner_alert", {
    relationship_id: rid,
    alert_id: id,
    event,
    description: message.trim(),
    proof_path: proofPath,
  });
  if (r.error)
    throw new Error(
      r.error.code === "PGRST202"
        ? "Alerts are still being set up. No alert was created."
        : !proofPath && /proof|photo/i.test(r.error.message)
          ? "Text-only alerts aren’t switched on yet — add a photo for now. Nothing was sent."
          : (refusal(r.error) ??
            "Your alert wasn’t confirmed. Tap again — it won’t create a duplicate."),
    );
  // Stored as a note or straight in bm_alerts, depending on the couple's engine.
  markDirty("bm_alerts");
  markDirty("bm_notes");
  const x = r.data;
  if (!x || typeof x !== "object" || Array.isArray(x) || x.alert_id !== id)
    throw new Error("Your alert wasn’t confirmed. Retry the same update.");
}
export async function dispatchAlert(id: string, email: boolean) {
  const r = await supabase.functions.invoke("notify-partner", { body: { alert_id: id, email } });
  if (r.error)
    throw new Error(
      "Your update is saved in Alerts, but the notification wasn’t confirmed. Retry uses the same update.",
    );
  const x = r.data as { logged?: boolean; email_status?: string } | null;
  if (
    x?.logged !== true ||
    !["not_requested", "queued", "sent", "failed", "unavailable"].includes(x.email_status ?? "")
  )
    throw new Error("Your update is saved, but notification status couldn’t be confirmed.");
  return x.email_status;
}

/** A permanent backend refusal, worded for people; null when a retry may help. */
function refusal(error: { code?: string; message?: string }) {
  if (error.code === "22023" && error.message) return error.message.replace(/\.?$/, ".");
  if (error.code === "42501")
    return "That’s not possible right now — your shared space may have closed. Refresh and check.";
  return null;
}
