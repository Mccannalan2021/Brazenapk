import React,{useEffect,useRef} from "react";
import {VideoView,useVideoPlayer} from "expo-video";
export function CountdownBeeps({remaining,window,active,version,volume}:{remaining:number;window:number;active:boolean;version:string|number;volume:number}){
 const player=useVideoPlayer(require("../../assets/live-play/countdown.wav"),p=>{p.loop=false;p.audioMixingMode="mixWithOthers";});
 const last=useRef("");
 useEffect(()=>{player.volume=volume/100;},[player,volume]);
 useEffect(()=>{
   if(!active){player.pause();return;}
   if(remaining<1||remaining>window)return;
   const key=version+":"+remaining;
   if(last.current===key)return;
   last.current=key;player.currentTime=0;player.play();
 },[remaining,window,active,version,player]);
 useEffect(()=>()=>{player.pause();},[player]);
 return <VideoView player={player} nativeControls={false} style={{width:1,height:1,opacity:0}}/>;
}
