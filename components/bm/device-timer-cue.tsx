import React,{useEffect,useRef,useState} from "react";
import {AppState,Platform,View} from "react-native";
import {useNavigation} from "expo-router";
import {requireOptionalNativeModule} from "expo";
import {Action,Choice,Hint,Text} from "./ui";
type Guidance={prepare():Promise<string[]>;speak(voice:string,cue:"step"|"preview",volume:number):Promise<boolean>;stop():Promise<void>};
const guidance=Platform.OS==="android"?requireOptionalNativeModule<Guidance>("BrazenGuidance"):null;
const stop=()=>{void guidance?.stop().catch(()=>undefined);};
export function DeviceCueSettings({voice,onChange,volume}:{voice:string|null;onChange:(v:string|null)=>void;volume:number}){
 const navigation=useNavigation();
 const [voices,setVoices]=useState<string[]>([]);
 const [loading,setLoading]=useState(false);
 const [notice,setNotice]=useState("");
 const alive=useRef(true),busy=useRef(false);
 useEffect(()=>{alive.current=true;const blur=navigation.addListener("blur",stop);const app=AppState.addEventListener("change",state=>{if(state!=="active")stop();});return()=>{alive.current=false;blur();app.remove();stop();};},[navigation]);
 async function load(){
  if(!guidance||busy.current)return;
  busy.current=true;setLoading(true);setNotice("");
  try{const result=await guidance.prepare();if(alive.current){setVoices(result);if(!result.length)setNotice("No installed offline English voice found. Check Android text-to-speech settings.");}}
  catch{if(alive.current)setNotice("Device voices unavailable.");}
  finally{busy.current=false;if(alive.current)setLoading(false);}
 }
 async function preview(){
  if(!guidance||!voice||AppState.currentState!=="active"||!navigation.isFocused())return;
  try{const played=await guidance.speak(voice,"preview",volume/100);if(alive.current&&!played)setNotice("Could not play the selected device voice.");}
  catch{if(alive.current)setNotice("Could not preview the voice.");}
 }
 return <View className="gap-2 rounded-xl border border-border p-3">
  <Text className="text-h6">Spoken timer cues</Text>
  <Hint>Optional on-device English step-start announcements only. No private prompt text or voice credits. Installed voice quality varies. Cue plays only if no narration recording is assigned.</Hint>
  {!guidance?<Hint>Available on Android in a compatible new APK.</Hint>:<>
   <Action secondary label={loading?"Finding installed voices…":"Find offline device voices"} disabled={loading} onPress={()=>void load()}/>
   {!!voices.length&&<Choice label="Local voice" choices={["Off",...voices]} value={voice??"Off"} onChange={v=>{stop();onChange(v==="Off"?null:v);}}/>}
   {!!voice&&<><Action secondary label="Preview local voice" onPress={()=>void preview()}/><Action secondary label="Turn spoken cues off" onPress={()=>{stop();onChange(null);}}/></>}
   {!!notice&&<Hint>{notice}</Hint>}
  </>}
 </View>;
}
/** One cue per step/run, never replay on resume or a late join. */
export function useDeviceTimerCue({voice,stepKey,playing,early,volume}:{voice:string|null;stepKey:string;playing:boolean;early:boolean;volume:number}){
 const navigation=useNavigation();
 const spoken=useRef<string|null>(null);
 const near=useRef(early);near.current=early;
 useEffect(()=>{
  if(!guidance||!voice||!playing||!stepKey)return;
  if(spoken.current===stepKey||!near.current||AppState.currentState!=="active"||!navigation.isFocused())return;
  spoken.current=stepKey;
  void guidance.speak(voice,"step",volume/100).catch(()=>undefined);
  return stop;
 },[voice,stepKey,playing,volume,navigation]);
 useEffect(()=>{const blur=navigation.addListener("blur",stop);const app=AppState.addEventListener("change",state=>{if(state!=="active")stop();});return()=>{blur();app.remove();stop();};},[navigation]);
}
