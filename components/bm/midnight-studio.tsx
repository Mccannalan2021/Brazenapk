import React, {memo,useCallback,useDeferredValue,useEffect,useMemo,useRef,useState} from "react";
import {AppState,Platform,Pressable,TextInput,View,Vibration} from "react-native";
import {router,useNavigation} from "expo-router";
import {randomUUID} from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import {VideoView,useVideoPlayer} from "expo-video";
import Svg,{Circle} from "react-native-svg";
import {Action,Card,Hint,Text} from "./ui";
import {useBMScope} from "~/lib/bm/provider";
import {openLivePlayDraft,writeLivePlayDraft} from "~/lib/bm/live-play-draft";
import {saveOfflineStudio,loadOfflineStudio,eraseOfflineStudio} from "~/lib/bm/live-play-offline";
import {SharedTimer} from "./shared-live-timer";
import {trackIdForName} from "./shared-ambient-player";
import {onlineManager} from "@tanstack/react-query";
import {enqueueFavourite,readOfflineDatabase,setOnlineFavourite} from "~/lib/bm/offline-database";
import {CountdownBeeps} from "./countdown-beeps";
import {prepareNarrationClip,deleteNarrationClip,type GeneratedNarration} from "~/lib/bm/live-play-narration";
import {matchesNarration,narrationConsent,matchesConsent,narrationUri,type NarrationConsent} from "~/lib/bm/narration-contract";
import {DeviceCueSettings,useDeviceTimerCue} from "./device-timer-cue";
import * as Sharing from "expo-sharing";
import {ambientGroups,generatedMusic} from "~/lib/bm/live-play-music";
import {prepareAmbient} from "~/lib/bm/live-play-music-cache";
import {recordPerformance} from "~/lib/bm/performance";
import {loadCoupleSettings,saveCoupleSettings} from "~/lib/bm/couple-experience";
import {builtInPrompts,validSequence,shuffled,type LiveSequence,categories,durationLabel,movePrompt,partnerColors,partnerLabels,secondsRemaining,scaleTimeline,remainingTimeline,validPrompt,type LivePrompt,type Partner} from "~/lib/bm/live-play-prompts";

import { saveCustom, useGuidedLibrary, useLibraryAuthors, useRefreshLibrary } from "~/lib/bm/library";
import { promptIdea, readSharedPrompt, templateCategory, templateIdea, sharedStepLimit } from "~/lib/bm/guided-library";
import { GuidedTemplates } from "./guided-templates";

