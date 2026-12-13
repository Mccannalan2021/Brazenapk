export function matchesNarration(prompt:{text:string;narrator:string},clip:{text:string;voiceId:string}){
 return prompt.text.trim()===clip.text&&prompt.narrator===clip.voiceId;
}
export function validNarrationUrl(value:string,backend:string,rid:string,uid:string){
 try{
  const uri=new URL(value),origin=new URL(backend);
  const prefix="/storage/v1/object/sign/bm-voice-greetings/"+encodeURIComponent(rid)+"/"+encodeURIComponent(uid)+"/";
  return uri.protocol==="https:"&&uri.origin===origin.origin&&!uri.username&&!uri.password&&!uri.hash&&uri.pathname.startsWith(prefix)&&/^saved-preview-[a-z0-9-]+\.mp3$/i.test(uri.pathname.slice(prefix.length))&&!!uri.searchParams.get("token");
 }catch{return false;}
}

export type NarrationConsent={id:string;text:string;voiceId:string};
export function narrationConsent(p:{id:string;text:string;narrator:string}):NarrationConsent{return {id:p.id,text:p.text.trim(),voiceId:p.narrator};}
export function matchesConsent(p:{id:string;text:string;narrator:string},consent:NarrationConsent|null){
 return !!consent&&p.id===consent.id&&matchesNarration(p,consent);
}
/** Never reuse a consent snapshot for modified text or another voice. */
export function narrationUri(p:{text:string;narrator:string},manual:{uri:string}|undefined,prepared:({uri:string;text:string;voiceId:string})|undefined):string|null{
 return manual?.uri??(prepared&&matchesNarration(p,prepared)?prepared.uri:null);
}
export async function boundedAudio(response:Response,limit:number):Promise<Uint8Array>{
 const declared=response.headers.get("content-length");
 const length=declared===null?null:Number(declared);
 if(length!==null&&(!Number.isSafeInteger(length)||length<1||length>limit))throw Error("Invalid audio length.");
 if(response.body&&typeof response.body.getReader==="function"){
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let total=0;
  try{
   for(;;){const result=await reader.read();if(result.done)break;total+=result.value.byteLength;if(total>limit)throw Error("Audio too large.");chunks.push(result.value);}
   if(!total||(length!==null&&total!==length))throw Error("Invalid audio response.");
   const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
  }catch(e){await reader.cancel().catch(()=>undefined);throw e;}finally{reader.releaseLock();}
 }
 // Non-streaming React Native fetch: only buffer a declared bounded length.
 if(length===null)throw Error("Audio length is unavailable.");
 const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength!==length||bytes.byteLength>limit)throw Error("Invalid audio response.");return bytes;
}
