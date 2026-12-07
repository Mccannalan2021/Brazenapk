import React, { useRef, useState } from "react";
import { View } from "react-native";
import { randomUUID } from "expo-crypto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "~/lib/bm-database";
import { useBM } from "~/lib/bm/provider";
import { assertResult, supabase } from "~/lib/bm/client";
import { dataKey } from "~/lib/bm/query";
import { usePoll } from "~/lib/bm/poll";
import { type HusbandPenance, type PenanceStatus, PENANCE_LABEL, penanceActions } from "~/lib/bm/husband-penance";
import { Action, Card, ErrorBox, Field, Hint, Section, Sheet, Text, useAction } from "./ui";

type Insert = Pick<HusbandPenance,"id"|"relationship_id"|"issued_by"|"assigned_to"|"title"|"detail">;
type PenanceDatabase = { public: Omit<Database["public"],"Tables"> & {
  Tables: Database["public"]["Tables"] & { bm_husband_penance: { Row: HusbandPenance; Insert: Insert; Update: { state: PenanceStatus }; Relationships: [] } }
} };
const client = supabase as unknown as SupabaseClient<PenanceDatabase>;
const enabledInDev = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") === "https://ponctxvihhgtkxeyczcu.supabase.co";
const LABEL: Partial<Record<PenanceStatus,string>> = {
  accepted: "Accept", declined: "Decline", completed: "Mark complete",
  acknowledged: "Acknowledge completion", cancelled: "Cancel / withdraw",
};
export function HusbandPenanceSection() {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  const wife = bm.relationship?.members.find(m => m.role === "wife")?.user_id;
  const husband = bm.relationship?.members.find(m => m.role === "husband")?.user_id;
  if (!enabledInDev || !uid || !rid || !wife || !husband || (uid !== wife && uid !== husband)) return null;
  return <ScopedPenance key={JSON.stringify([uid,rid,wife,husband])} uid={uid} rid={rid} wife={wife} husband={husband} />;
}
function ScopedPenance({uid,rid,wife,husband}:{uid:string;rid:string;wife:string;husband:string}) {
  const qc = useQueryClient();
  const key = dataKey(uid,rid,"husband-penance");
  const poll = usePoll(30_000, () => { void qc.invalidateQueries({queryKey:key,exact:true}); });
  const [open,setOpen] = useState(false);
  const [title,setTitle] = useState("");
  const [detail,setDetail] = useState("");
  const [count,setCount] = useState(10);
  const [history,setHistory] = useState(false);
  const id = useRef(randomUUID());
  const busy = useRef(false);
  const a = useAction();
  const q = useQuery({
    queryKey:key, refetchInterval:poll,
    queryFn:async () => assertResult(await client.from("bm_husband_penance").select("*").eq("relationship_id",rid).eq("issued_by",wife).eq("assigned_to",husband).order("created_at",{ascending:false}).limit(200)),
  });
  const rows = q.data ?? [];
  const visible = rows.filter(r => history || ["pending","accepted","completed"].includes(r.state));
  const refresh = () => qc.invalidateQueries({queryKey:key,exact:true});
  function perform(job:()=>Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    void a.run(async()=>{try { await job(); } finally { busy.current=false; }});
  }
  async function issue() {
    const label = title.trim();
    if (!label || label.length > 80) throw new Error("Enter a title.");
    const row: Insert = {id:id.current,relationship_id:rid,issued_by:wife,assigned_to:husband,title:label,detail:detail.trim()};
    if (uid !== wife) throw new Error("Only the wife can issue this request.");
    const result = await client.from("bm_husband_penance").insert(row).select("*").single();
    if (result.error?.code === "23505") {
      const existing = assertResult(await client.from("bm_husband_penance").select("*").eq("id",row.id).eq("relationship_id",rid).maybeSingle());
      if (!existing || existing.issued_by !== wife || existing.assigned_to !== husband || existing.title !== row.title || existing.detail !== row.detail) throw new Error("Request changed. Reload before retrying.");
    } else assertResult(result);
    setOpen(false); setTitle(""); setDetail(""); id.current=randomUUID();
    await refresh();
  }
  async function change(row:HusbandPenance,next:PenanceStatus) {
    if (!penanceActions(row,uid).includes(next)) throw new Error("That action is not available.");
    const changed=assertResult(await client.from("bm_husband_penance").update({state:next}).eq("id",row.id).eq("relationship_id",rid).eq("state",row.state).select("*").maybeSingle());
    if (!changed) { await refresh(); throw new Error("This request changed on another device. Review the latest state."); }
    qc.setQueryData<HusbandPenance[]>(key,prev=>prev?.map(r=>r.id===changed.id?changed:r));
    await refresh();
  }
  return <Section title="His penance">
    <Hint>Agree on a safe, voluntary duty. He can decline or withdraw at any time. No automatic point deductions, locks or device controls.</Hint>
    {uid===wife && <Action label="Issue penance" icon="Plus" disabled={a.busy || !q.isSuccess || !!q.error} onPress={()=>{setTitle("");setDetail("");id.current=randomUUID();a.clear();setOpen(true);}} />}
    {q.isPending ? <Hint>Loading penance requests…</Hint> : q.error ? <Action secondary label="Retry loading penance" onPress={()=>void q.refetch()} /> : <>
      {!visible.length && <Hint>No {history?"recorded":"open"} penance requests.</Hint>}
      {visible.slice(0,count).map(row=><Card key={row.id}>
        <Text className="text-h5">{row.title}</Text>
        {!!row.detail && <Text>{row.detail}</Text>}
        <Hint>{PENANCE_LABEL[row.state]}</Hint>
        <View className="gap-2">{penanceActions(row,uid).map(next=><Action key={next} label={LABEL[next] ?? next} secondary={next==="declined" || next==="cancelled"} disabled={a.busy} onPress={()=>perform(()=>change(row,next))} />)}</View>
      </Card>)}
      {visible.length>count && <Action secondary label="Show more" onPress={()=>setCount(c=>c+10)} />}
      <Action secondary label={history?"Hide completed history":"Show completed history"} onPress={()=>{setHistory(v=>!v);setCount(10);}} />
      {rows.length===200 && history && <Hint>Showing the latest 200 requests.</Hint>}
    </>}
    <ErrorBox message={a.error || (q.error ? "Penance requests could not be loaded. Try again." : "")} />
    <Sheet open={open} onClose={()=>{if(!a.busy && !busy.current)setOpen(false);}} title="Issue penance for him">
      <Field label="Duty" value={title} onChange={setTitle} maxLength={80} />
      <Field label="Details (optional)" value={detail} onChange={setDetail} maxLength={500} multiline />
      <Hint>He must accept before starting. Either of you can cancel without penalty.</Hint>
      <ErrorBox message={a.error} />
      <Action label={a.busy?"Sending…":"Send request"} disabled={a.busy || !title.trim()} onPress={()=>perform(issue)} />
    </Sheet>
  </Section>;
}
