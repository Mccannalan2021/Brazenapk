import React,{useEffect,useMemo,useRef,useState} from "react";
import {View} from "react-native";
import {authStorage} from "~/lib/bm/storage";
import {useBM} from "~/lib/bm/provider";
import {normalizeLayout,moveWidget,widgetWidth,type WidgetLayout} from "~/lib/bm/widget-layout";
import {Action,Choice,ErrorBox,Hint,Sheet,SmallButton,Text,Toggle} from "./ui";
export type Widget={id:string;title:string;content:React.ReactNode;fixed?:boolean;halfSafe?:boolean};
class WidgetRecovery extends React.Component<{children:React.ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<View className="gap-2 rounded-2xl border border-border bg-card p-3"><Hint>This widget could not render. Other widgets are still available.</Hint><Action secondary label="Reload widget" onPress={()=>this.setState({failed:false})}/></View>:this.props.children;}
}
type Props={scope:string;widgets:Widget[];forceVisible?:string;page?:string};
/** Generic, explicitly opted-in widget layout. Existing Lair keys remain compatible. */
export function LairWidgets({scope,widgets,forceVisible,page}:Props){
  const specs=widgets.map(w=>({id:w.id,fixed:!!w.fixed,halfSafe:!!w.halfSafe}));
  const sig=JSON.stringify(specs);
  const key=(page?"brazen.page-layout.v1.":"brazen.lair-layout.v1.")+scope;
  return <LayoutEditor key={key} storageKey={key} widgets={widgets} sig={sig} forceVisible={forceVisible} page={page}/>;
}
/** Stable scope per screen group and current account/relationship. No backend writes. */
export function WidgetDeck({id,title,widgets,forceVisible}:{id:string;title:string;widgets:Widget[];forceVisible?:string}){
  const bm=useBM();
  const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
  if(!uid||!rid)return <View className="gap-4">{widgets.map(w=><React.Fragment key={w.id}>{w.content}</React.Fragment>)}</View>;
  return <LairWidgets scope={uid+"."+rid+"."+id} page={title} widgets={widgets} forceVisible={forceVisible}/>;
}
function LayoutEditor({storageKey:key,widgets,sig,forceVisible,page}:{storageKey:string;widgets:Widget[];sig:string;forceVisible?:string;page?:string}){
  const [saved,setSaved]=useState<WidgetLayout|null>(null);
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState<WidgetLayout>(()=>normalizeLayout(null,widgets));
  const [expanded,setExpanded]=useState<string[]>([]);
  const [width,setWidth]=useState(0);
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const [error,setError]=useState("");
  const specs=useMemo(()=>JSON.parse(sig) as {id:string;fixed:boolean;halfSafe:boolean}[],[sig]);
  const current=useMemo(()=>normalizeLayout(saved,specs),[saved,specs]);
  const byId=new Map(widgets.map(w=>[w.id,w]));
  const hidden=new Set(current.hidden);
  const compactIds=new Set(current.compact);
  const halfIds=new Set(current.half);
  useEffect(()=>{
    let live=true;
    void authStorage.getItem(key).then(raw=>{
      if(!live)return;
      let parsed:unknown=null;try{parsed=raw?JSON.parse(raw):null;}catch{/* defaults */}
      setSaved(normalizeLayout(parsed,JSON.parse(sig)));
    }).catch(()=>{if(live){setSaved(normalizeLayout(null,JSON.parse(sig)));setError("Layout storage could not be read. Default layout is available.");}});
    return()=>{live=false;};
  },[key,sig]);
  const save=async()=>{
    if(saving.current)return;
    saving.current=true;setBusy(true);setError("");
    try{const next=normalizeLayout(draft,widgets);await authStorage.setItem(key,JSON.stringify(next));setSaved(next);setExpanded([]);setEditing(false);}
    catch{setError("Could not save your layout. Try again.");}
    finally{saving.current=false;setBusy(false);}
  };
  // Avoid mounting every optional widget before persisted hidden/compact settings arrive.
  const shown=current.order.filter(id=>(saved!==null||byId.get(id)?.fixed||id===forceVisible)&&(!hidden.has(id)||id===forceVisible)&&byId.get(id)?.content!=null);
  return <View className="gap-3">
    <View className="flex-row items-center justify-between gap-2">
      <Text className="flex-1 text-caption uppercase tracking-widest text-tertiary">{page?page+" · your way":"YOUR LAIR · YOUR WAY"}</Text>
      <SmallButton icon="PanelsTopLeft" label={page?"Arrange widgets":"Arrange dashboard"} disabled={saved===null} onPress={()=>{setDraft(current);setError("");setEditing(true);}}/>
    </View>
    <View onLayout={e=>{const next=Math.floor(e.nativeEvent.layout.width);setWidth(old=>old===next?old:next);}} className="flex-row flex-wrap items-start gap-3">
      {shown.map(id=>{
        const widget=byId.get(id);
        if(!widget)return null;
        const compact=compactIds.has(id)&&id!==forceVisible;
        const half=halfIds.has(id)&&id!==forceVisible;
        // Only optional widgets are isolated; fixed or force-visible controls retain their existing error path.
        const content=widget.fixed||id===forceVisible?widget.content:<WidgetRecovery>{widget.content}</WidgetRecovery>;
        return <View key={id} style={{width:widgetWidth(width,half,!!widget.halfSafe)}} className="min-w-0">
          {compact?<View className="gap-2 rounded-2xl border border-border bg-card p-3">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="flex-1 text-h6">{widget.title}</Text>
              <SmallButton icon={expanded.includes(id)?"ChevronUp":"ChevronDown"} label={expanded.includes(id)?"Collapse":"Expand"} onPress={()=>setExpanded(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])}/>
            </View>
            {expanded.includes(id)&&content}
          </View>:content}
        </View>;
      })}
    </View>
    {saved===null?<Hint>Loading your layout…</Hint>:!shown.length&&<Hint>Your widgets are tucked away. Arrange widgets to bring them back.</Hint>}
    {!!error&&!editing&&<ErrorBox message={error}/>}
    {editing&&<Sheet open={editing} onClose={()=>{if(!busy)setEditing(false);}} title={page?"Arrange "+page:"Arrange your Lair"} eyebrow="Make it yours" maxHeight={0.9}>
      <Hint>Show or hide optional widgets, move them with the arrows, and select their size. Half width fits on wider screens and supported short cards; narrow screens fall back to full width. Essential controls stay visible. Changes are cosmetic and saved on this device.</Hint>
      {normalizeLayout(draft,widgets).order.map((id,i)=>{
        const w=byId.get(id);
        if(!w)return null;
        const size=draft.compact.includes(id)?"Compact":draft.half.includes(id)?"Half width":"Full width";
        return <View key={id} className="gap-2 rounded-2xl border border-border bg-card p-3">
          <View className="flex-row items-center justify-between gap-2"><Text className="flex-1 text-h6">{w.title}</Text>
            <Toggle label={"Show "+w.title} value={w.fixed||!draft.hidden.includes(id)} disabled={busy||!!w.fixed} onPress={()=>setDraft(p=>({...p,hidden:p.hidden.includes(id)?p.hidden.filter(x=>x!==id):[...p.hidden,id]}))}/>
          </View>
          {w.fixed?<Hint>Essential widget · stays visible at full width.</Hint>:<Choice label="Size" choices={["Compact","Half width","Full width"]} value={size} onChange={next=>{if(!busy)setDraft(p=>({...p,compact:next==="Compact"?[...p.compact.filter(x=>x!==id),id]:p.compact.filter(x=>x!==id),half:next==="Half width"?[...p.half.filter(x=>x!==id),id]:p.half.filter(x=>x!==id)}));}}/>}
          <View className="flex-row flex-wrap gap-2">
            <SmallButton icon="ChevronUp" label="Move up" disabled={busy||i===0} onPress={()=>setDraft(p=>moveWidget(normalizeLayout(p,widgets),id,-1))}/>
            <SmallButton icon="ChevronDown" label="Move down" disabled={busy||i===widgets.length-1} onPress={()=>setDraft(p=>moveWidget(normalizeLayout(p,widgets),id,1))}/>
          </View>
        </View>;
      })}
      <ErrorBox message={error}/>
      <Action secondary label="Restore default layout" disabled={busy} onPress={()=>setDraft(normalizeLayout(null,widgets))}/>
      <Action label={busy?"Saving…":"Save my layout"} disabled={busy} onPress={()=>void save()}/>
    </Sheet>}
  </View>;
}
