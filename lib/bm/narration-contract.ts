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