const gold="#e8bd91";
// Original synthesized ambient starter loops, bundled for offline playback.
const starterMusic=[
  {name:"Midnight",uri:require("../../assets/live-play/midnight.wav") as number},
  {name:"Dark Romance",uri:require("../../assets/live-play/dark-romance.wav") as number},
  {name:"Slow Connection",uri:require("../../assets/live-play/slow-connection.wav") as number},
  {name:"Energy",uri:require("../../assets/live-play/energy.wav") as number},
  {name:"Relaxation",uri:require("../../assets/live-play/relaxation.wav") as number},
];
const inputStyle={color:"#fff0f3",borderWidth:1,borderColor:"#654054",borderRadius:12,padding:12} as const;
const blank=():LivePrompt=>({id:randomUUID(),text:"",seconds:30,partner:"both",narrator:"silent",category:"Connection"});
type SavedVoice={voiceId:string;name:string;createdBy:string};
function Chip({label,active,onPress,disabled=false}:{label:string;active?:boolean;onPress:()=>void;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityState={{selected:!!active,disabled}} disabled={disabled} onPress={onPress} style={{borderRadius:20,borderWidth:1,borderColor:active?gold:"#654054",backgroundColor:active?"#6e2445":"#24151f",paddingHorizontal:12,paddingVertical:8,opacity:disabled?0.4:1}}><Text style={{color:"#fff0f3"}}>{label}</Text></Pressable>;
}
const Row=({children}:{children:React.ReactNode})=><View className="flex-row flex-wrap items-center gap-2">{children}</View>;
function PromptEditor({prompt,onChange,voices}:{prompt:LivePrompt;onChange:(p:LivePrompt)=>void;voices:SavedVoice[]}) {
  const colors=partnerColors[prompt.partner];
  return <View className="gap-3 rounded-2xl border p-3" style={{backgroundColor:colors.background,borderColor:colors.border}}>
    <TextInput accessibilityLabel="Prompt wording" value={prompt.text} onChangeText={text=>onChange({...prompt,text})} maxLength={250} multiline placeholder="Enter your prompt" placeholderTextColor="#b894a5" style={inputStyle}/>
    <Text style={{color:colors.accent}}>Who performs it?</Text>
    <Row>{(["wife","husband","both"] as Partner[]).map(partner=><Chip key={partner} label={partnerLabels[partner]} active={prompt.partner===partner} onPress={()=>onChange({...prompt,partner})}/>)}</Row>
    <Row><View className="flex-1 gap-1"><Text>Minutes</Text><TextInput accessibilityLabel="Minutes" keyboardType="number-pad" value={String(Math.floor(prompt.seconds/60))} onChangeText={v=>onChange({...prompt,seconds:Math.min(10800,(Number(v.replace(/[^0-9]/g,""))||0)*60+prompt.seconds%60)})} maxLength={3} style={inputStyle}/></View>
    <View className="flex-1 gap-1"><Text>Seconds</Text><TextInput accessibilityLabel="Seconds" keyboardType="number-pad" value={String(prompt.seconds%60)} onChangeText={v=>onChange({...prompt,seconds:Math.min(10800,Math.floor(prompt.seconds/60)*60+Math.min(59,Number(v.replace(/[^0-9]/g,""))||0))})} maxLength={2} style={inputStyle}/></View></Row>
    <Text style={{color:gold}}>Countdown beeps</Text>
    <Row>{([0,3,5,10] as const).map(n=><Chip key={n} label={n?n+" seconds":"Off"} active={(prompt.countdownBeep??0)===n} onPress={()=>onChange({...prompt,countdownBeep:n})}/>)}</Row>
    <Hint>One short tone each second during the selected final countdown. No tones while paused.</Hint>
    <Text style={{color:gold}}>Narrator preference</Text>
    <Row>{[{voiceId:"silent",name:"Silent"},{voiceId:"female",name:"Female"},{voiceId:"male",name:"Male"},...voices].map(v=><Chip key={v.voiceId} label={v.name} active={prompt.narrator===v.voiceId} onPress={()=>onChange({...prompt,narrator:v.voiceId})}/>)}</Row>
    <Hint>Choose a narrator preference or attach your own recording below. A saved character voice can prepare a recording for this session using the explicit generation action below.</Hint>
    <Text style={{color:gold}}>Category</Text><Row>{categories.map(category=><Chip key={category} label={category} active={prompt.category===category} onPress={()=>onChange({...prompt,category})}/>)}</Row>
  </View>;
}
const LocalMusic=memo(function LocalMusic({uri,playing,volume}:{uri:string|number;playing:boolean;volume:number}) {
  const player=useVideoPlayer(uri,p=>{p.loop=true;p.audioMixingMode="mixWithOthers";});
  useEffect(()=>{player.volume=volume/100;},[player,volume]);
  useEffect(()=>{if(playing)player.play();else player.pause();return()=>{player.pause();};},[player,playing]);
  return <VideoView player={player} nativeControls={false} style={{width:1,height:1,opacity:0}}/>;
});
const NarrationPlayer=memo(function NarrationPlayer({uri,playing,volume,onSpeaking,onError}:{uri:string;playing:boolean;volume:number;onSpeaking:(v:boolean)=>void;onError:(v:string)=>void}) {
  const player=useVideoPlayer(uri,p=>{p.loop=false;p.audioMixingMode="mixWithOthers";});
  const ended=useRef(false);
  useEffect(()=>{player.volume=volume/100;},[player,volume]);
  useEffect(()=>{
    const done=player.addListener("playToEnd",()=>{ended.current=true;onSpeaking(false);});
    const change=player.addListener("playingChange",e=>onSpeaking(e.isPlaying));
    const status=player.addListener("statusChange",e=>{if(e.status==="error"){ended.current=true;onSpeaking(false);onError("Narration audio could not play. The timer will continue.");}});
    return()=>{done.remove();change.remove();status.remove();player.pause();onSpeaking(false);};
  },[player,onSpeaking,onError]);
  useEffect(()=>{if(playing&&!ended.current)player.play();else player.pause();return()=>{player.pause();};},[player,playing]);
  return <VideoView player={player} nativeControls={false} style={{width:1,height:1,opacity:0}}/>;
});
export function MidnightStudio({libraryOnly=false,onClose}:{libraryOnly?:boolean;onClose:()=>void}) {
  const {rid,uid}=useBMScope();
  return <ScopedStudio key={rid+":"+uid} rid={rid} uid={uid} libraryOnly={libraryOnly} onClose={onClose}/>;
}
function ScopedStudio({rid,uid,libraryOnly:startInLibrary,onClose}:{rid:string;uid:string;libraryOnly:boolean;onClose:()=>void}) {
  const navigation=useNavigation();
  const [restore]=useState(()=>openLivePlayDraft(uid,rid));
  const [libraryOnly,setLibraryOnly]=useState(startInLibrary);
  const initial=restore.draft;
  const authors=useLibraryAuthors();
  const refreshLibrary=useRefreshLibrary();
  const [showSequences,setShowSequences]=useState(false);
  const [showLibrary,setShowLibrary]=useState(libraryOnly);
  const browsing=showSequences||showLibrary;
  const {data:cards,refetch:refreshShared,isError:sharedError,isFetching:fetchingShared}=useGuidedLibrary(browsing);
  const [author,setAuthor]=useState<"all"|"mine"|"partner"|"built-in">("all");
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>setNotice(""),6000);
    return()=>clearTimeout(timer);
  },[notice]);
  const sharedTemplates=useMemo(()=>(cards??[]).filter(c=>c.category===templateCategory),[cards]);
  const sharedPrompts=useMemo(()=>(cards??[]).flatMap(card=>{
    const prompt=readSharedPrompt(card);
    return prompt ? [{prompt,card}] : [];
  }),[cards]);
  useEffect(()=>navigation.addListener("focus",()=>{if(browsing)void refreshShared();}),[navigation,refreshShared,browsing]);
  const [restored,setRestored]=useState(!!initial);
  const [vaultBusy,setVaultBusy]=useState(false);
  const [sharedOpen,setSharedOpen]=useState(false);
  const [vaultNotice,setVaultNotice]=useState("");
  const vaultLock=useRef(false);
  const [saved,setSaved]=useState<LivePrompt[]>([]);
  const [sequences,setSequences]=useState<LiveSequence[]>([]);
  const [sequenceName,setSequenceName]=useState(initial?.name??"");
  const [vibrate,setVibrate]=useState(initial?.vibrate??false);
  const [confirmEach,setConfirmEach]=useState(initial?.confirmEach??false);
  const [expanded,setExpanded]=useState<string|null>(null);
  const [repeatCount,setRepeatCount]=useState(2);
  const [bulk,setBulk]=useState<string[]>([]);
  const [favourites,setFavourites]=useState<string[]>([]);
  const [favouritesOnly,setFavouritesOnly]=useState(false);
  const [partnerFilter,setPartnerFilter]=useState<Partner|"all">("all");
  const saving=useRef(false);
  const libraryRevision=useRef(0);
  const [libraryRefresh,setLibraryRefresh]=useState(0);
  const [refreshingLibrary,setRefreshingLibrary]=useState(false);
  const [voices,setVoices]=useState<SavedVoice[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [offlineLibrary,setOfflineLibrary]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [steps,setSteps]=useState<LivePrompt[]>(()=>initial?.steps??[blank()]);
  const [removed,setRemoved]=useState<{prompt:LivePrompt;index:number}|null>(null);
  const [showReview,setShowReview]=useState(false);
  const [timelineScale,setTimelineScale]=useState(100);
  const [draft,setDraft]=useState<LivePrompt|null>(null);
  const [category,setCategory]=useState("All");
  const [search,setSearch]=useState("");
  const deferredSearch=useDeferredValue(search);
  const [performanceMode,setPerformanceMode]=useState<"Eco"|"Adaptive"|"Turbo">(initial?.performanceMode??"Adaptive");
  const [limit,setLimit]=useState(12);
  const [phase,setPhase]=useState<"setup"|"active"|"paused"|"between"|"ended">("setup");
  const [ready1,setReady1]=useState(false);
  const [ready2,setReady2]=useState(false);
  const [solo,setSolo]=useState(initial?.solo??false);
  const [index,setIndex]=useState(0);
  const [remaining,setRemaining]=useState(0);
  const [span,setSpan]=useState(1);
  const deadline=useRef(0);
  const paused=useRef(0);
  const [music,setMusic]=useState<{uri:string|number;name:string}|null>(null);
  const [volume,setVolume]=useState(initial?.volume??60);
  const [voiceVolume,setVoiceVolume]=useState(initial?.voiceVolume??90);
  const [beepVolume,setBeepVolume]=useState(60);
  const [duckMusic,setDuckMusic]=useState(initial?.duckMusic??true);
  const [speaking,setSpeaking]=useState(false);
  const [clipVersion,setClipVersion]=useState(0);
  const [clips,setClips]=useState<Record<string,{uri:string;name:string}>>({});
  const [previewClip,setPreviewClip]=useState<string|null>(null);
  const [generated,setGenerated]=useState<Record<string,GeneratedNarration>>({});
  const [generateConfirm,setGenerateConfirm]=useState<NarrationConsent|null>(null);
  const [pickingNarration,setPickingNarration]=useState(false);
  const [deviceCue,setDeviceCue]=useState<string|null>(null);
  const [generating,setGenerating]=useState<string|null>(null);
  const narrationRequest=useRef(0);
  const narrationBusy=useRef(false);
  const ownedNarration=useRef(new Set<string>());
  const studioAlive=useRef(true);
  const latestSteps=useRef(steps);
  latestSteps.current=steps;
  useEffect(()=>{
    studioAlive.current=true;
    return()=>{studioAlive.current=false;++narrationRequest.current;for(const uri of ownedNarration.current)deleteNarrationClip(uri);ownedNarration.current.clear();};
  },[]);
  useEffect(()=>{
    const stale=Object.entries(generated).filter(([id,g])=>!steps.some(p=>p.id===id&&matchesNarration(p,g)));
    if(!stale.length)return;
    setGenerated(old=>{const next={...old};for(const [id,g] of stale){if(next[id]===g)delete next[id];}return next;});
  },[steps,generated]);
  useEffect(()=>{
    const used=new Set(Object.values(generated).map(g=>g.uri));
    for(const uri of ownedNarration.current)if(!used.has(uri)){deleteNarrationClip(uri);ownedNarration.current.delete(uri);}
  },[generated]);
  const [musicGroup,setMusicGroup]=useState("Midnight");
  const [preparingMusic,setPreparingMusic]=useState(false);
  const musicRequest=useRef(0);
  const [preview,setPreview]=useState(false);
  const [narratorDefault,setNarratorDefault]=useState(initial?.narratorDefault??"silent");
  const current=steps[index];
  useEffect(()=>{if(!libraryOnly)writeLivePlayDraft(restore.ticket,{steps,name:sequenceName,solo,confirmEach,vibrate,volume,voiceVolume,duckMusic,narratorDefault,performanceMode});},[libraryOnly,restore.ticket,steps,sequenceName,solo,confirmEach,vibrate,volume,voiceVolume,duckMusic,narratorDefault,performanceMode]);
  const resetReady=useCallback(()=>{setReady1(false);setReady2(false);},[]);
  const ready=ready1&&(solo||ready2);
  useEffect(()=>{
    let alive=true;
    if(!rid||!uid){setLoaded(true);return;}
    let inFlight=false;
    const refresh=()=>{
    if(!alive||inFlight||saving.current)return;
    inFlight=true;const revision=++libraryRevision.current;setRefreshingLibrary(true);
    void loadCoupleSettings(rid,uid).then(raw=>{
      if(!alive||revision!==libraryRevision.current)return;
      const s=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
      setSaved(Array.isArray(s.livePlayPrompts)?s.livePlayPrompts.filter(validPrompt):[]);
      setSequences(Array.isArray(s.livePlaySequences)?s.livePlaySequences.filter(validSequence):[]);
      setFavourites(Array.isArray(s.livePlayFavourites)?s.livePlayFavourites.filter((x):x is string=>typeof x==="string"):[]);
      setVoices(Array.isArray(s.voiceLabCharacters)?s.voiceLabCharacters.filter((v):v is SavedVoice=>!!v&&typeof v==="object"&&v.createdBy===uid&&typeof v.voiceId==="string"&&typeof v.name==="string"):[]);
      setLoaded(true);
    }).catch(()=>{if(alive&&revision===libraryRevision.current)setError("Private library could not load. Built-in prompts are still available.");}).finally(()=>{inFlight=false;if(alive)setRefreshingLibrary(false);});
    };
    refresh();const off=navigation.addListener("focus",refresh);
    return()=>{alive=false;off();};
  },[rid,uid,navigation,libraryRefresh]);
  async function offlineAction(action:"save"|"load"|"erase"){
    if(!rid||!uid||vaultLock.current)return;
    vaultLock.current=true;setVaultBusy(true);setError("");setVaultNotice("");
    const scope=uid+":"+rid;
    try{
      if(action==="save"){
        if(!loaded)throw new Error("Load the private library before saving an offline copy.");
        const draft=steps.some(p=>p.text.trim())?{steps,name:sequenceName,solo,confirmEach,vibrate,volume,voiceVolume,duckMusic,narratorDefault,performanceMode}:null;
        await saveOfflineStudio(scope,restore.ticket,{...(libraryOnly?{}:{draft}),prompts:saved,sequences,favourites});
        setVaultNotice("Encrypted offline copy saved on this device.");
      }else if(action==="load"){
        const copy=await loadOfflineStudio(scope,restore.ticket);if(!copy)throw new Error("No encrypted copy for this account and relationship.");
        if(!loaded){setSaved(copy.prompts);setSequences(copy.sequences);setFavourites(copy.favourites);setOfflineLibrary(true);}
        const queued=await readOfflineDatabase(uid,rid).catch(()=>null);if(queued)setFavourites(old=>{const ids=new Set(old);for(const m of queued.queue)if(m.kind==="favourite"){if(m.desired)ids.add(m.promptId);else ids.delete(m.promptId);}return [...ids];});
        const d=copy.draft;
        if(d&&!libraryOnly){setSteps(d.steps);setSequenceName(d.name);setSolo(d.solo);setConfirmEach(d.confirmEach);setVibrate(d.vibrate);setVolume(d.volume);setVoiceVolume(d.voiceVolume);setDuckMusic(d.duckMusic);setNarratorDefault(d.narratorDefault);setPerformanceMode(d.performanceMode);setClips({});setPreviewClip(null);setPreview(false);setRemoved(null);setExpanded(null);setShowReview(false);resetReady();}
        setVaultNotice(loaded?(libraryOnly?"Current online library retained.":d?"Encrypted draft restored. Current online library retained.":"No saved draft in this copy. Current online library retained."):"Encrypted offline library restored for browsing and importing. Reconnect to save library edits.");
      }else{await eraseOfflineStudio(scope,restore.ticket);setVaultNotice("Encrypted offline copy cleared.");}
    }catch(e){setError(e instanceof Error?e.message:"Encrypted storage operation failed.");}
    finally{vaultLock.current=false;setVaultBusy(false);}
  }
  async function share(item:LivePrompt|LiveSequence, fromEditor=false) {
    if(!uid||!rid||saving.current)return;
    saving.current=true;
    setBusy(true);setError("");setNotice("");
    try {
      const own = sharedPrompts.find(x=>x.prompt.id===item.id && x.card.mine);
      const idea = "steps" in item ? templateIdea(item) : promptIdea(item,own?.card.id??randomUUID());
      await saveCustom(idea);
      if(fromEditor)setDraft(current=>current===item?null:current);
      if("steps" in item)setSequenceName(current=>current.trim()===item.name?"":current);
      else {setCategory("All");setPartnerFilter("all");setAuthor("mine");setFavouritesOnly(false);setSearch("");}
      setNotice(("steps" in item?"Template":"Prompt")+" shared by "+authors.mine+".");
      await refreshLibrary();
    }catch(e){setError(e instanceof Error?e.message:"Could not save to the shared library.");}
    finally{saving.current=false;setBusy(false);}
  }
  async function persist(prompt:LivePrompt) {
    if(!validPrompt(prompt)||!loaded||!rid||!uid||saving.current)return;
    saving.current=true;++libraryRevision.current;
    setBusy(true);setError("");setNotice("");
    try {
      const latest=await loadCoupleSettings(rid,uid);
      const values=latest&&typeof latest==="object"?(latest as Record<string,unknown>).livePlayPrompts:null;
      const next=(Array.isArray(values)?values.filter(validPrompt):[]).filter(p=>p.id!==prompt.id);
      if(next.length>=100)throw new Error("Private library limit is 100 saved prompts.");
      next.push(prompt);
      await saveCoupleSettings(rid,uid,{livePlayPrompts:next});
      setSaved(next);setDraft(null);setNotice("Prompt saved privately.");
    }catch(e){setError(e instanceof Error?e.message:"Save failed. The prompt has not been saved.");}
    finally{saving.current=false;setBusy(false);}
  }
  async function saveSequence(){
    const seq={id:randomUUID(),name:sequenceName.trim(),steps:steps.map(p=>({...p}))};
    if(!validSequence(seq)||!rid||!uid||!loaded||saving.current)return;
    saving.current=true;++libraryRevision.current;setBusy(true);setError("");setNotice("");
    try{
      const raw=await loadCoupleSettings(rid,uid);
      const existing=raw&&typeof raw==="object"?(raw as Record<string,unknown>).livePlaySequences:null;
      const next=Array.isArray(existing)?existing.filter(validSequence):[];
      if(next.length>=20)throw new Error("Private sequence limit is 20.");
      next.push(seq);
      await saveCoupleSettings(rid,uid,{livePlaySequences:next});
      setSequences(next);setSequenceName("");setNotice("Template saved privately.");
    }catch(e){setError(e instanceof Error?e.message:"Sequence was not saved.");}
    finally{saving.current=false;setBusy(false);}
  }
  async function toggleFavourite(id:string){
    if(!rid||!uid||(!loaded&&!offlineLibrary)||saving.current)return;
    saving.current=true;++libraryRevision.current;setBusy(true);setError("");setNotice("");
    const next=!favourites.includes(id);
    try{
      if(!onlineManager.isOnline()){await enqueueFavourite(uid,rid,id,next);setFavourites(old=>next?[...new Set([...old,id])]:old.filter(v=>v!==id));setVaultNotice("Favourite queued. Synchronize in Support & Diagnostics when connected.");}
      else setFavourites(await setOnlineFavourite(uid,rid,id,next));
    }catch(e){setError(e instanceof Error?e.message:"Favourite was not saved.");}
    finally{saving.current=false;setBusy(false);}
  }
  const favouriteSet=useMemo(()=>new Set(favourites),[favourites]);
  const bulkSet=useMemo(()=>new Set(bulk),[bulk]);
  const catalogue=useMemo(()=>[
    ...sharedPrompts.map(({prompt,card})=>({prompt,source:card.mine?"mine":"partner",shared:true})),
    ...saved.map(prompt=>({prompt,source:"mine",shared:false})),
    ...builtInPrompts.map(prompt=>({prompt,source:"built-in",shared:false})),
  ],[sharedPrompts,saved]);
  const visible=useMemo(()=>{
    const term=deferredSearch.trim().toLowerCase();
    return catalogue.filter(({prompt:p,source})=>(author==="all"||source===author)&&
      (category==="All"||p.category===category)&&(partnerFilter==="all"||p.partner===partnerFilter)&&
      (!favouritesOnly||favouriteSet.has(p.id))&&p.text.toLowerCase().includes(term));
  },[catalogue,author,category,deferredSearch,partnerFilter,favouritesOnly,favouriteSet]);
  function importTemplate(seq:LiveSequence){
    loadSequence(seq);setLibraryOnly(false);setShowSequences(false);setShowLibrary(false);
    setSequenceName(seq.name);setNotice("Imported a copy of "+seq.name+".");
  }
  function loadSequence(seq:LiveSequence){setRemoved(null);setShowReview(false);setSteps(seq.steps.map(p=>({...p,id:randomUUID()})));setExpanded(null);setClips({});setPreviewClip(null);resetReady();}
  function randomSequence(){const pool=builtInPrompts.filter(p=>p.partner==="both"&&!["Check-ins","Aftercare"].includes(p.category));const start=builtInPrompts.find(p=>p.category==="Check-ins"&&p.partner==="both")!;const end=builtInPrompts.find(p=>p.category==="Aftercare"&&p.partner==="both")!;loadSequence({id:"random",name:"Random",steps:[start,...shuffled(pool).slice(0,8),end]});}
  const total=useMemo(()=>steps.reduce((n,p)=>n+p.seconds,0),[steps]);
  const syncDurations=useMemo(()=>steps.every(validPrompt)?steps.map(p=>p.seconds):[],[steps]);
  const syncBeeps=useMemo(()=>steps.map(p=>p.countdownBeep??0),[steps]);
  const sharedSteps=useMemo(()=>steps.map(p=>({text:p.text,seconds:p.seconds,partner:p.partner,countdownBeep:p.countdownBeep??0})),[steps]);
  const localNarration=useMemo(()=>steps.map(p=>narrationUri(p,clips[p.id],generated[p.id])),[steps,clips,generated]);
  const futureSeconds=useMemo(()=>remainingTimeline(steps,index,0),[steps,index]);
  const beginStep=useCallback((i:number)=>{
    const p=steps[i];
    if(!p){deadline.current=0;setPhase("ended");return;}
    setSpeaking(false);setClipVersion(v=>v+1);
    if(vibrate&&i>0)Vibration.vibrate(100);
    setIndex(i);setSpan(p.seconds);setRemaining(p.seconds);deadline.current=Date.now()+p.seconds*1000;
  },[steps,vibrate]);
  const pause=useCallback(()=>{
    ++narrationRequest.current;setGenerateConfirm(null);setPreview(false);setPreviewClip(null);setReady1(false);setReady2(false);
    if(phase!=="active"||!deadline.current)return;
    Vibration.cancel();
    paused.current=Math.max(0,deadline.current-Date.now());
    deadline.current=0;setRemaining(Math.ceil(paused.current/1000));setReady1(false);setReady2(false);setPhase("paused");
  },[phase]);
  useEffect(()=>()=>{++musicRequest.current;Vibration.cancel();},[]);
  useEffect(()=>{
    const blur=navigation.addListener("blur",pause);
    const app=AppState.addEventListener("change",s=>{if(s!=="active")pause();});
    return()=>{blur();app.remove();};
  },[navigation,pause]);
  useEffect(()=>{
    if(phase!=="active")return;
    const tick=()=>{if(!deadline.current)return;const n=secondsRemaining(deadline.current,Date.now());setRemaining(n);if(n===0){if(confirmEach&&index+1<steps.length){deadline.current=0;setReady1(false);setReady2(false);setPhase("between");}else beginStep(index+1);}};
    const id=setInterval(tick,performanceMode==="Eco"?500:performanceMode==="Turbo"?100:250);return()=>clearInterval(id);
  },[phase,index,beginStep,performanceMode,confirmEach,steps.length]);
  function add(p:LivePrompt){setSteps(old=>[...old.filter(x=>x.text.trim()||old.length>1),{...p,id:randomUUID()}].slice(0,100));resetReady();}
  const capacity=100-(steps.length===1&&!steps[0].text.trim()?0:steps.length);
  function addSelected(){
    const byId=new Map(catalogue.map(({prompt})=>[prompt.id,prompt]));
    const selected=bulk.map(id=>byId.get(id)).filter((p):p is LivePrompt=>!!p);
    if(selected.length!==bulk.length||selected.length>capacity){
      setError("Selection changed or exceeds 100 prompts. Clear it and select again.");return;
    }
    setSteps(old=>[...old.filter(x=>x.text.trim()||old.length>1),...selected.map(p=>({...p,id:randomUUID()}))]);
    if(libraryOnly)setShowLibrary(false);
    setLibraryOnly(false);setBulk([]);resetReady();setNotice("Imported "+selected.length+" prompts.");
  }
  function removeStep(p:LivePrompt,i:number){setRemoved({prompt:p,index:i});setSteps(old=>old.filter(x=>x.id!==p.id));if(previewClip===p.id)setPreviewClip(null);resetReady();}
  function undoRemove(){if(!removed||steps.length>=100)return;setSteps(old=>{const next=[...old];next.splice(Math.min(removed.index,next.length),0,removed.prompt);return next;});setRemoved(null);resetReady();}
  const change=useCallback((id:string,p:LivePrompt)=>{setGenerateConfirm(c=>c?.id===id&&!matchesConsent(p,c)?null:c);setPreviewClip(v=>v===id?null:v);setSteps(old=>old.map(x=>x.id===id?p:x));resetReady();},[resetReady]);
  async function chooseAmbient(track:typeof generatedMusic[number]){
    const request=++musicRequest.current;const started=Date.now();setPreview(false);setPreparingMusic(true);setError("");resetReady();
    try{const uri=await prepareAmbient(track.id);if(request===musicRequest.current)setMusic({uri,name:track.name});}
    catch{if(request===musicRequest.current)setError("Could not prepare this offline ambient track.");}
    finally{recordPerformance("live-play:ambient-prepare",Date.now()-started);if(request===musicRequest.current)setPreparingMusic(false);}
  }
  async function generateNarration(p:LivePrompt){
    if(narrationBusy.current||Platform.OS==="web"||!rid||!uid||!voices.some(v=>v.voiceId===p.narrator)||p.text.trim().length<10||!navigation.isFocused()||AppState.currentState!=="active")return;
    if(!matchesConsent(p,generateConfirm)||!latestSteps.current.some(x=>matchesConsent(x,generateConfirm))){setGenerateConfirm(null);setError("Prompt or voice changed. Confirm again before preparing.");return;}
    if(Object.keys(generated).length>=20&&!generated[p.id]){setError("Prepare at most 20 generated recordings in this session.");return;}
    if(!onlineManager.isOnline()){setError("Reconnect to prepare a voice recording.");return;}
    narrationBusy.current=true;const request=++narrationRequest.current;
    setGenerateConfirm(null);setGenerating(p.id);setPreviewClip(null);setError("");resetReady();
    try{
      const clip=await prepareNarrationClip(rid,uid,p);
      if(!studioAlive.current||request!==narrationRequest.current||!navigation.isFocused()||AppState.currentState!=="active"||!latestSteps.current.some(x=>x.id===p.id&&matchesNarration(x,clip))){deleteNarrationClip(clip.uri);return;}
      ownedNarration.current.add(clip.uri);
      setGenerated(old=>({...old,[p.id]:clip}));
      setClips(old=>{const next={...old};delete next[p.id];return next;});
    }catch{if(studioAlive.current&&request===narrationRequest.current)setError("Could not prepare narration. Voice Labs must be available; check the connection and provider credits before retrying.");}
    finally{narrationBusy.current=false;if(studioAlive.current)setGenerating(null);}
  }
  async function pickNarration(id:string){
    if(narrationBusy.current)return;
    narrationBusy.current=true;setPickingNarration(true);setGenerateConfirm(null);setPreviewClip(null);resetReady();
    try{const result=await DocumentPicker.getDocumentAsync({type:"audio/*",copyToCacheDirectory:false});if(studioAlive.current&&navigation.isFocused()&&latestSteps.current.some(p=>p.id===id)&&!result.canceled&&result.assets[0]){const asset=result.assets[0];setGenerated(old=>{const next={...old};delete next[id];return next;});setClips(old=>({...old,[id]:{uri:asset.uri,name:asset.name}}));}}
    catch{if(studioAlive.current)setError("Could not select this narration recording.");}
    finally{narrationBusy.current=false;if(studioAlive.current)setPickingNarration(false);}
  }
  async function exportPrepared(p:LivePrompt){
    const recording=generated[p.id];
    if(!recording||!matchesNarration(p,recording)||!studioAlive.current||!navigation.isFocused()||AppState.currentState!=="active")return;
    try{if(!await Sharing.isAvailableAsync())throw Error("Sharing unavailable.");if(studioAlive.current&&navigation.isFocused()&&AppState.currentState==="active"&&latestSteps.current.some(x=>x.id===p.id&&matchesNarration(x,recording)))await Sharing.shareAsync(recording.uri,{mimeType:"audio/mpeg",dialogTitle:"Export private narration"});}
    catch{if(studioAlive.current)setError("Could not open the recording share sheet.");}
  }
  function randomAmbient(){const choices=generatedMusic.filter(t=>t.group===musicGroup&&t.name!==music?.name);if(choices.length)void chooseAmbient(choices[Math.floor(Math.random()*choices.length)]);}
  async function pickMusic(){
    ++musicRequest.current;setPreparingMusic(false);
    try{const result=await DocumentPicker.getDocumentAsync({type:"audio/*",copyToCacheDirectory:true});if(!result.canceled&&result.assets[0]){setPreview(false);setMusic({uri:result.assets[0].uri,name:result.assets[0].name});resetReady();}}
    catch{setError("Could not import this audio file.");}
  }
  function clearDraft(){writeLivePlayDraft(restore.ticket,null);setSteps([blank()]);setSequenceName("");setRemoved(null);setExpanded(null);setClips({});setPreviewClip(null);setShowReview(false);setRestored(false);resetReady();}
  const close=()=>{++narrationRequest.current;setGenerateConfirm(null);++musicRequest.current;deadline.current=0;setPreview(false);setPreviewClip(null);setPhase("ended");onClose();};
  const extend=(n:number)=>{if(phase!=="active"||!deadline.current)return;deadline.current+=n*1000;setSpan(v=>v+n);setRemaining(secondsRemaining(deadline.current,Date.now()));};
  const active=phase==="active"||phase==="paused"||phase==="between";
  const clipId=active?current?.id:previewClip;
  const selectedPrompt=steps.find(p=>p.id===clipId);
  const selectedGenerated=clipId?generated[clipId]:undefined;
  const selectedClip=clipId&&phase!=="between"?(clips[clipId]??(selectedPrompt&&selectedGenerated&&matchesNarration(selectedPrompt,selectedGenerated)?selectedGenerated:undefined)):undefined;
  useDeviceTimerCue({voice:deviceCue,stepKey:String(clipVersion),playing:phase==="active"&&!selectedClip&&!sharedOpen&&!libraryOnly,early:span-remaining<3,volume:voiceVolume});
  const readiness=<Row><Chip label={solo?"I am ready":"Partner 1 ready"} active={ready1} onPress={()=>setReady1(v=>!v)}/>{!solo&&<Chip label="Partner 2 ready" active={ready2} onPress={()=>setReady2(v=>!v)}/>}</Row>;
  if(sharedOpen)return <SharedTimer rid={rid} uid={uid} durations={syncDurations} beepWindows={syncBeeps} beepVolume={beepVolume} sharedSteps={sharedSteps} trackId={music?trackIdForName(music.name):null} musicVolume={volume} localMusic={music&&typeof music.uri==="string"&&trackIdForName(music.name)===null?music.uri:null} localNarration={localNarration} voiceVolume={voiceVolume} onClose={()=>{setSharedOpen(false);resetReady();}}/>;
  const promptLibrary=showLibrary&&phase==="setup"&&<>
      <Text className="text-h5" style={{color:gold}}>Prompt Library · {builtInPrompts.length} built-in</Text>
      <Action secondary label={refreshingLibrary||fetchingShared?"Refreshing…":"Refresh library"} disabled={busy||refreshingLibrary||fetchingShared||!uid||!rid} onPress={()=>{void refreshShared();setLibraryRefresh(v=>v+1);}}/>
      <Hint>Filter by creator</Hint>
      <Row>{(["all","mine","partner","built-in"] as const).map(key=>
        <Chip key={key} label={key==="all"?"Everyone":key==="built-in"?"Built-in":authors[key]+(key==="mine"?" (you)":"")}
          active={author===key} onPress={()=>{setAuthor(key);setLimit(12);}}/>)}</Row>
      {!!bulk.length&&<Row><Chip label={"Import selected ("+bulk.length+")"} disabled={bulk.length>capacity} onPress={addSelected}/>
        <Chip label="Clear selection" onPress={()=>setBulk([])}/></Row>}
      {bulk.length>capacity&&<Hint>Your timeline has room for {capacity} more prompts.</Hint>}
      <TextInput accessibilityLabel="Search prompts" value={search} onChangeText={v=>{setSearch(v);setLimit(12);}} placeholder="Search saved prompts..." placeholderTextColor="#b894a5" style={inputStyle}/>
      <Row>{["All",...categories].map(c=><Chip key={c} label={c} active={category===c} onPress={()=>{setCategory(c);setLimit(12);}}/>)}</Row>
      <Hint>Filter by who performs the prompt</Hint>
      <Row>{(["all","wife","husband","both"] as const).map(p=><Chip key={p} label={p==="all"?"All partners":partnerLabels[p]} active={partnerFilter===p} onPress={()=>{setPartnerFilter(p);setLimit(12);}}/>)}<Chip label="Favourites" active={favouritesOnly} onPress={()=>{setFavouritesOnly(v=>!v);setLimit(12);}}/></Row>
      <Action secondary label="Create library prompt" disabled={!!draft||busy} onPress={()=>{setDraft(blank());setNotice("");}}/>
      {draft&&<>
        <PromptEditor prompt={draft} voices={voices} onChange={setDraft}/>
        <Hint>Shared prompts appear under your name for both of you. Personal voices and recordings stay private.</Hint>
        <Action label={draft.id.startsWith("shared-")?"Update shared prompt":"Share prompt as "+authors.mine}
          disabled={busy||!uid||!rid||!validPrompt(draft)} onPress={()=>void share(draft,true)}/>
        {!draft.id.startsWith("shared-")&&<Action secondary label="Save private prompt" disabled={busy||!loaded||!uid||!rid||!validPrompt(draft)} onPress={()=>void persist(draft)}/>}
        <Action secondary label="Cancel" disabled={busy} onPress={()=>setDraft(null)}/>
      </>}
      {!libraryOnly&&!!notice&&<Hint>{notice}</Hint>}
      {!!draft&&!!error&&<Hint>{error}</Hint>}
      {!visible.length&&!fetchingShared&&<Hint>No matching prompts. Change filters or refresh the library.</Hint>}
      {visible.slice(0,limit).map(({prompt:p,shared,source})=>{
        const copy=source!=="mine";
        return <View key={p.id} className="gap-2 rounded-2xl border p-3" style={{backgroundColor:partnerColors[p.partner].background,borderColor:partnerColors[p.partner].border}}>
          <Text style={{color:gold}}>{source==="built-in"?"Built-in":"By "+(source==="mine"?authors.mine:authors.partner)+(shared?" · Shared":" · Private")}</Text>
          <Text style={{color:partnerColors[p.partner].accent}}>{partnerLabels[p.partner]} · {durationLabel(p.seconds)} · {p.category}</Text>
          <Text>{p.text}</Text>
          <Row>
            <Chip label={favouriteSet.has(p.id)?"♥ Favourite":"♡ Favourite"} active={favouriteSet.has(p.id)} disabled={(!loaded&&!offlineLibrary)||!rid||!uid||busy} onPress={()=>void toggleFavourite(p.id)}/>
            <Chip label="Import to timeline" disabled={!capacity} onPress={()=>{add(p);if(libraryOnly)setShowLibrary(false);setLibraryOnly(false);setNotice("Prompt added to your timeline.");}}/>
            <Chip label={bulkSet.has(p.id)?"Selected":"Select"} active={bulkSet.has(p.id)} onPress={()=>setBulk(old=>old.includes(p.id)?old.filter(id=>id!==p.id):old.length<100?[...old,p.id]:old)}/>
            <Chip label={copy?"Customize a copy":"Edit saved prompt"} disabled={!!draft||busy} onPress={()=>{setNotice("");setDraft({...p,id:copy?randomUUID():p.id});}}/>
          </Row>
        </View>;
      })}
      {visible.length>limit&&<Action secondary label={"Show more ("+(visible.length-limit)+")"} onPress={()=>setLimit(v=>v+12)}/>}
      <Hint>Imports are editable copies. To remove a shared item, open your original in Rituals & Protocol.</Hint>
    </>;
  return <Card><View className="gap-4 rounded-3xl p-4" style={{backgroundColor:"#170d14"}}>
    <Text className="text-h3" style={{color:gold}}>{libraryOnly?"Live Play Prompts":"Custom Guided Play"}</Text>
    {!active&&<Action secondary label="Back" onPress={close}/>}
    {!active&&phase==="setup"&&<View className="gap-2 rounded-xl border p-3" style={{borderColor:"#654054"}}>
      <Text style={{color:gold}}>Encrypted offline copy</Text>
      <Row><Chip label="Save on device" disabled={!loaded||!rid||!uid||vaultBusy||busy||refreshingLibrary} onPress={()=>void offlineAction("save")}/><Chip label="Restore copy" disabled={!rid||!uid||vaultBusy||busy||refreshingLibrary} onPress={()=>void offlineAction("load")}/><Chip label="Clear offline copy" disabled={!rid||!uid||vaultBusy} onPress={()=>void offlineAction("erase")}/></Row>
      <Hint>Native devices only. An encrypted snapshot of private prompts, private templates, favourites and the editor draft. Shared library items require a connection. No recordings, active timers or readiness are stored. Library edits require connection.</Hint>
      {!!vaultNotice&&<Text style={{color:"#d4b8ff"}}>{vaultNotice}</Text>}
    </View>}
    {phase==="setup"&&<>
      {libraryOnly&&<Row>
        <Chip label="Build a template" onPress={()=>{setLibraryOnly(false);setShowLibrary(false);setShowSequences(false);}}/>
        <Chip label="Session templates" active={showSequences} onPress={()=>setShowSequences(v=>!v)}/>
      </Row>}
      {sharedError&&<Action secondary label="Shared library unavailable. Retry" onPress={()=>void refreshShared()}/>}
      {fetchingShared&&<Hint>Loading shared library…</Hint>}
      {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:gold}}>{notice}</Text>}
      {libraryOnly&&showSequences&&<GuidedTemplates shared={sharedTemplates} personal={sequences} onImport={importTemplate}/>}
    </>}
    {error?<Text accessibilityRole="alert" style={{color:"#f2a9ce"}}>{error}</Text>:null}
    {music&&<LocalMusic key={String(music.uri)} uri={music.uri} playing={phase==="active"||preview} volume={duckMusic&&speaking?Math.round(volume*.25):volume}/>}
    {active&&current&&!!current.countdownBeep&&<CountdownBeeps remaining={remaining} window={current.countdownBeep} active={phase==="active"} version={clipVersion} volume={beepVolume}/>}
    {selectedClip&&<NarrationPlayer key={String(clipId)+":"+clipVersion+":"+selectedClip.uri} uri={selectedClip.uri} playing={phase==="active"||!!previewClip} volume={voiceVolume} onSpeaking={setSpeaking} onError={setError}/>} 
    {!libraryOnly&&phase==="setup"&&<>
      <Text style={{color:gold}}>{steps.length} prompts · {durationLabel(total)}</Text>
      {restored&&<Hint>Your editor draft was restored from this app session. Playback and readiness are never restored automatically.</Hint>}
      <Hint>Drafts stay in memory while you navigate. They are cleared on account or relationship changes and app restart. Audio attachments are not restored.</Hint>
      <Action secondary label="Start a new blank timeline" onPress={clearDraft}/>
      <Row><Chip label="Session templates" active={showSequences} onPress={()=>setShowSequences(v=>!v)}/><Chip label="Random session" onPress={randomSequence}/><Chip label="Shuffle timeline" onPress={()=>{setSteps(old=>shuffled(old));resetReady();}}/><Chip label="Transition vibration" active={vibrate} onPress={()=>{setVibrate(v=>!v);resetReady();}}/><Chip label="Confirm each transition" active={confirmEach} onPress={()=>{setConfirmEach(v=>!v);resetReady();}}/></Row>
      {showSequences&&<GuidedTemplates shared={sharedTemplates} personal={sequences} onImport={importTemplate}/>}
      <Row><Text>Repeat timeline</Text>{[2,3,4].map(n=><Chip key={n} label={n+"×"} active={repeatCount===n} onPress={()=>setRepeatCount(n)}/>)}<Chip label="Apply" disabled={!steps.length||steps.length*repeatCount>100||!steps.every(validPrompt)} onPress={()=>{setSteps(old=>[...old,...Array.from({length:repeatCount-1},()=>old.map(p=>({...p,id:randomUUID()}))).flat()]);resetReady();}}/></Row>
      <Row><Text>Adjust all durations</Text>{[50,75,100,125,150,200].map(n=><Chip key={n} label={n+"%"} active={timelineScale===n} onPress={()=>setTimelineScale(n)}/>)}<Chip label="Apply duration change" disabled={timelineScale===100||!steps.length} onPress={()=>{setSteps(old=>scaleTimeline(old,timelineScale/100));setTimelineScale(100);resetReady();}}/></Row>
      {removed&&<Action secondary label="Undo last removed prompt" disabled={steps.length>=100} onPress={undoRemove}/>}
      <TextInput accessibilityLabel="Template name" value={sequenceName} onChangeText={setSequenceName} placeholder="Name this template" placeholderTextColor="#b894a5" maxLength={60} style={inputStyle}/>
      <Hint>Share up to {sharedStepLimit} prompts with your partner, including text, order, timing and assignments. Personal voices and audio stay private. Private templates hold up to 100 prompts.</Hint>
      <Action label={"Share template as "+authors.mine} disabled={!rid||!uid||busy||!sequenceName.trim()||!steps.length||steps.length>sharedStepLimit||!steps.every(validPrompt)} onPress={()=>void share({id:randomUUID(),name:sequenceName.trim(),steps})}/>
      <Action secondary label="Save private template" disabled={!loaded||!rid||!uid||busy||!sequenceName.trim()||!steps.length||!steps.every(validPrompt)} onPress={()=>void saveSequence()}/>
      <Row><Chip label="Together" active={!solo} onPress={()=>{setSolo(false);resetReady();}}/><Chip label="Solo" active={solo} onPress={()=>{setSolo(true);resetReady();}}/></Row>
      {steps.map((p,i)=><View key={p.id} className="gap-2"><Row><Text style={{color:gold}}>PROMPT {i+1}</Text><Chip label={expanded===p.id||steps.length===1?"Editing":"Edit"} active={expanded===p.id||steps.length===1} onPress={()=>setExpanded(v=>v===p.id?null:p.id)}/><Chip label="↑" disabled={i===0} onPress={()=>{setSteps(old=>movePrompt(old,i,-1));resetReady();}}/><Chip label="↓" disabled={i===steps.length-1} onPress={()=>{setSteps(old=>movePrompt(old,i,1));resetReady();}}/><Chip label="Duplicate" disabled={steps.length>=100} onPress={()=>add(p)}/><Chip label="Remove" onPress={()=>removeStep(p,i)}/></Row>{expanded===p.id||steps.length===1?<><PromptEditor prompt={p} voices={voices} onChange={v=>change(p.id,v)}/>
      <Row><Chip label="Attach narration recording" disabled={!!generating||pickingNarration} onPress={()=>void pickNarration(p.id)}/>{clips[p.id]&&<><Chip label={previewClip===p.id?"Stop voice preview":"Preview voice recording"} active={previewClip===p.id} onPress={()=>{setPreviewClip(v=>v===p.id?null:p.id);setClipVersion(v=>v+1);}}/><Chip label="Detach recording" onPress={()=>{setPreviewClip(null);setClips(old=>{const next={...old};delete next[p.id];return next;});resetReady();}}/></>}</Row>
      {clips[p.id]&&<Hint>{clips[p.id].name} · this session only; not uploaded or saved to the library.</Hint>}
      {Platform.OS!=="web"&&voices.some(v=>v.voiceId===p.narrator)&&<View className="gap-2"><Chip label={generating===p.id?"Preparing voice…":"Prepare saved voice recording"} disabled={!!generating||pickingNarration||p.text.trim().length<10||!validPrompt(p)} onPress={()=>setGenerateConfirm(narrationConsent(p))}/>{matchesConsent(p,generateConfirm)&&<><Hint>This sends this prompt’s text to the configured voice provider and may use credits. Audio is downloaded to this device’s temporary app cache for this session. It is not automatically shared or stored in your prompt library. Export only if you intend to share the recording outside the app.</Hint><Action label="Generate this recording" disabled={!!generating||pickingNarration} onPress={()=>void generateNarration(p)}/><Action secondary label="Cancel" onPress={()=>setGenerateConfirm(null)}/></>}{generated[p.id]&&matchesNarration(p,generated[p.id])&&<><Hint>Generated narration ready on this device. Export a copy using the system share sheet only if you choose to; matching files in shared timers sends fingerprints, not audio.</Hint><Row><Chip label="Export recording" disabled={!!generating||pickingNarration} onPress={()=>void exportPrepared(p)}/><Chip label={previewClip===p.id?"Stop generated preview":"Preview generated recording"} onPress={()=>{setPreviewClip(v=>v===p.id?null:p.id);setClipVersion(v=>v+1);}}/><Chip label="Remove generated recording" onPress={()=>{setPreviewClip(null);setGenerated(old=>{const next={...old};delete next[p.id];return next;});resetReady();}}/></Row></>}</View>}<Action secondary label={"Share prompt as "+authors.mine} disabled={!validPrompt(p)||!rid||!uid||busy} onPress={()=>void share(p)}/><Action secondary disabled={!validPrompt(p)||!loaded||!rid||!uid||busy} label="Save private prompt" onPress={()=>void persist(p)}/></>:<View style={{backgroundColor:partnerColors[p.partner].background,borderColor:partnerColors[p.partner].border,borderWidth:1,borderRadius:12,padding:12}}><Text style={{color:partnerColors[p.partner].accent}}>{partnerLabels[p.partner]} · {durationLabel(p.seconds)}</Text><Text>{p.text||"Empty prompt"}</Text></View>}</View>)}
      <Action secondary label="Add custom prompt" disabled={steps.length>=100} onPress={()=>{const p=blank();setSteps(old=>[...old,p]);setExpanded(p.id);resetReady();}}/>
      <Action secondary label={showLibrary?"Hide prompt library":"Import from prompt library"} onPress={()=>setShowLibrary(v=>!v)}/>
      {promptLibrary}
      <Action secondary label={refreshingLibrary?"Refreshing voices…":"Refresh saved voices"} disabled={refreshingLibrary||busy||!uid||!rid} onPress={()=>setLibraryRefresh(v=>v+1)}/>
      <Action secondary label="Open Custom Voice Studio" onPress={()=>{setPreview(false);resetReady();router.push("/voice-labs");}}/>
      <Text style={{color:gold}}>Session narrator preference</Text>
      <Row>{[{voiceId:"silent",name:"Silent"},{voiceId:"female",name:"Female"},{voiceId:"male",name:"Male"},...voices].map(v=><Chip key={v.voiceId} label={v.name} active={narratorDefault===v.voiceId} onPress={()=>setNarratorDefault(v.voiceId)}/>)}</Row>
      <Action secondary label="Apply narrator to all prompts" disabled={!steps.length} onPress={()=>{setSteps(old=>old.map(p=>({...p,narrator:narratorDefault})));resetReady();}}/>
      <Hint>This selects narrator preferences. Prepare individual saved-voice recordings explicitly before starting. Female/Male preferences still require a recording; no automatic provider calls.</Hint>
      <DeviceCueSettings voice={deviceCue} onChange={v=>{setDeviceCue(v);resetReady();}} volume={voiceVolume}/>
      <Text style={{color:gold}}>Session performance</Text>
      <Row>{(["Eco","Adaptive","Turbo"] as const).map(mode=><Chip key={mode} label={mode} active={performanceMode===mode} onPress={()=>setPerformanceMode(mode)}/>)}</Row>
      <Hint>Controls countdown refresh frequency. The timer uses the same deadline in every mode.</Hint>
      <Text className="text-h5" style={{color:gold}}>Live Play Audio</Text>
      <Row>{ambientGroups.map(group=><Chip key={group} label={group} active={musicGroup===group} onPress={()=>setMusicGroup(group)}/>)}</Row>
      <Row>{starterMusic.filter(track=>track.name===musicGroup).map(track=><Chip key={track.name} label={track.name} active={music?.uri===track.uri} onPress={()=>{++musicRequest.current;setPreparingMusic(false);setPreview(false);setMusic(track);resetReady();}}/>)}{generatedMusic.filter(track=>track.group===musicGroup).map(track=><Chip key={track.id} label={track.name.split(" · ")[1]} active={music?.name===track.name} onPress={()=>void chooseAmbient(track)}/>)}</Row>
      <Action secondary label="Surprise me with a track" disabled={preparingMusic} onPress={randomAmbient}/>
      {preparingMusic&&<Hint>Preparing original offline audio…</Hint>}
      <Action secondary label="Import music from this device" onPress={()=>void pickMusic()}/>
      {music&&<><Text>{music.name}</Text><Row><Chip label={preview?"Stop preview":"Preview music"} active={preview} onPress={()=>setPreview(v=>!v)}/><Chip label="Remove music" onPress={()=>{setPreview(false);setMusic(null);resetReady();}}/></Row><Row><Chip label="−" disabled={volume===0} onPress={()=>setVolume(v=>Math.max(0,v-10))}/><Text>Music volume {volume}%</Text><Chip label="+" disabled={volume===100} onPress={()=>setVolume(v=>Math.min(100,v+10))}/></Row></>}
      <Hint>50 original ambient loops: five bundled, 45 prepared offline on selection and cached. You can also import music. Prepared private recordings can be exported individually, and are never automatically uploaded.</Hint>
      <Row><Chip label="−" disabled={voiceVolume===0} onPress={()=>setVoiceVolume(v=>Math.max(0,v-10))}/><Text>Narrator volume {voiceVolume}%</Text><Chip label="+" disabled={voiceVolume===100} onPress={()=>setVoiceVolume(v=>Math.min(100,v+10))}/><Chip label="Lower music during voice" active={duckMusic} onPress={()=>setDuckMusic(v=>!v)}/></Row>
      <Row><Chip label="−" disabled={beepVolume===0} onPress={()=>setBeepVolume(v=>Math.max(0,v-10))}/><Text>Countdown beep volume {beepVolume}%</Text><Chip label="+" disabled={beepVolume===100} onPress={()=>setBeepVolume(v=>Math.min(100,v+10))}/></Row>
      <Action secondary label="Open two-phone shared timer" disabled={!rid||!uid||vaultBusy||!!generating||pickingNarration} onPress={()=>{setPreview(false);setPreviewClip(null);resetReady();setSharedOpen(true);}}/>
      <Action secondary label={showReview?"Hide session review":"Review full session"} onPress={()=>setShowReview(v=>!v)}/>
      {showReview&&<View className="gap-2 rounded-xl border p-3" style={{borderColor:"#654054"}}><Text style={{color:gold}}>Session review · {durationLabel(total)}</Text>{steps.map((p,i)=><Text key={p.id}>{i+1}. {partnerLabels[p.partner]} · {durationLabel(p.seconds)} · {p.text||"Empty prompt"}</Text>)}<Hint>All activities are optional. Either participant may pause or end the session.</Hint></View>}
      {readiness}
      <Action label="Begin experience" disabled={!ready||vaultBusy||preparingMusic||!!generating||pickingNarration||!steps.length||!steps.every(validPrompt)} onPress={()=>{setPreview(false);setPreviewClip(null);resetReady();beginStep(0);setPhase("active");}}/>
    </>}
    {libraryOnly&&promptLibrary}
    {active&&current&&<>
      <Text style={{color:gold}}>LIVE PLAY · PROMPT {index+1} OF {steps.length}</Text><Text style={{color:"#d4b8ff"}}>Total remaining · {durationLabel(remaining+futureSeconds)}</Text>
      <View className="items-center justify-center" style={{height:208}}><Svg width={208} height={208} viewBox="0 0 220 220"><Circle cx={110} cy={110} r={94} stroke="#382431" strokeWidth={9} fill="none"/><Circle cx={110} cy={110} r={94} stroke={partnerColors[current.partner].accent} strokeWidth={9} fill="none" strokeDasharray={[590.62*Math.max(0,Math.min(1,remaining/span)),590.62]} strokeLinecap="round" transform="rotate(-90 110 110)"/></Svg><View className="absolute items-center"><Text className="text-h1">{durationLabel(remaining)}</Text><Text style={{color:partnerColors[current.partner].accent}}>{partnerLabels[current.partner].toUpperCase()} PROMPT</Text></View></View>
      <Text className="text-h3" style={{color:"#fff0f3",textAlign:"center"}}>{current.text}</Text>
      {steps[index+1]&&<View className="gap-2 rounded-2xl p-3" style={{backgroundColor:partnerColors[steps[index+1].partner].background}}><Text style={{color:partnerColors[steps[index+1].partner].accent}}>UP NEXT · {partnerLabels[steps[index+1].partner]}</Text><Text>{steps[index+1].text}</Text><Text>{durationLabel(steps[index+1].seconds)}</Text></View>}
      {phase==="active"?<><Row><Chip label="Restart" onPress={()=>beginStep(index)}/><Chip label="Pause" onPress={pause}/><Chip label="Skip" onPress={()=>{if(confirmEach&&index+1<steps.length){deadline.current=0;resetReady();setPhase("between");}else beginStep(index+1);}}/></Row><Row>{[15,30,60].map(n=><Chip key={n} label={"+"+n+" sec"} onPress={()=>extend(n)}/>)}</Row></>:phase==="between"?<><Hint>Step complete. Confirm readiness for the next optional prompt.</Hint>{readiness}<Action label="Continue" disabled={!ready} onPress={()=>{resetReady();beginStep(index+1);setPhase("active");}}/></>:<><Hint>Paused. Confirm readiness before resuming.</Hint>{readiness}<Action label="Resume" disabled={!ready} onPress={()=>{resetReady();deadline.current=Date.now()+paused.current;setPhase("active");}}/></>}
      <Action danger label="STOP SESSION" onPress={()=>{deadline.current=0;setPreview(false);resetReady();setPhase("ended");}}/>
    </>}
    {phase==="ended"&&<><Text className="text-h3">Session complete</Text><Hint>Take a moment to check in together.</Hint><Action label="Back to editor" onPress={()=>{resetReady();setPhase("setup");}}/></>}
  </View></Card>;
}
