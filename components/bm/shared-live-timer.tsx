import React,{useCallback,useEffect,useRef,useState} from "react";
import {AppState,View} from "react-native";
import {useNavigation} from "expo-router";
import {supabase} from "~/lib/bm/client";
import {sharedCommand,createSharedTimeline,sharedRemaining,sharedElapsedSeconds,type SharedAction,type SharedTimerRow,type SharedStep} from "~/lib/bm/live-play-sync";
import {durationLabel} from "~/lib/bm/live-play-prompts";
import {Action,Card,Choice,Hint,Text} from "./ui";
import {CountdownBeeps} from "./countdown-beeps";
import {prepareSharedTrack,SharedAmbientPlayer} from "./shared-ambient-player";
import {prepareMatchingAudio,pickMatchingAudio} from "~/lib/bm/shared-audio-match";
import {DeviceCueSettings,useDeviceTimerCue} from "./device-timer-cue";

type Snapshot={row:SharedTimerRow|null;received:number};
export function SharedTimer({rid,uid,durations,beepWindows,beepVolume,sharedSteps,trackId,musicVolume,localMusic,localNarration,voiceVolume,onClose}:{rid:string;uid:string;durations:number[];beepWindows:number[];beepVolume:number;sharedSteps:SharedStep[];trackId:number|null;musicVolume:number;localMusic:string|null;localNarration:Array<string|null>;voiceVolume:number;onClose:()=>void}){
 const navigation=useNavigation();
 const [snapshot,setSnapshot]=useState<Snapshot>({row:null,received:0});
 const latest=useRef(snapshot);
 const [now,setNow]=useState(()=>Date.now());
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [hold,setHold]=useState(false);
 const [connected,setConnected]=useState(false);
 const [shareContent,setShareContent]=useState(false);
 const [shareRecordings,setShareRecordings]=useState(false);
 const [matched,setMatched]=useState<Record<string,string>>({});
 const [matching,setMatching]=useState(false);
 const [audio,setAudio]=useState<{id:number;uri:string|number}|null>(null);
 const [audioError,setAudioError]=useState(false);
 const [mute,setMute]=useState(true);
 const [deviceCue,setDeviceCue]=useState<string|null>(null);
 const [beepOverrides,setBeepOverrides]=useState<Record<string,number>>({});
 const alive=useRef(true);
 const pending=useRef(false);
 const queued=useRef(false);
 const queuedCommand=useRef<SharedAction|null>(null);
 const foreground=useRef(true);
 const reconnectRequested=useRef(false);
 const install=useCallback((row:SharedTimerRow|null,latency=0)=>{
  if(!alive.current)return;
  const old=latest.current.row;
  if(row&&old&&row.session_id===old.session_id&&row.revision<old.revision)return;
  if(old?.session_id!==row?.session_id||row?.state==="ended"){setMatched({});setMute(true);}
  const now=Date.now();const next={row,received:now-Math.min(2000,Math.max(0,latency/2))};latest.current=next;setSnapshot(next);setNow(now);
 },[]);
 const run=useCallback(async(action:SharedAction):Promise<void>=>{
  if(!rid||!uid||!alive.current)return;
  if(!foreground.current&&["create","ready","start","skip","advance"].includes(action))return;
  if(pending.current){if(action==="read")queued.current=true;else{if(queuedCommand.current!=="stop"||action==="stop")queuedCommand.current=action;setBusy(true);}return;}
  pending.current=true;
  if(action!=="read"){setBusy(true);setError("");}
  try{
    let payload={audio:{},files:{} as Record<string,string>};
    if(action==="create"&&shareContent&&shareRecordings)payload=await prepareMatchingAudio(localMusic,localNarration);
    if(!alive.current||(!foreground.current&&["create","ready","start","skip","advance"].includes(action)))return;
    const sent=Date.now();
    const row=action==="create"&&shareContent?await createSharedTimeline(rid,sharedSteps,trackId,payload.audio):await sharedCommand(rid,action,action==="read"||action==="create"?undefined:latest.current.row?.session_id,action==="create"?durations:undefined);
    install(row,Date.now()-sent);
    if(alive.current&&action==="create")setMatched(payload.files);
    if(alive.current){setConnected(true);setError("");if(action==="read"&&reconnectRequested.current){reconnectRequested.current=false;if(foreground.current&&row?.state!=="running"&&latest.current.row?.state!=="running")setHold(false);}}
  }catch(e){if(alive.current){setConnected(false);setError(e instanceof Error?e.message:"Shared timer could not be reached.");if(action==="stop"||action==="pause")setHold(true);}}
  finally{
   pending.current=false;
   if(alive.current){const command=queuedCommand.current;queuedCommand.current=null;if(command){void run(command);}else{setBusy(false);if(queued.current&&foreground.current){queued.current=false;void run("read");}}}
  }
 },[rid,uid,durations,install,shareContent,sharedSteps,trackId,shareRecordings,localMusic,localNarration]);
 const leaveSafely=useCallback(()=>{
   foreground.current=false;queuedCommand.current=null;reconnectRequested.current=false;setHold(true);
   const r=latest.current.row;if(!r||r.state==="ended")return;
   const action=r.state==="running"?"pause":"unready";
   // Send immediately, even if a read is outstanding. The database serializes commands.
   void sharedCommand(rid,action,r.session_id).then(row=>install(row)).catch(()=>undefined);
 },[rid,install]);
 useEffect(()=>{
   alive.current=true;foreground.current=AppState.currentState==="active"&&navigation.isFocused();
   void run("read");
   const channel=supabase.channel("bm-shared-timer:"+rid+":"+uid).on("postgres_changes",{event:"*",schema:"public",table:"bm_live_play_sync",filter:"relationship_id=eq."+rid},()=>{if(foreground.current)void run("read");}).subscribe();
   const poll=setInterval(()=>{if(foreground.current)void run("read");},5000);
   const tick=setInterval(()=>{if(foreground.current)setNow(Date.now());},250);
   const offBlur=navigation.addListener("blur",leaveSafely);
   const offFocus=navigation.addListener("focus",()=>{foreground.current=true;void run("read");});
   const app=AppState.addEventListener("change",state=>{if(state!=="active")leaveSafely();else if(navigation.isFocused()){foreground.current=true;void run("read");}});
   return()=>{alive.current=false;clearInterval(poll);clearInterval(tick);offBlur();offFocus();app.remove();void supabase.removeChannel(channel);};
 },[rid,uid,navigation,run,leaveSafely]);
 const row=snapshot.row;
 const ambientId=row?.ambient_track??null;
 useEffect(()=>{let active=true;setAudio(null);setAudioError(false);if(ambientId!==null)void prepareSharedTrack(ambientId).then(uri=>{if(active)setAudio({id:ambientId,uri});}).catch(()=>{if(active)setAudioError(true);});return()=>{active=false;};},[ambientId]);
 const fresh=connected&&now-snapshot.received<12000;
 const mine=row&&(row.host_id===uid?row.host_ready:row.guest_ready);
 const partner=row&&(row.host_id===uid?row.guest_ready:row.host_ready);
 const remain=row?sharedRemaining(row,snapshot.received,now):0;
 const canCreate=durations.length>0&&durations.length<=100&&durations.every(n=>Number.isInteger(n)&&n>0)&&durations.reduce((a,b)=>a+b,0)<=10800;
 const open=!!row&&row.state!=="ended";
 const stepKey=row?row.session_id+":"+row.step_index:"";
 const musicHash=row?.audio_fingerprints?.music;
 const voiceHash=row?.audio_fingerprints?.narration?.[(row?.step_index??1)-1];
 const mediaReady=mute||(!musicHash||!!matched[musicHash])&&(!voiceHash||!!matched[voiceHash])&&(ambientId===null||audio?.id===ambientId);
 const elapsed=row?sharedElapsedSeconds(row,snapshot.received,now):0;
 const playShared=fresh&&!hold&&!mute&&row?.state==="running"&&remain>0;
 useDeviceTimerCue({voice:deviceCue,stepKey,playing:!!row&&fresh&&!hold&&row.state==="running"&&remain>0&&!voiceHash&&!mute,early:elapsed<3,volume:voiceVolume});
 async function matchFile(hash:string){const session=latest.current.row?.session_id;setMatching(true);setError("");try{const uri=await pickMatchingAudio(hash);if(uri&&alive.current&&latest.current.row?.session_id===session&&latest.current.row?.state!=="ended")setMatched(old=>({...old,[hash]:uri}));}catch(e){if(alive.current)setError(e instanceof Error?e.message:"Could not match the recording.");}finally{if(alive.current)setMatching(false);}}
 const localMatch=!!row&&row.host_id===uid&&row.durations.length===durations.length&&row.durations.every((v,i)=>v===durations[i]);
 const sharedStep=row?.shared_steps?.[row.step_index-1];
 const beepWindow=beepOverrides[stepKey]??sharedStep?.countdownBeep??(localMatch&&row?beepWindows[row.step_index-1]??0:0);
 return <Card><View className="gap-3 rounded-2xl p-3" style={{backgroundColor:"#170d14"}}>
   <Text className="text-h3" style={{color:"#e8bd91"}}>Two-phone shared timer</Text>
   <Hint>Open this panel on both phones. Timer-only mode is private. Choose Share timeline to send prompt wording and original ambient track to your connected partner. Matching recordings can be coordinated by fingerprint, but files stay local. Audio is muted initially until enabled on this phone. No remote device control.</Hint>
   {!!error&&<Text accessibilityRole="alert">{error}</Text>}
   <Text style={{color:fresh?"#a5ccff":"#f2a9ce"}}>{fresh?"Connected":"Not synchronized. Reconnect before continuing."}</Text>
   {!open&&<Choice label="Sharing" choices={["Timer only","Share timeline"]} value={shareContent?"Share timeline":"Timer only"} onChange={v=>setShareContent(v==="Share timeline")}/>}
   {!open&&shareContent&&<><Choice label="Private recordings" choices={["Do not share","Match local files"]} value={shareRecordings?"Match local files":"Do not share"} onChange={v=>setShareRecordings(v==="Match local files")}/><Hint>Only file fingerprints are sent, including matching prepared recordings if selected. Each phone must obtain the same audio files independently. No file upload or automatic transfer.</Hint></>}
   {!open&&<Action label={shareContent?"Share timeline and create timer":"Create shared timer from timeline"} disabled={busy||!fresh||!canCreate} onPress={()=>{setHold(false);void run("create");}}/>}
   {row&&open&&<>
     {sharedStep&&<><Text style={{color:sharedStep.partner==="wife"?"#f2a9ce":sharedStep.partner==="husband"?"#a5ccff":"#d4b8ff"}}>{sharedStep.partner.toUpperCase()}</Text><Text className="text-h3">{sharedStep.text}</Text></>}
     {ambientId!==null&&<><Hint>{audioError?"Shared audio unavailable.":audio?.id===ambientId?"Shared ambient audio ready.":"Preparing shared ambient audio…"}</Hint><Action secondary label={mute?"Enable music on this phone":"Mute music on this phone"} onPress={()=>setMute(v=>!v)}/>{audio?.id===ambientId&&<SharedAmbientPlayer key={stepKey+":"+ambientId} source={audio.uri} playing={fresh&&!hold&&!mute&&row.state==="running"&&remain>0} elapsed={elapsed} volume={musicVolume}/>}</>}
     {(musicHash||voiceHash)&&<><Action secondary label={mute?"Enable audio on this phone":"Mute audio on this phone"} onPress={()=>setMute(v=>!v)}/>
       {musicHash&&<><Hint>{matched[musicHash]?"Matching music ready.":"Choose the identical music file on this phone."}</Hint><Action secondary disabled={matching||row.state==="running"} label="Match music file" onPress={()=>void matchFile(musicHash)}/>{matched[musicHash]&&<SharedAmbientPlayer key={stepKey+musicHash} source={matched[musicHash]} playing={playShared} elapsed={elapsed} volume={musicVolume}/>}</>}
       {voiceHash&&<><Hint>{matched[voiceHash]?"Matching narration ready.":"Choose the identical narration file for this step."}</Hint><Action secondary disabled={matching||row.state==="running"} label="Match narration file" onPress={()=>void matchFile(voiceHash)}/>{matched[voiceHash]&&<SharedAmbientPlayer key={stepKey+voiceHash+"voice"} source={matched[voiceHash]} playing={playShared} elapsed={elapsed} volume={voiceVolume} loop={false}/>}</>}
     </>}
     {row.state!=="running"&&<DeviceCueSettings voice={deviceCue} onChange={setDeviceCue} volume={voiceVolume}/>}
     {deviceCue&&<Action secondary label={mute?"Enable local spoken cues / audio":"Mute local spoken cues / audio"} onPress={()=>setMute(v=>!v)}/>}
     {!!beepWindow&&<CountdownBeeps remaining={remain} window={beepWindow} active={fresh&&!hold&&row.state==="running"} version={stepKey} volume={beepVolume}/>}
     <Choice label="Countdown beeps on this phone" choices={["0","3","5","10"]} value={String(beepWindow)} display={v=>v==="0"?"Off":v+" sec"} onChange={v=>setBeepOverrides(old=>({...old,[stepKey]:Number(v)}))}/>
     <Hint>Host uses matching timeline beep settings by default. Each phone can override its own current step.</Hint>
     <Text>Step {row.step_index} of {row.durations.length} · {row.state}</Text>
     <Text className="text-h1" style={{color:"#e8bd91",textAlign:"center"}}>{fresh&&!hold?durationLabel(remain):"—"}</Text>
     {(hold||!fresh)&&<><Hint>This device is paused locally. Reconnect to confirm the latest state. If the shared timer is still running, pause it before continuing.</Hint><Action secondary label="Reconnect / view shared state" disabled={busy} onPress={()=>{reconnectRequested.current=true;void run("read");}}/>{hold&&fresh&&row.state==="running"&&<Action secondary label="Pause shared timer before resuming" disabled={busy} onPress={()=>{reconnectRequested.current=false;void run("pause");}}/>}</>}
     {!hold&&fresh&&(row.state==="waiting"||row.state==="paused")&&remain>0&&<>
       <Text>Your readiness: {mine?"Ready":"Not ready"} · Partner: {partner?"Ready":"Not ready"}</Text>
       <Action secondary label={mine?"Withdraw my readiness":"I am ready"} disabled={busy||matching||(!mine&&!mediaReady)} onPress={()=>void run(mine?"unready":"ready")}/>
       <Action label="Start / resume together" disabled={busy||!mine||!partner||!mediaReady} onPress={()=>void run("start")}/>
     </>}
     {!hold&&fresh&&row.state==="running"&&<Action secondary label="Pause both timers" disabled={busy} onPress={()=>{setHold(true);void run("pause");}}/>}
     {!hold&&fresh&&((row.state==="running"&&remain===0)||(row.state==="paused"&&remain===0))&&<Action label="Finish step / prepare next" disabled={busy} onPress={()=>void run("advance")}/>}
     {!hold&&fresh&&(row.state==="running"||row.state==="paused")&&remain>0&&<Action secondary label="Skip step (new readiness required)" disabled={busy} onPress={()=>void run("skip")}/>}
     <Action danger label="Stop shared timer" onPress={()=>{reconnectRequested.current=false;setHold(true);void run("stop");}}/>
   </>}
   {row?.state==="ended"&&<Hint>Shared timer ended. Start a new one only when both participants choose to.</Hint>}
   <Action secondary label="Refresh shared state" disabled={busy} onPress={()=>void run("read")}/>
   <Action secondary label="Leave shared timer" onPress={()=>{leaveSafely();onClose();}}/>
 </View></Card>;
}
