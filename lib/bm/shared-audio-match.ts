import {File} from "expo-file-system";
import {digest,CryptoDigestAlgorithm} from "expo-crypto";
import {Platform} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import type {AudioFingerprints} from "./live-play-sync";
const LIMIT=12*1024*1024;
export async function audioFingerprint(uri:string):Promise<string>{
 if(Platform.OS==="web")throw Error("Matching private recordings requires the native app.");
 const file=new File(uri);
 if(!file.exists||file.size<1||file.size>LIMIT)throw Error("Choose a readable audio file under 12 MB.");
 const bytes=await file.bytes();if(bytes.length>LIMIT)throw Error("Audio file is too large.");
 const hash=await digest(CryptoDigestAlgorithm.SHA256,bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function prepareMatchingAudio(music:string|null,narration:Array<string|null>){
 const audio:AudioFingerprints={},files:Record<string,string>={};
 if(narration.filter(Boolean).length>20)throw Error("Share at most 20 matching narration recordings per session.");
 async function add(uri:string){const hash=await audioFingerprint(uri);files[hash]=uri;return hash;}
 if(music)audio.music=await add(music);
 if(narration.some(Boolean)){const result:Array<string|null>=[];for(const uri of narration)result.push(uri?await add(uri):null);audio.narration=result;}
 return {audio,files};
}
export async function pickMatchingAudio(expected:string):Promise<string|null>{
 const pick=await DocumentPicker.getDocumentAsync({type:"audio/*",copyToCacheDirectory:true});
 if(pick.canceled||!pick.assets[0])return null;
 const uri=pick.assets[0].uri;
 if(await audioFingerprint(uri)!==expected)throw Error("This recording differs from the shared file. Choose the identical recording.");
 return uri;
}
