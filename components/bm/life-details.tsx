import React, { useEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import {archiveMatches} from "~/lib/bm/archive-search";
import { AppState } from "react-native";
import { lifeDraftPersistent, lifeDraftStore } from "~/lib/bm/life-draft-store";
import { useBM } from "~/lib/bm/provider";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "~/lib/bm-database";
import { supabase, assertResult } from "~/lib/bm/client";
import { dataKey } from "~/lib/bm/query";
import { Action, Card, Choice, DoneFold, ErrorBox, Field, Hint, MenuGroup, NavigationRow, Sheet, Text, useAction } from "./ui";

import { cleanLifeEntry, mergeConfirmedLifeRows, sameLifeRow, type LifeMode as Mode, type LifeEntry as Entry, type LifeRow } from "~/lib/bm/life-draft";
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
type LifeDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      bm_life_details: { Row: LifeRow; Insert: LifeRow; Update: Partial<Omit<Entry, "id">>; Relationships: [] };
    };
  };
};
const lifeClient = supabase as unknown as SupabaseClient<LifeDatabase>;
/** Reset draft and sheet state whenever the account or relationship changes. */
export function LifeDetails({ mode, partnerOnly = false }: { mode: Mode; partnerOnly?: boolean }) {
  const bm = useBM();
  return <LifeDetailsForRelationship key={JSON.stringify([bm.session?.user.id, bm.relationship?.relationship_id, mode, partnerOnly])} mode={mode} partnerOnly={partnerOnly} />;
}
function LifeDetailsForRelationship({ mode, partnerOnly }: { mode: Mode; partnerOnly: boolean }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id;
  const uid = bm.session?.user.id;
  const family = mode === "family";
  const categories = family ? FAMILY : PROFILE;
  const title = family ? "Our family life" : "The little things about me";
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [draft, setDraft] = useState<Entry | null>(null);
  const [editingExisting, setEditingExisting] = useState(false);
  // Recover only the same account and relationship; the provider clears slots on logout.
  const [queued, setQueued] = useState<Entry | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState("");
  const [autoRetry, setAutoRetry] = useState(false);
  const autoRequestedAt = useRef(0);
  const scope = React.useMemo(() => uid && rid && !partnerOnly ? { user_id: uid, relationship_id: rid, mode } : null, [uid, rid, mode, partnerOnly]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    if (!scope) { setDraftReady(true); return; }
    void lifeDraftStore.read(scope).then(entry => { if (active) setQueued(entry); })
      .catch(() => { if (active) setStorageWarning("Local draft storage is unavailable."); })
      .finally(() => { if (active) setDraftReady(true); });
    return () => { active = false; };
  }, [scope]);
  const qc = useQueryClient();
  const key = dataKey(uid ?? "", rid ?? "", "life-details:" + mode);
  const [archived, setArchived] = useState(false);
  const [count, setCount] = useState(PAGE);
  const [archiveCount, setArchiveCount] = useState(PAGE);
  const [search,setSearch]=useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const action = useAction();
  const details = useQuery({
    queryKey: key,
    enabled: open && !!rid && !!uid,
    queryFn: async () => assertResult(await lifeClient.from("bm_life_details").select("*").eq("relationship_id", rid!).eq("mode", mode).order("category").order("title")),
  });
  const stored = details.error ? [] : details.data ?? [];
  const mine = stored.filter(x => x.user_id === uid);
  const theirs = stored.filter(x => x.user_id !== uid);
  const rows = [...(!partnerOnly ? mine.map(entry => ({ entry, own: true })) : []), ...(family || partnerOnly ? theirs.map(entry => ({ entry, own: false })) : [])];
  const filters = ["All", ...new Set([...categories, ...rows.map(r => r.entry.category)])];
  const filtered = rows.filter(r => (category === "All" || r.entry.category === category)&&archiveMatches(search,r.entry.title,r.entry.detail,r.entry.category));
  const active = filtered.filter(r => !r.entry.done);
  const done = filtered.filter(r => r.entry.done);
  const canEdit = !partnerOnly && !!uid && !!rid && details.isSuccess && !details.error;
  const canDraft = !partnerOnly && !!uid && !!rid && draftReady && !queued;
  function begin(entry?: Entry, prompt?: string) {
    action.clear(); setConfirmRemove(false); setEditingExisting(!!entry);
    setDraft(entry ?? { id: randomUUID(), category: category === "All" ? categories[0] : category, title: prompt ?? "", detail: "", done: false });
  }
  async function applyConfirmed(row: LifeRow, remove = false) {
    if (!alive.current || !uid || !rid) return;
    // Cancel an older read before applying a confirmed write, then reconcile in background.
    await qc.cancelQueries({ queryKey: key, exact: true });
    if (!alive.current || !qc.getQueryState(key)) return;
    qc.setQueryData<LifeRow[]>(key, previous => mergeConfirmedLifeRows(previous, { user_id: uid, relationship_id: rid, mode }, row, remove));
    void qc.invalidateQueries({ queryKey: key, exact: true });
  }
  async function syncNew(entry: Entry) {
    if (!canEdit || !uid || !rid) throw new Error("Draft is local only. Reload saved details when online, then sync.");
    const intended: LifeRow = { ...cleanLifeEntry(entry, family), user_id: uid, relationship_id: rid, mode };
    const known = mine.find(x => x.id === intended.id);
    if (!known && mine.length >= LIMIT) throw new Error("Your section is full. Remove an old entry before syncing.");
    let confirmed: LifeRow;
    if (known) {
      if (!sameLifeRow(known, intended)) throw new Error("This entry changed on another device. Discard the local draft and reload.");
      // Still confirm authorization and the current row with the server before reporting success.
      const current = assertResult(await lifeClient.from("bm_life_details").select("*").eq("id", intended.id).eq("relationship_id", rid).eq("user_id", uid).eq("mode", mode).maybeSingle());
      if (!current || !sameLifeRow(current, intended)) throw new Error("Entry changed or access was lost. Reload before syncing.");
      confirmed = current;
    } else {
      const result = await lifeClient.from("bm_life_details").insert(intended).select("*").single();
      if (result.error?.code === "23505") {
        // A lost response may mean the insert already succeeded. Never overwrite a conflicting row.
        const existing = assertResult(await lifeClient.from("bm_life_details").select("*").eq("id", intended.id).eq("relationship_id", rid).eq("user_id", uid).eq("mode", mode).maybeSingle());
        if (!existing || !sameLifeRow(existing, intended)) throw new Error("Entry changed or access was lost. Reload before syncing.");
        confirmed = existing;
      } else {
        const inserted = assertResult(result);
        if (!inserted) throw new Error("The server did not confirm the new entry. Retry sync.");
        confirmed = inserted;
      }
    }
    if (!alive.current) return;
    if (!sameLifeRow(confirmed, intended)) throw new Error("The server returned an unexpected entry. Reload before syncing.");
    await applyConfirmed(confirmed);
    if (!alive.current) return;
    if (scope) {
      try { await lifeDraftStore.remove(scope, entry.id); }
      catch { if (alive.current) setStorageWarning("Saved to server, but local draft cleanup failed. Retry cleanup before leaving."); return; }
    }
    if (alive.current) { setQueued(null); setAutoRetry(false); action.setMessage("Saved and synced."); }
  }
  async function queueNew(entry: Entry) {
    if (!canDraft) throw new Error("Finish or discard the existing local draft first.");
    const clean = cleanLifeEntry(entry, family);
    setQueued(clean);
    setDraft(null);
    setConfirmRemove(false);
    if (scope) {
      try { await lifeDraftStore.save(scope,clean); }
      catch { if (alive.current) setStorageWarning("Draft is in memory only. Do not close the app until synced."); }
    }
    if (!alive.current) return;
    if (canEdit) await syncNew(clean);
    else action.setMessage("Draft kept locally. It has not been shared.");
  }
  async function write(entry: Entry, remove = false) {
    if (!canEdit || !uid || !rid) throw new Error("Reload before editing.");
    const previous = mine.find(x => x.id === entry.id);
    if (!previous) {
      if (remove || editingExisting) throw new Error("Entry is no longer available.");
      return queueNew(entry);
    }
    if (remove) {
      const deleted = assertResult(await lifeClient.from("bm_life_details").delete().eq("id", entry.id).eq("relationship_id", rid).eq("user_id", uid).eq("mode", mode).select("id"));
      if (!deleted?.length) throw new Error("Entry was not removed. Reload and try again.");
      await applyConfirmed(previous, true);
    } else {
      const clean = cleanLifeEntry(entry, family);
      const fields = { category: clean.category, title: clean.title, detail: clean.detail, done: clean.done };
      const updated = assertResult(await lifeClient.from("bm_life_details").update(fields).eq("id", entry.id).eq("relationship_id", rid).eq("user_id", uid).eq("mode", mode).select("*").maybeSingle());
      if (!updated || !sameLifeRow(updated, { ...previous, ...fields })) throw new Error("Entry was not saved. Reload and try again.");
      await applyConfirmed(updated);
    }
    if (alive.current) { setDraft(null); setConfirmRemove(false); action.setMessage(remove ? "Removed." : "Saved."); }
  }
  // Opt-in, foreground-only retry. A fresh server read must succeed; at most one
  // attempt is made per explicit request, so permission errors never loop.
  useEffect(() => {
    if (!open || !queued || !autoRetry || action.busy) return;
    let active = true;
    const timer = setInterval(() => {
      if (!active || AppState.currentState !== "active" || details.isFetching) return;
      void details.refetch();
    }, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [open, queued, autoRetry, action.busy, details.isFetching, details.refetch]);
  useEffect(() => {
    if (!open || !queued || !autoRetry || action.busy || !canEdit || details.isFetching || details.dataUpdatedAt <= autoRequestedAt.current || AppState.currentState !== "active") return;
    setAutoRetry(false);
    void action.run(() => syncNew(queued));
  }, [open, queued, autoRetry, action.busy, canEdit, details.isFetching, details.dataUpdatedAt]);
  async function discardQueued() {
    if (scope && queued) await lifeDraftStore.remove(scope, queued.id);
    if (alive.current) { setQueued(null); setAutoRetry(false); setStorageWarning(""); }
  }
  function row({entry, own}: {entry: Entry; own: boolean}) {
    return <Card key={(own ? "mine:" : "theirs:") + entry.id}><Text className="text-caption text-tertiary">{entry.category + (family ? own ? " · Your entry" : " · Partner’s entry" : "")}</Text><Text className="text-h5">{entry.title}</Text>{!!entry.detail && <Text className="text-body leading-6">{entry.detail}</Text>}{own && canEdit && draftReady && !queued && <Action secondary label="Edit" disabled={action.busy} onPress={() => begin(entry)} />}</Card>;
  }
  return <>
    <MenuGroup><NavigationRow title={title} subtitle={family ? "Home, parenting, money, health, goals and more" : rows.length ? rows.length + " personal answers" : "Favourites, quirks, dreams and comfort"} icon={family ? "HeartHandshake" : "Heart"} onPress={() => { setOpen(true); setDraft(null); setCategory("All"); setSearch(""); setCount(PAGE); setArchiveCount(PAGE); setArchived(false); action.clear(); }} /></MenuGroup>
    <Sheet open={open} onClose={() => { if (!action.busy) { setOpen(false); setDraft(null); } }} title={draft ? (family ? "Edit family plan" : "Personal answer") : title} maxHeight={0.9}>
      <ErrorBox message={action.error || (details.error ? details.error.message : "")} />
      {!!queued && <Card><Text className="text-h6">Local draft · Not synced</Text><Text>{queued.title}</Text><Hint>{lifeDraftPersistent && !storageWarning ? "Encrypted on this device. Sync to share with your partner. Drafts are scoped to your account; sign-out attempts to clear them." : "Kept in memory only. Sync before closing the app."}</Hint>{!!storageWarning && <Hint>{storageWarning}</Hint>}<Action secondary label={autoRetry ? "Cancel automatic retry" : "Sync when connection returns"} disabled={action.busy} onPress={() => {
        if (autoRetry) { setAutoRetry(false); return; }
        autoRequestedAt.current = Date.now(); setAutoRetry(true);
        if (AppState.currentState === "active") void details.refetch();
      }} /><Action label={action.busy ? "Syncing…" : "Sync draft"} disabled={!canEdit || action.busy} onPress={() => void action.run(() => syncNew(queued))} /><Action secondary label="Discard local draft" disabled={action.busy} onPress={() => void action.run(discardQueued)} /></Card>}
      {!draft && (!rid || !uid || !details.isSuccess || details.error) ? <><Hint>{!rid || !uid ? "Connect with your partner first." : details.error ? "Saved details could not be loaded on this backend." : "Loading your saved details."}</Hint><Action secondary label="Retry" disabled={!rid || !uid || details.isFetching} onPress={() => void details.refetch()} />{canDraft && <Action secondary label="Create local draft" onPress={() => begin()} />}</> : draft ? <>
        <Hint>Saved answers are visible to your linked partner. Do not enter passwords, account numbers or information you wish to keep private.</Hint>
        <Field label="Category (you can make your own)" value={draft.category} onChange={category => setDraft(d => d ? {...d, category} : d)} maxLength={48} />
        <Field label={family ? "Goal or plan" : "Question or title"} value={draft.title} onChange={title => setDraft(d => d ? {...d,title} : d)} maxLength={80} />
        <Field label={family ? "Details, next step or target date" : "Your answer"} value={draft.detail} onChange={detail => setDraft(d => d ? {...d,detail} : d)} maxLength={300} multiline />
        {family && <Choice label="Status" choices={["Active", "Completed"]} value={draft.done ? "Completed" : "Active"} onChange={v => setDraft(d => d ? {...d, done:v==="Completed"} : d)} />}
        <Action label={action.busy ? "Saving…" : canEdit ? "Save" : "Keep local draft"} disabled={action.busy || (!canEdit && (!canDraft || editingExisting))} onPress={() => void action.run(() => canEdit ? write(draft) : queueNew(draft))} />
        {mine.some(x => x.id === draft.id) && <Action danger secondary label={confirmRemove ? "Confirm removal" : "Remove entry"} disabled={action.busy} onPress={() => confirmRemove ? void action.run(() => write(draft, true)) : setConfirmRemove(true)} />}
        <Action secondary label="Cancel" disabled={action.busy} onPress={() => { setDraft(null); action.clear(); }} />
      </> : <>
        <Hint>{family ? "Both partners can add plans, update their own entries and see each other’s contributions. Completed goals are folded away." : "Little details that make your partner know you better. Only answer what you want to share."}</Hint>
        <Field label={family?"Search family plans":"Search answers"} value={search} onChange={v=>{setSearch(v);setCount(PAGE);setArchiveCount(PAGE);}} maxLength={100} placeholder="Search title, details or category" />
        <Choice row label="Category" choices={filters} value={category} onChange={v => { setCategory(v); setCount(PAGE); setArchiveCount(PAGE); setArchived(false); }} />
        {canEdit && canDraft && <Action label={family ? "Add a plan or category" : "Add an answer or category"} icon="Plus" onPress={() => begin()} disabled={mine.length >= LIMIT} />}
        {!family && canEdit && canDraft && category !== "All" && (PROMPTS[category] ?? []).filter(p => !mine.some(x => x.title === p)).map(p => <Action key={p} secondary label={p} onPress={() => begin(undefined,p)} disabled={mine.length >= LIMIT} />)}
        {!active.length && <Hint>{search.trim()?"No matching active entries. Check completed plans below.":"Nothing here yet."}</Hint>}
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
