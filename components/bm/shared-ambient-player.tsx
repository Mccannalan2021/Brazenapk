import React,{useEffect} from "react";
import {VideoView,useVideoPlayer} from "expo-video";
import {prepareAmbient} from "~/lib/bm/live-play-music-cache";
import {generatedMusic} from "~/lib/bm/live-play-music";
export const sharedStarters=[
 {name:"Midnight",uri:require("../../assets/live-play/midnight.wav")},
 {name:"Dark Romance",uri:require("../../assets/live-play/dark-romance.wav")},
 {name:"Slow Connection",uri:require("../../assets/live-play/slow-connection.wav")},
 {name:"Energy",uri:require("../../assets/live-play/energy.wav")},
 {name:"Relaxation",uri:require("../../assets/live-play/relaxation.wav")},
] as const;
export function trackIdForName(name:string){const starter=sharedStarters.findIndex(t=>t.name===name);if(starter>=0)return starter;const g=generatedMusic.find(t=>t.name===name);return g?g.id+5:null;}
export async function prepareSharedTrack(id:number):Promise<string|number>{if(!Number.isInteger(id)||id<0||id>49)throw Error("Unknown track");return id<5?sharedStarters[id].uri:prepareAmbient(id-5);}
export function SharedAmbientPlayer({source,playing,elapsed,volume,loop=true}:{source:string|number;playing:boolean;elapsed:number;volume:number;loop?:boolean}){
 const player=useVideoPlayer(source,p=>{p.loop=loop;p.audioMixingMode="mixWithOthers";});
 useEffect(()=>{player.volume=volume/100;},[player,volume]);
 useEffect(()=>{if(playing)player.play();else player.pause();},[player,playing]);
 useEffect(()=>{if(!playing)return;const duration=player.duration;if(duration<=0)return;if(!loop&&elapsed>=duration){player.pause();return;}const target=loop?elapsed%duration:elapsed;const delta=Math.abs(player.currentTime-target);const drift=loop?Math.min(delta,Math.abs(duration-delta)):delta;if(drift>1.2)player.currentTime=target;},[player,playing,elapsed,loop]);
 useEffect(()=>()=>{player.pause();},[player]);
 return <VideoView player={player} nativeControls={false} style={{width:1,height:1,opacity:0}}/>;
}
