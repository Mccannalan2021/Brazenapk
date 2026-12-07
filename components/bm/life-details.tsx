import React, { useState } from "react";
import { View } from "react-native";
import { randomUUID } from "expo-crypto";
import { useBM } from "~/lib/bm/provider";
import { patchDesireAnswers, useDesire } from "~/lib/bm/desire";
import { Action, Card, Choice, DoneFold, ErrorBox, Field, Hint, MenuGroup, NavigationRow, Sheet, Text, useAction } from "./ui";

type Mode = "profile" | "family";
type Entry = { id: string; category: string; title: string; detail: string; done: boolean };
const PROFILE = ["Favourites", "Handle with care", "My ridiculous side", "How to love me", "Dreams & ambitions"];
const FAMILY = ["Home & housing", "Children & parenting", "Money & savings", "School & routines", "Health & wellbeing", "Work & career", "Family time & travel", "Long-term plans"];
const PROMPTS: Record<string, string[]> = {
  "Favourites": ["My emergency snack", "Songs I never skip", "My ideal day", "Favourite meal"],
  "Handle with care": ["How to comfort me", "My signs of overwhelm", "What helps me recharge"],
  "My ridiculous side": ["My most irrational enemy", "My unnecessary talent", "How to tell I need a nap", "My guilty pleasure"],
  "How to love me": ["Little gestures that matter", "My favourite compliment", "How to reconnect after an argument"],
  "Dreams & ambitions": ["A skill I want to learn", "My dream trip", "My biggest personal goal"],
};
const LIMIT = 20;
const PAGE = 6;
function readEntries(answers: Record<string, string> | undefined, prefix: string): Entry[] {
  if (!answers || !prefix) return [];
  const out: Entry[] = [];
  for (const [key, raw] of Object.entries(answers)) {
    if (!key.startsWith(prefix)) continue;
    try {
      const v = JSON.parse(raw) as Partial<Entry> | null;
      if (!v || typeof v.title !== "string" || typeof v.category !== "string" || typeof v.detail !== "string") continue;
      out.push({ id: key.slice(prefix.length), title: v.title, category: v.category, detail: v.detail, done: v.done === true });
    } catch { /* Ignore malformed values without overwriting them. */ }
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
}
/** Optional, relationship-scoped entries on each author's existing desire-map row.
 * The linked partner can read; only the author edits. No new tables or grants.
 */
export function LifeDetails({ mode, partnerOnly = false }: { mode: Mode; partnerOnly?: boolean }) {
  const bm = useBM();
  const desire = useDesire();
  const rid = bm.relationship?.relationship_id;
  const uid = bm.session?.user.id;
  const prefix = rid ? "life_" + mode + ":" + rid + ":" : "";
  const family = mode === "family";
  const categories = family ? FAMILY : PROFILE;
  const title = family ? "Our family life" : "The little things about me";
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [draft, setDraft] = useState<Entry | null>(null);
  const [archived, setArchived] = useState(false);
  const [count, setCount] = useState(PAGE);
  const [archiveCount, setArchiveCount] = useState(PAGE);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const action = useAction();
  const mine = readEntries(desire.mine?.answers, prefix);
  const theirs = readEntries(desire.theirs?.answers, prefix);
  const rows = [...(!partnerOnly ? mine.map(entry => ({ entry, own: true })) : []), ...(family || partnerOnly ? theirs.map(entry => ({ entry, own: false })) : [])];
  const filters = ["All", ...new Set([...categories, ...rows.map(r => r.entry.category)])];
  const filtered = rows.filter(r => category === "All" || r.entry.category === category);
  const active = filtered.filter(r => !r.entry.done);
  const done = filtered.filter(r => r.entry.done);
  const canEdit = !partnerOnly && !!uid && !!prefix && desire.ready && !desire.unavailable && !desire.error;
  function begin(entry?: Entry, prompt?: string) {
    action.clear(); setConfirmRemove(false);
    setDraft(entry ?? { id: randomUUID(), category: category === "All" ? categories[0] : category, title: prompt ?? "", detail: "", done: false });
  }
  async function write(entry: Entry, remove = false) {
    if (!canEdit || !uid || !prefix) throw new Error("Reload before editing.");
    const exists = mine.some(x => x.id === entry.id);
    if (!exists && (remove || mine.length >= LIMIT)) throw new Error("You can keep up to " + LIMIT + " entries per section. Edit or remove an old entry first.");
    const clean = { ...entry, category: entry.category.trim().slice(0, 48), title: entry.title.trim().slice(0, 80), detail: entry.detail.trim().slice(0, 300), done: family && entry.done };
    if (!remove && (!clean.title || !clean.category)) throw new Error("Enter a title and category.");
    const raw = JSON.stringify(clean);
    if (!remove && new TextEncoder().encode(raw).length > 600) throw new Error("Shorten this entry a little before saving.");
    await patchDesireAnswers(uid, { [prefix + entry.id]: remove ? null : raw });
    await desire.reload();
    setDraft(null); setConfirmRemove(false); action.setMessage(remove ? "Removed." : "Saved.");
  }
  function row({entry, own}: {entry: Entry; own: boolean}) {
    return <Card key={(own ? "mine:" : "theirs:") + entry.id}><Text className="text-caption text-tertiary">{entry.category + (family ? own ? " · Your entry" : " · Partner’s entry" : "")}</Text><Text className="text-h5">{entry.title}</Text>{!!entry.detail && <Text className="text-body leading-6">{entry.detail}</Text>}{own && canEdit && <Action secondary label="Edit" disabled={action.busy} onPress={() => begin(entry)} />}</Card>;
  }
  return <>
    <MenuGroup><NavigationRow title={title} subtitle={family ? "Home, parenting, money, health, goals and more" : rows.length ? rows.length + " personal answers" : "Favourites, quirks, dreams and comfort"} icon={family ? "HeartHandshake" : "Heart"} onPress={() => { setOpen(true); setDraft(null); setCategory("All"); setCount(PAGE); setArchiveCount(PAGE); setArchived(false); action.clear(); }} /></MenuGroup>
    <Sheet open={open} onClose={() => { if (!action.busy) { setOpen(false); setDraft(null); } }} title={draft ? (family ? "Edit family plan" : "Personal answer") : title} maxHeight={0.9}>
      <ErrorBox message={action.error || desire.error} />
      {!desire.ready || desire.unavailable ? <><Hint>{desire.unavailable ? "This storage feature is not available on this backend." : "Loading your saved details."}</Hint><Action secondary label="Retry" onPress={() => void desire.reload()} /></> : draft ? <>
        <Hint>Saved answers are visible to your linked partner. Do not enter passwords, account numbers or information you wish to keep private.</Hint>
        <Field label="Category (you can make your own)" value={draft.category} onChange={category => setDraft(d => d ? {...d, category} : d)} maxLength={48} />
        <Field label={family ? "Goal or plan" : "Question or title"} value={draft.title} onChange={title => setDraft(d => d ? {...d,title} : d)} maxLength={80} />
        <Field label={family ? "Details, next step or target date" : "Your answer"} value={draft.detail} onChange={detail => setDraft(d => d ? {...d,detail} : d)} maxLength={300} multiline />
        {family && <Choice label="Status" choices={["Active", "Completed"]} value={draft.done ? "Completed" : "Active"} onChange={v => setDraft(d => d ? {...d, done:v==="Completed"} : d)} />}
        <Action label="Save" disabled={!canEdit || action.busy} onPress={() => void action.run(() => write(draft))} />
        {mine.some(x => x.id === draft.id) && <Action danger secondary label={confirmRemove ? "Confirm removal" : "Remove entry"} disabled={action.busy} onPress={() => confirmRemove ? void action.run(() => write(draft, true)) : setConfirmRemove(true)} />}
        <Action secondary label="Cancel" disabled={action.busy} onPress={() => { setDraft(null); action.clear(); }} />
      </> : <>
        <Hint>{family ? "Both partners can add plans, update their own entries and see each other’s contributions. Completed goals are folded away." : "Little details that make your partner know you better. Only answer what you want to share."}</Hint>
        <Choice row label="Category" choices={filters} value={category} onChange={v => { setCategory(v); setCount(PAGE); setArchiveCount(PAGE); setArchived(false); }} />
        {canEdit && <Action label={family ? "Add a plan or category" : "Add an answer or category"} icon="Plus" onPress={() => begin()} disabled={mine.length >= LIMIT} />}
        {!family && canEdit && category !== "All" && (PROMPTS[category] ?? []).filter(p => !mine.some(x => x.title === p)).map(p => <Action key={p} secondary label={p} onPress={() => begin(undefined,p)} disabled={mine.length >= LIMIT} />)}
        {!active.length && <Hint>Nothing here yet.</Hint>}
        {active.slice(0,count).map(row)}
        {active.length > count && <Action secondary label="Show more" onPress={() => setCount(n=>n+PAGE)} />}
        <DoneFold label="Completed plans" count={done.length} open={archived} onToggle={() => { setArchived(v=>!v); setArchiveCount(PAGE); }}>
          {done.slice(0,archiveCount).map(row)}
          {done.length > archiveCount && <Action secondary label="More completed plans" onPress={() => setArchiveCount(n=>n+PAGE)} />}
        </DoneFold>
        {!!action.message && <Hint>{action.message}</Hint>}
      </>}
    </Sheet>
  </>;
}
