import {WidgetDeck} from "./lair-widgets";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { router } from "expo-router";
import * as Updates from "expo-updates";
import * as Application from "expo-application";
import { useQueryClient } from "@tanstack/react-query";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { useNeedsYou } from "~/lib/bm/approvals";
import { R, pathTo, isAppLink, type RoutePath } from "~/lib/bm/routes";
import { journalData } from "~/lib/bm/journal";
import { searchEntries, type SearchEntry } from "~/lib/bm/app-centre";
import { VERSE_TESTING } from "~/lib/bm/brazenverse";
import { snapshot } from "~/lib/bm/diagnostics";
import { recentPerformance, rankPerformance, type PerformanceSample } from "~/lib/bm/performance";
import { saveJsonFile } from "~/lib/bm/json-file";
import { probeJsFrames, type FrameProbe } from "~/lib/bm/frame-probe";
import { makeTroubleshootingReport } from "~/lib/bm/troubleshooting-report";
import {PerformanceComparisonPanel} from "./performance-comparison";
import { Action, Card, Choice, ErrorBox, Field, Heading, Hint, Loading, MenuGroup, NavigationRow, Page, Section, Text, useAction } from "./ui";
const sections = ["Activity","Search","Health"];
export function AppCentre() {
  const bm = useBM();
  const scope = JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id]);
  return <ScopedCentre key={scope} />;
}
function ScopedCentre() {
  const [tab,setTab]=useState("Activity");
  return <Page>
    <Heading title="App centre" subtitle="Your pending actions, search and device health in one place." />
    <Choice label="Show" choices={sections} value={tab} onChange={setTab} />
    {tab==="Activity"?<Activity />:tab==="Search"?<Search />:<Health />}
  </Page>;
}
function Activity() {
  const n=useNeedsYou();
  const d=useData("unread");
  return <>
    <WidgetDeck id="centre-shortcuts" title="Shortcuts" widgets={[
    {id:"inbox",title:"Inbox",fixed:true,content:<MenuGroup><NavigationRow icon="Bell" title="Inbox" subtitle={d.ready&&!d.error?d.unread.length+" unread":"Open your inbox"} onPress={()=>router.push(R.notifications)} /></MenuGroup>},
    {id:"approvals",title:"Needs you",fixed:true,content:<MenuGroup><NavigationRow icon="ClipboardCheck" title="Needs you" subtitle={n.loaded&&!n.error?n.total+" awaiting your action":"Open approvals"} onPress={()=>router.push(R.approvals)} /></MenuGroup>},
    {id:"duties",title:"Good Boy Duties",halfSafe:true,content:<MenuGroup><NavigationRow icon="ListTodo" title="Good Boy Duties" subtitle="His duties, rewards and penance" onPress={()=>router.push(R.favours)} /></MenuGroup>},
    {id:"penance",title:"Penance",halfSafe:true,content:<MenuGroup><NavigationRow icon="Gavel" title="Penance" subtitle="Review or respond to agreed requests" onPress={()=>router.push(R.punishments)} /></MenuGroup>},
    {id:"rewards",title:"Rewards",halfSafe:true,content:<MenuGroup><NavigationRow icon="Gift" title="Rewards" onPress={()=>router.push(R.rewards)} /></MenuGroup>},
    {id:"history",title:"History",halfSafe:true,content:<MenuGroup><NavigationRow icon="BookHeart" title="History" onPress={()=>router.push(R.history)} /></MenuGroup>}
    ]}/>
    {!n.loaded||n.error?<Loading error={n.error} onRetry={n.retry}/>:<Section title="Awaiting your action">
      {!n.total && <Hint>No outstanding items in the approvals list.</Hint>}
      {n.sections.slice(0,8).map(s=><MenuGroup key={s.key}>{s.items.slice(0,5).map(item=><NavigationRow key={item.key} icon={s.icon} title={item.title} subtitle={item.sub} onPress={()=>router.push(item.href)} />)}</MenuGroup>)}
      {n.total>0 && <Action secondary label="Open all approvals" onPress={()=>router.push(R.approvals)} />}
    </Section>}
  </>;
}
const shortcuts: [string,RoutePath][] = [["Good Boy Duties",R.favours],["Good Girl",R.habits],["Tasks",R.tasks],["Penance",R.punishments],["Rewards",R.rewards],["Love notes",R.notes],["Experiences",R.journal],["Calendar",R.calendar],["Preferences",R.preferences],["What's new",R.updates],["Accountability",R.accountability],["Photos",R.albums],["Reminders",R.reminders]];
function Search() {
  const [query,setQuery]=useState("");
  const bm=useBM();
  const d=useData("tasks","rewards","penance","records");
  const rid=bm.relationship?.relationship_id;
  const husband=bm.relationship?.members.find(m=>m.role==="husband")?.user_id;
  const index=useMemo(()=>{
    const items: SearchEntry[]=shortcuts.map(([title,path])=>({key:path,title,category:"Screen",path}));
    if(VERSE_TESTING)items.push({key:R.brazenverse,title:"Brazenverse · In testing",category:"Screen",path:R.brazenverse});
    if(!d.ready||d.error||!rid)return items;
    for(const row of d.habits)if(row.relationship_id===rid&&row.active)items.push({key:"task:"+row.id,title:row.title,category:row.assigned_to===husband?"Good Boy Duties":"Task",path:row.assigned_to===husband?R.favours:pathTo(row.penance_title?R.habits:R.tasks,{item:row.id})});
    for(const row of d.rewards)if(row.relationship_id===rid&&row.active)items.push({key:"reward:"+row.id,title:row.title,category:row.assigned_to===husband?"His reward":"Reward",path:row.assigned_to===husband?pathTo(R.favours,{tab:"favours"}):R.rewards});
    for(const row of d.punishments)if(row.relationship_id===rid&&row.active)items.push({key:"penance:"+row.id,title:row.title,category:"Penance",path:pathTo(R.punishments,{item:row.id})});
    for(const row of d.loveNotes)if(row.relationship_id===rid)items.push({key:"note:"+row.id,title:row.title,category:"Love note",path:R.notes});
    for(const row of d.notes)if(row.relationship_id===rid&&journalData(row.body)?.type==="experience")items.push({key:"experience:"+row.id,title:row.title,category:"Experience",path:R.journal});
    return items;
  },[rid,husband,d.ready,d.error,d.habits,d.rewards,d.punishments,d.loveNotes,d.notes]);
  const found=useMemo(()=>searchEntries(index,query),[index,query]);
  return <>
    <Field label="Search names and titles" value={query} onChange={setQuery} maxLength={100} placeholder="Search your app…" />
    <Hint>Search stays on this device and uses only the current relationship’s authorized records. Some results open their section rather than an individual card.</Hint>
    {!d.ready||!!d.error?<Hint>Record search is not ready. Screen shortcuts remain available.</Hint>:null}
    {!!d.error&&<Action secondary label="Retry records" onPress={()=>void d.retry()}/>}
    {!!query.trim()&&<MenuGroup>{found.map(item=><NavigationRow key={item.key} icon="Search" title={item.title||"Untitled"} subtitle={item.category} onPress={()=>{if(isAppLink(item.path))router.push(item.path as RoutePath);}} />)}</MenuGroup>}
    {!!query.trim()&&!found.length&&<Hint>No matching titles.</Hint>}
    {found.length===30&&<Hint>Showing the first 30 matches. Refine your search.</Hint>}
  </>;
}
type HealthData={online:boolean|null;recent:number;failed:number;timings:PerformanceSample[];queries:number;fetching:number;stale:number;at:string};
function Health(){
  const bm=useBM();
  const qc=useQueryClient();
  const a=useAction();
  const [info,setInfo]=useState<HealthData|null>(null);
  const [frame,setFrame]=useState<FrameProbe|null>(null);
  const [testing,setTesting]=useState(false);
  const probe=useRef<AbortController|null>(null);
  const ranked=useMemo(()=>rankPerformance(info?.timings??[]),[info]);
  useEffect(()=>()=>probe.current?.abort(),[]);
  async function testFrames(){
    if(probe.current)return null;
    const controller=new AbortController();
    probe.current=controller;
    setTesting(true);
    const sub=AppState.addEventListener("change",state=>{if(state!=="active")controller.abort();});
    try {
      const result=await probeJsFrames(controller.signal);
      if(result&&!controller.signal.aborted){setFrame(result);return result;}
      return null;
    }
    finally { sub.remove(); probe.current=null; setTesting(false); }
  }
  async function exportReport(){
    // A missing/stale sample was common in exports. Measure automatically before exporting.
    const measured = frame && Date.now()-Date.parse(frame.at)<60_000 ? frame : await testFrames();
    const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
    const queries=uid&&rid?qc.getQueryCache().findAll({queryKey:["bm",uid,rid]}):[];
    const d=await snapshot();
    const report=makeTroubleshootingReport(d,{
      runtime:Updates.runtimeVersion??null,channel:Updates.channel??null,updateId:Updates.updateId??null,
      embedded:Updates.isEmbeddedLaunch,development:__DEV__,
    },{total:queries.length,fetching:queries.filter(q=>q.state.fetchStatus==="fetching").length,invalidated:queries.filter(q=>q.state.isInvalidated).length},measured);
    await saveJsonFile("brazen-troubleshooting-"+new Date().toISOString().replace(/[:.]/g,"-")+".json",JSON.stringify(report,null,2));
  }
  async function inspect(){
    const d=await snapshot();
    const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
    const queries=uid&&rid?qc.getQueryCache().findAll({queryKey:["bm",uid,rid]}):[];
    setInfo({online:d.network.online,recent:d.recent.length,failed:d.recent.filter(x=>x.kind==="request").length,timings:recentPerformance(),queries:queries.length,fetching:queries.filter(q=>q.state.fetchStatus==="fetching").length,stale:queries.filter(q=>q.state.isInvalidated).length,at:new Date().toLocaleTimeString()});
  }
  return <>
    <WidgetDeck id="centre-health" title="Device health" widgets={[
    {id:"installed",title:"Installed update",content:<Card><Text className="text-h5">Installed update</Text><Text>Version: {Application.nativeApplicationVersion??"Unavailable"}</Text><Text>Runtime: {Updates.runtimeVersion??"Unavailable"}</Text><Text>Channel: {Updates.channel??"Unavailable"}</Text><Text>Source: {Updates.isEmbeddedLaunch?"APK":Updates.updateId?"OTA":"Unknown"}</Text><Action secondary label="Check for app updates" onPress={()=>router.push(R.updates)}/></Card>},
    {id:"health",title:"Device health",fixed:true,content:<Card><Text className="text-h5">Device health</Text><Hint>Local snapshot only; no logs, message contents or credentials are sent. Counts cover the current app process, not just this session.</Hint><Action label={a.busy?"Checking…":"Inspect now"} disabled={a.busy} onPress={()=>void a.run(inspect)}/><Action secondary label="Export troubleshooting report" disabled={a.busy||testing} onPress={()=>void a.run(exportReport)}/><Hint>Runs a short JS responsiveness test if needed, then exports JSON via your device share sheet. No messages, raw error text, account IDs, request URLs or credentials are included.</Hint><ErrorBox message={a.error}/>
    {info&&<><Hint>Measured at {info.at}</Hint><Text>Network: {info.online===null?"Unknown":info.online?"Connected":"Offline"}</Text><Text>Recent diagnostic entries: {info.recent} ({info.failed} request failures)</Text><Text>Scoped cached queries: {info.queries} · {info.fetching} fetching · {info.stale} invalidated</Text></>}
    </Card>},
    {id:"frames",title:"JS responsiveness",fixed:true,content:<Card><Text className="text-h5">JS responsiveness</Text><Hint>Two-second foreground callback probe, not native FPS or physical tap latency. Run after reproducing lag.</Hint><Action secondary label={testing?"Measuring…":"Run frame responsiveness test"} disabled={testing||a.busy} onPress={()=>void testFrames()}/>{frame&&<><Text>{frame.averageMs} ms average · {frame.p95Ms} ms p95 · {frame.maxMs} ms max</Text><Hint>{frame.count} intervals over {frame.elapsedMs} ms · {frame.over50Ms} above 50 ms</Hint></>}</Card>},
    {id:"comparison",title:"Compare performance reports",content:<PerformanceComparisonPanel/>},
    {id:"timings",title:"Measured performance",content:info?<Card><Text className="text-h5">Measured performance</Text><Hint>Observed JavaScript/request durations, not native frame-rate or physical tap latency. Investigation thresholds are guides, not guarantees.</Hint>{!ranked.length&&<Hint>No timings captured yet.</Hint>}{!!ranked.length&&<Text>{ranked.filter(row=>row.aboveTarget).length} metrics above their recent p95 investigation target</Text>}{ranked.slice(0,16).map(row=><View key={row.metric} className="gap-1"><Text className="text-caption">{row.metric}</Text><Text>{row.averageMs} ms average · {row.p95Ms} ms recent p95 · {row.maxMs} ms max · {row.count} samples</Text>{row.targetMs!==null&&<Hint>{row.aboveTarget?"Investigate":"Within target"} · {row.targetMs} ms target · {row.windowCount} recent samples{row.windowCount<5?" (limited sample)":""}</Hint>}</View>)}</Card>:null}
    ]}/>
  </>;
}
