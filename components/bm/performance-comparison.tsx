import React,{useEffect,useMemo,useRef,useState} from "react";
import {Platform,View} from "react-native";
import {File} from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import {compareNormalized,normalizeReport} from "~/lib/bm/performance-comparison";
import {Action,Card,Hint,Text} from "./ui";
type Report=ReturnType<typeof normalizeReport>;
export function PerformanceComparisonPanel(){
 const [before,setBefore]=useState<Report|null>(null),[after,setAfter]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[showAll,setShowAll]=useState(false);
 const alive=useRef(true),locked=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const result=useMemo(()=>before&&after?compareNormalized(before,after):null,[before,after]);
 async function select(side:"before"|"after"){
  if(locked.current||Platform.OS==="web")return;
  locked.current=true;setBusy(true);setError("");
  try{
   const pick=await DocumentPicker.getDocumentAsync({type:["application/json","text/plain"],copyToCacheDirectory:false});
   if(pick.canceled||!pick.assets[0]||!alive.current)return;
   const file=new File(pick.assets[0].uri);
   if(!file.exists||file.size<1||file.size>2*1024*1024)throw Error("File size unsupported.");
   const text=await file.text();
   if(text.length>2*1024*1024)throw Error("Report too large.");
   const report=normalizeReport(JSON.parse(text));
   if(alive.current){if(side==="before")setBefore(report);else setAfter(report);setShowAll(false);}
  }catch{if(alive.current)setError("Could not read this report. Choose a readable version 2 troubleshooting JSON under 2 MiB.");}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 return <Card>
  <Text className="text-h5">Compare performance reports</Text>
  <Hint>Compare matching workloads and devices. Only local p95 timing aggregates are displayed. No file upload or automatic monitoring. Five or more recent samples are required; a result is not proof of overall app speed.</Hint>
  {Platform.OS==="web"?<Hint>Use the native app or local comparison CLI.</Hint>:<>
   <Action secondary label={before?"Replace baseline report":"Choose baseline report"} disabled={busy} onPress={()=>void select("before")}/>
   <Action secondary label={after?"Replace later report":"Choose later report"} disabled={busy} onPress={()=>void select("after")}/>
   {!!error&&<Text accessibilityRole="alert">{error}</Text>}
   {result&&<>
    {result.warnings.map(w=><Hint key={w}>{w}</Hint>)}
    <Text>{result.rows.filter(r=>r.status==="improvement").length} improved · {result.rows.filter(r=>r.status==="investigate regression").length} investigate · {result.rows.filter(r=>r.status==="insufficient samples"||r.status==="unmatched").length} insufficient or unmatched</Text>
    {!result.rows.length&&<Hint>No supported timing metrics in these reports.</Hint>}
    {result.rows.slice(0,showAll?result.rows.length:12).map(r=><View key={r.metric} className="gap-1"><Text>{r.metric}</Text><Hint>{r.before===null?"—":r.before+" ms"} → {r.after===null?"—":r.after+" ms"} · {r.status}</Hint></View>)}
    {result.rows.length>12&&<Action secondary label={showAll?"Show fewer":"Show all metrics"} onPress={()=>setShowAll(v=>!v)}/>}
   </>}
   {(before||after)&&<Action secondary label="Clear comparison" disabled={busy} onPress={()=>{setBefore(null);setAfter(null);setError("");setShowAll(false);}}/>}
  </>}
 </Card>;
}
