import type { Card, Entry, ForWhom } from "./library";
import {
  categories,
  durationLabel,
  validPrompt,
  validSequence,
  type LivePrompt,
  type LiveSequence,
} from "./live-play-prompts";

// Store readable ideas in the couple's existing library. The RPC owns authorship and edit rights.
export const templateCategory = "Guided Play template";
export const sharedStepLimit = 20;
const prefix = "Guided Play · ";
const separator = " · ";
const assignee = { both: "both", wife: "her", husband: "him" } as const;
const roles = { both: "both", her: "wife", him: "husband" } as const;
const base = {
  section: "rituals",
  intensity: 2,
  gear: [] as string[],
  softer: "",
  harder: "",
  safety: "Check in before starting. Either of you can skip, pause or stop at any time.",
};

export function isGuidedCard(card: Card) {
  return (
    card.custom &&
    card.section === base.section &&
    (card.category === templateCategory || card.category.startsWith(prefix))
  );
}

function timing(p: LivePrompt) {
  // Custom voice IDs and recordings belong to the creator alone.
  const voice = ["female", "male"].includes(p.narrator) ? p.narrator : "silent";
  return [durationLabel(p.seconds), voice, (p.countdownBeep ?? 0) + "s beep"].join(separator);
}

export function promptIdea(p: LivePrompt, id: string) {
  if (!validPrompt(p) || !categories.includes(p.category))
    throw Error("Check the prompt and its category.");
  return {
    ...base,
    entry_id: id,
    category: prefix + p.category,
    name: Array.from(p.text.trim().replace(/\s+/g, " ")).slice(0, 80).join(""),
    description: p.text.trim(),
    time_needed: timing(p),
    for_whom: assignee[p.partner],
    steps: [],
  };
}

function parsePrompt(id: string, text: string, category: string, role: string, time: string) {
  const match = /^(\d{1,3}):([0-5]\d) · (silent|female|male) · (0|3|5|10)s beep$/.exec(time);
  if (!match || !categories.includes(category)) return null;
  const p = {
    id,
    text,
    category,
    partner: role,
    seconds: Number(match[1]) * 60 + Number(match[2]),
    narrator: match[3],
    countdownBeep: Number(match[4]),
  };
  return validPrompt(p) ? p : null;
}

export function readSharedPrompt(card: Card) {
  if (!isGuidedCard(card) || !card.category.startsWith(prefix)) return null;
  return parsePrompt(
    "shared-" + card.id,
    card.description,
    card.category.slice(prefix.length),
    roles[card.for_whom],
    card.time_needed,
  );
}

export function templateIdea(seq: LiveSequence) {
  if (
    !validSequence(seq) ||
    seq.steps.length > sharedStepLimit ||
    seq.steps.some((p) => !categories.includes(p.category))
  ) {
    throw Error("Use 1–20 complete prompts in a shared template.");
  }
  return {
    ...base,
    entry_id: seq.id,
    category: templateCategory,
    name: seq.name.trim(),
    description: seq.steps.length + " timed prompts for Custom Guided Play",
    time_needed: durationLabel(seq.steps.reduce((sum, p) => sum + p.seconds, 0)),
    for_whom: "both" as ForWhom,
    steps: seq.steps.map(
      (p) => [p.partner, p.category, timing(p)].join(separator) + "\n" + p.text.trim(),
    ),
  };
}

export function readSharedTemplate(card: Entry): LiveSequence {
  const error = Error("This template is incomplete. Check the steps in the BDSM Library.");
  if (
    !isGuidedCard(card) ||
    card.category !== templateCategory ||
    !Array.isArray(card.steps) ||
    card.steps.length > sharedStepLimit
  )
    throw error;
  const steps = card.steps.map((step, index) => {
    const line = step.indexOf("\n");
    const [role, category, ...time] = step.slice(0, line).split(separator);
    const prompt =
      line > 0 &&
      parsePrompt(String(index), step.slice(line + 1), category, role, time.join(separator));
    if (!prompt) throw error;
    return prompt;
  });
  const seq = { id: card.id, name: card.name, steps };
  if (!validSequence(seq)) throw error;
  return seq;
}
