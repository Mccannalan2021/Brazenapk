import React,{useState} from "react";
import {View,Platform} from "react-native";
import * as Device from "expo-device";
import {onlineManager} from "@tanstack/react-query";
import {Action,Card,Choice,Hint,Text} from "./ui";
import {queryClient} from "~/lib/bm/query";
import {getPerformanceMode,setPerformanceMode,usePerformanceMode,useOptionalStartupPaused,setOptionalStartupPaused,usePerformanceStorageFailed,type AppPerformanceMode} from "~/lib/bm/performance-mode";
import {releaseUnusedQueryMemory} from "~/lib/bm/memory-guardian";
import {recentPerformance} from "~/lib/bm/performance";
import {saveJsonFile} from "~/lib/bm/json-file";
function collect(){
 const all=queryClient.getQueryCache().getAll();
 return {at:new Date().toISOString(),mode:getPerformanceMode(),online:onlineManager.isOnline(),deviceRamBytes:Device.totalMemory??null,queries:all.length,active:all.filter(q=>q.isActive()).length,fetching:all.filter(q=>q.state.fetchStatus==="fetching").length,paused:all.filter(q=>q.state.fetchStatus==="paused").length,stale:all.filter(q=>q.isStale()).length,performance:recentPerformance()};
}
export function PerformancePanel(){
 const mode=usePerformanceMode();
 const optionalPaused=useOptionalStartupPaused();
 const storageFailed=usePerformanceStorageFailed();
 const [expanded,setExpanded]=useState(false);
 const [report,setReport]=useState(collect);
 const [notice,setNotice]=useState("");
 const refresh=()=>setReport(collect());
 return <Card>
  <Text className="text-h3">Performance Command Centre</Text>
  <Hint>Device-local tuning and anonymous timing totals. No account data or query payloads in this report.</Hint>
  <Choice label="App performance mode" choices={["Eco","Adaptive","Turbo"]} value={mode} onChange={v=>{setPerformanceMode(v as AppPerformanceMode);refresh();}}/>
  <Hint>Adjusts feed and assignment list rendering budgets. Adaptive uses smaller batches on devices reporting less than 4 GiB of RAM; unknown devices keep the standard budget. Your mode is saved on this device when storage is available. Network and safety checks stay enabled.</Hint>
  {storageFailed&&<Hint>Device storage is unavailable. Your current choice may reset on restart.</Hint>}
  <Action secondary label={optionalPaused?"Re-enable optional services":"Pause optional services"} onPress={()=>setOptionalStartupPaused(!optionalPaused)}/>
  <Hint>Recovery option: pauses optional greeting and cast services only. Core notifications, alarms and account safeguards remain enabled.</Hint>
  <Action secondary label={expanded?"Hide diagnostics":"Show performance diagnostics"} onPress={()=>{refresh();setExpanded(v=>!v);}}/>
  {expanded&&<View className="gap-2">
    <Text>{report.online?"Online":"Offline"} · {report.active} active queries · {report.fetching} fetching · {report.paused} paused</Text>
    <Text>{report.queries} cached queries · {report.stale} stale</Text>
    <Text>Device RAM capacity: {report.deviceRamBytes?(report.deviceRamBytes/1073741824).toFixed(1)+" GiB":"Unavailable"} (not live process memory)</Text>
    {report.performance.slice(0,16).map(m=><View key={m.metric} className="gap-1 rounded-xl bg-muted p-2"><Text>{m.metric}</Text><Text className="text-caption">{m.count} samples · average {m.averageMs} ms · p95 {m.p95Ms} ms · max {m.maxMs} ms</Text></View>)}
    <Action secondary label="Release unused query memory" onPress={()=>{const count=releaseUnusedQueryMemory();setNotice("Released "+count+" unused in-memory queries.");refresh();}}/>
    <Action secondary label="Refresh metrics" onPress={refresh}/>
    <Action secondary label="Export anonymous performance report" onPress={()=>{void (async()=>{try{const text=JSON.stringify(collect(),null,2);if(Platform.OS==="web"){const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));try{const link=document.createElement("a");link.href=url;link.download="brazen-performance.json";link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}else await saveJsonFile("brazen-performance.json",text);setNotice("Report export requested.");}catch{setNotice("Report export failed.");}})();}}/>
    {!!notice&&<Hint>{notice}</Hint>}
  </View>}
 </Card>;
}
