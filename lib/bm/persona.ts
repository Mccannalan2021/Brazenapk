import { useBM } from "./provider";
import { patchDesireAnswers, useDesire } from "./desire";
import { checkInKey } from "./check-in";
import { HOST_NAME } from "./host-name";
import { assertResult, supabase } from "./client";

/**
 * Who answers in the AI chat (/host): Scott or Isabel (an AI imitation of how the Wife texts, written with her
 * knowledge). Everyone is asked once, the first time the chat opens; the answer is a Preferences setting saved
 * in their own desire answers (`check_in:{rid}/ai_persona`), so it follows them across devices. The voice lives in bm-host
 * (`persona` in the request, docs/backend/isabel-persona.md); a server without it answers as Scott and
 * leaves `persona` out of its reply, which the chat shows.
 */
export type Persona = "scott" | "isabel";

export const PERSONAS: Record<
  Persona,
  { name: string; icon: "Sparkles" | "Heart"; blurb: string; blurbForHer?: string; placeholder: string }
> = {
  scott: {
    name: HOST_NAME,
    icon: "Sparkles",
    blurb: "Your smooth-talking confidant. Low voice, knowing smile, a little too into you.",
    placeholder: "Tell " + HOST_NAME + " a secret…",
  },
  isabel: {
    name: "Isabel",
    icon: "Heart",
    blurb: "The bot version of her. Short texts, lots of 😭, and she flirts hard — just don’t tell her husband.",
    blurbForHer: "Your bot twin. Short texts, lots of 😭, all the gossip — just don’t tell your husband.",
    placeholder: "Text Isabel…",
  },
};

const personaKey = (rid: string) => checkInKey(rid) + "/ai_persona";

/** This partner's saved pick; `asked` is false until they've chosen once. */
export function usePersona() {
  const bm = useBM();
  const desire = useDesire();
  const rid = bm.relationship?.partner_joined ? bm.relationship.relationship_id : "";
  const uid = bm.session?.user.id ?? "";
  const saved = rid ? desire.mine?.answers?.[personaKey(rid)] : undefined;
  // Without a link or a desire table there's nowhere to save it: Scott, and don't ask.
  const canSave = !!rid && !desire.unavailable;
  return {
    persona: (saved === "isabel" ? "isabel" : "scott") as Persona,
    asked: !canSave || saved === "scott" || saved === "isabel",
    loading: desire.loading,
    canSave,
    blurb: (p: Persona) =>
      (bm.relationship?.role === "wife" && PERSONAS[p].blurbForHer) || PERSONAS[p].blurb,
    choose: async (p: Persona) => {
      if (!canSave) throw new Error("Link with your partner first.");
      await patchDesireAnswers(uid, { [personaKey(rid)]: p });
      await desire.reload();
    },
  };
}

/**
 * Wipes what the bots remember about this user (backend bm_ai_memory, 20261024230558): both Scott and Isabel start
 * over as if meeting them for the first time. Their chats, profile and the couple's data are untouched.
 */
export async function forgetMemories() {
  assertResult(await supabase.rpc("bm_ai_memory_forget", {}));
}
