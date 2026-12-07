import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { authStorage } from "~/lib/bm/storage";
import { Action, ErrorBox, Hint, Sheet, SmallButton, Text, Toggle } from "./ui";
type Widget = { id: string; title: string; content: React.ReactNode };
type Layout = { order: string[]; hidden: string[]; compact: string[] };
function normalize(raw: unknown, ids: string[]): Layout {
  const v = raw && typeof raw === "object" ? raw as Partial<Layout> : {};
  const order = Array.isArray(v.order) ? v.order.filter(id => typeof id === "string" && ids.includes(id)) : [];
  const hidden = Array.isArray(v.hidden) ? v.hidden.filter(id => typeof id === "string" && ids.includes(id)) : [];
  const compact = Array.isArray(v.compact) ? v.compact.filter(id => typeof id === "string" && ids.includes(id)) : [];
  return { order: [...new Set([...order, ...ids])], hidden: [...new Set(hidden)], compact: [...new Set(compact)] };
}
/** Cosmetic, per-account per-device dashboard settings. Never changes permissions or data. */
export function LairWidgets({ scope, widgets, forceVisible }: { scope: string; widgets: Widget[]; forceVisible?: string }) {
  const ids = widgets.map(w => w.id);
  const sig = ids.join("|");
  const key = "brazen.lair-layout.v1." + scope;
  const [saved, setSaved] = useState<{ key: string; layout: Layout } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Layout>({ order: [], hidden: [], compact: [] });
  const [expanded,setExpanded]=useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = normalize(saved?.key === key ? saved.layout : null, ids);
  useEffect(() => {
    let live = true;
    setEditing(false); setError(""); setExpanded([]);
    void authStorage.getItem(key).then(raw => {
      if (!live) return;
      let parsed: unknown = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { /* default */ }
      setSaved({ key, layout: normalize(parsed, sig.split("|")) });
    }).catch(() => { if (live) setSaved({ key, layout: normalize(null, sig.split("|")) }); });
    return () => { live = false; };
  }, [key, sig]);
  const move = (id: string, delta: number) => setDraft(prev => {
    const order = [...prev.order]; const i = order.indexOf(id); const j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return prev;
    [order[i], order[j]] = [order[j], order[i]];
    return {...prev, order};
  });
  const save = async () => {
    setBusy(true); setError("");
    try {
      const next = normalize(draft, ids);
      await authStorage.setItem(key, JSON.stringify(next));
      setSaved({key, layout:next}); setEditing(false);
    } catch { setError("Could not save your layout. Try again."); }
    finally { setBusy(false); }
  };
  const shown = current.order.filter(id => (!current.hidden.includes(id) || id === forceVisible) && widgets.some(w => w.id === id && w.content != null));
  return <View className="gap-5">
    <View className="flex-row items-center justify-between gap-2">
      <Text className="text-caption uppercase tracking-widest text-tertiary">YOUR LAIR · YOUR WAY</Text>
      <SmallButton icon="PanelsTopLeft" label="Arrange dashboard" disabled={saved?.key !== key} onPress={() => {setDraft(current); setError(""); setEditing(true);}} />
    </View>
    {shown.map(id => {
      const widget=widgets.find(w=>w.id===id);
      const compact=current.compact.includes(id)&&id!==forceVisible;
      return <React.Fragment key={id}>{compact?<View className="gap-2 rounded-2xl border border-border bg-card p-3">
        <View className="flex-row items-center justify-between gap-2"><Text className="flex-1 text-h6">{widget?.title}</Text>
        <SmallButton icon={expanded.includes(id)?"ChevronUp":"ChevronDown"} label={expanded.includes(id)?"Collapse":"Expand"} onPress={()=>setExpanded(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])}/></View>
        {expanded.includes(id)&&widget?.content}
      </View>:widget?.content}</React.Fragment>;
    })}
    {!shown.length && <Hint>Your dashboard is tucked away. Arrange dashboard to bring back any section.</Hint>}
    <Sheet open={editing} onClose={() => {if (!busy) setEditing(false);}} title="Arrange your Lair" eyebrow="Make it yours" maxHeight={0.9}>
      <Hint>Move or hide your optional sections. Your partner has a separate layout. Hidden sections are still accessible from their normal screens; no tasks or history are deleted.</Hint>
      {draft.order.map((id, i) => <View key={id} className="gap-2 rounded-2xl border border-border bg-card p-3">
        <View className="flex-row items-center justify-between gap-2"><Text className="flex-1 text-h6">{widgets.find(w => w.id === id)?.title ?? id}</Text>
        <Toggle label={"Show " + (widgets.find(w => w.id === id)?.title ?? id)} value={!draft.hidden.includes(id)} disabled={busy} onPress={() => setDraft(p=>({...p,hidden:p.hidden.includes(id)?p.hidden.filter(x=>x!==id):[...p.hidden,id]}))} /></View>
        <Toggle label="Compact (tap to expand)" value={draft.compact.includes(id)} disabled={busy} onPress={()=>setDraft(p=>({...p,compact:p.compact.includes(id)?p.compact.filter(x=>x!==id):[...p.compact,id]}))}/>
        <View className="flex-row flex-wrap gap-2"><SmallButton icon="ChevronUp" label="Move up" disabled={busy || i === 0} onPress={() => move(id,-1)} />
        <SmallButton icon="ChevronDown" label="Move down" disabled={busy || i === draft.order.length-1} onPress={() => move(id,1)} />
        </View>
      </View>)}
      <ErrorBox message={error}/>
      <Action secondary label="Restore default layout" disabled={busy} onPress={() => setDraft(normalize(null,ids))}/>
      <Action label={busy ? "Saving…" : "Save my layout"} disabled={busy} onPress={() => void save()}/>
    </Sheet>
  </View>;
}
