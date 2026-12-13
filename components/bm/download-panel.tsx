import React,{useEffect,useRef,useState} from "react";
import {Platform,View} from "react-native";
import {Action,Card,Hint,Text,Choice} from "./ui";
import {ambientDownloads,prepareAmbient,removeAmbientDownload} from "~/lib/bm/live-play-music-cache";
import {ambientGroups} from "~/lib/bm/live-play-music";
export function DownloadPanel(){
 const [open,setOpen]=useState(false),[group,setGroup]=useState<string>("Midnight"),[rows,setRows]=useState<ReturnType<typeof ambientDownloads>>([]);
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState(""),[error,setError]=useState("");
 const cancel=useRef(false),lock=useRef(false),alive=useRef(true);
 const refresh=()=>{try{setRows(ambientDownloads());}catch{setError("Audio storage is not available.");}};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancel.current=true;};},[]);
 async function run(ids:number[],remove=false){
  if(lock.current)return;lock.current=true;cancel.current=false;setBusy(true);setError("");
  try{for(let i=0;i<ids.length;i++){if(cancel.current)break;setProgress((remove?"Removing ":"Preparing ")+(i+1)+"/"+ids.length);if(remove)await removeAmbientDownload(ids[i]);else await prepareAmbient(ids[i],true);if(alive.current)refresh();}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:"Audio operation failed.");}
  finally{lock.current=false;if(alive.current){setBusy(false);setProgress(cancel.current?"Stopped after current track.":"Operation finished.");refresh();}}
 }
 if(Platform.OS==="web")return null;
 const selected=rows.filter(t=>t.group===group),saved=rows.filter(t=>t.downloaded);
 return <Card><Text className="text-h3">Download Manager</Text><Hint>Five bundled ambient tracks are always available. Keep the other 45 original tracks on this device, without network downloads. Private recordings are not copied here.</Hint>
 <Action secondary label={open?"Hide audio downloads":"Manage offline audio"} onPress={()=>{if(!open)refresh();setOpen(v=>!v);}}/>
 {open&&<><Text>{saved.length}/45 saved · {(saved.reduce((n,t)=>n+t.bytes,0)/1048576).toFixed(1)} MiB</Text><Choice label="Collection" choices={[...ambientGroups]} value={group} onChange={setGroup}/>
 <Action label="Prepare all missing tracks in collection" disabled={busy||selected.every(t=>t.downloaded)} onPress={()=>void run(selected.filter(t=>!t.downloaded).map(t=>t.id))}/>
 <Action secondary label="Prepare all 45 original tracks" disabled={busy||saved.length===45} onPress={()=>void run(rows.filter(t=>!t.downloaded).map(t=>t.id))}/>
 {busy&&<Action secondary label="Stop after current track" onPress={()=>{cancel.current=true;}}/>}
 {selected.map(t=><View key={t.id} className="gap-1 rounded-xl bg-muted p-3"><Text>{t.name}</Text><Hint>{t.downloaded?"Saved permanently on device":t.cached?"Temporary cache":"Not prepared"}</Hint><Action secondary disabled={busy} label={t.downloaded?"Remove saved copy":"Save offline copy"} onPress={()=>void run([t.id],t.downloaded)}/></View>)}
 {!!progress&&<Hint>{progress}</Hint>}{!!error&&<Text accessibilityRole="alert">{error}</Text>}
 <Action secondary label="Refresh download status" disabled={busy} onPress={refresh}/></>}
 </Card>;
}
