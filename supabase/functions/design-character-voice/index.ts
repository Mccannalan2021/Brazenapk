import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS", "Vary":"Origin" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({error:"Method not allowed"},{status:405,headers:cors});
  const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), key=Deno.env.get("ELEVENLABS_API_KEY");
  if(!url||!anon||!service||!key) return Response.json({error:"Voice Labs is not configured on the server."},{status:503,headers:cors});
  const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
  if(!token) return Response.json({error:"Sign in required."},{status:401,headers:cors});
  const caller=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}}});
  const admin=createClient(url,service);
  const {data:userData,error:userError}=await caller.auth.getUser(token), user=userData.user;
  if(userError||!user) return Response.json({error:"Session expired."},{status:401,headers:cors});
  const body=await req.json().catch(()=>({}));
  const rid=typeof body.relationshipId==="string"?body.relationshipId:"";
  const voiceDescription=typeof body.voiceDescription==="string"?body.voiceDescription.trim():"";
  const previewText=typeof body.previewText==="string"?body.previewText.trim():"";
  const language=typeof body.language==="string"?body.language.trim().toLowerCase():"";
  if(!rid||voiceDescription.length<20||voiceDescription.length>1000||previewText.length<100||previewText.length>1000||! /^[a-z]{2,3}(-[A-Z]{2})?$/.test(language))
    return Response.json({error:"Provide a relationship, a 20–1,000 character voice description, a 100–1,000 character preview line and a valid language code."},{status:400,headers:cors});
  const {data:member}=await admin.from("bm_members").select("user_id").eq("relationship_id",rid).eq("user_id",user.id).maybeSingle();
  const {data:relationship}=await admin.from("bm_relationships").select("closed_at").eq("id",rid).maybeSingle();
  if(!member||relationship?.closed_at) return Response.json({error:"An active relationship is required."},{status:403,headers:cors});
  const response=await fetch("https://api.elevenlabs.io/v1/text-to-voice/design",{
    method:"POST",headers:{"xi-api-key":key,"Content-Type":"application/json"},
    body:JSON.stringify({voice_description:voiceDescription,preview_text:previewText,model_id:"eleven_ttv_v3"}),
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) return Response.json({error:result?.detail?.message??result?.detail??"ElevenLabs could not design these voices."},{status:response.status,headers:cors});
  const candidates=Array.isArray(result.previews)
    ? result.previews.filter((p:any)=>typeof p.generated_voice_id==="string"&&typeof p.audio_base_64==="string")
    : [];
  if(!candidates.length) return Response.json({error:"No playable voice previews were returned."},{status:502,headers:cors});

  // Keep only the latest preview set for this account. Preview audio is private and short-lived.
  const folder=`${rid}/${user.id}`;
  const {data:oldFiles}=await admin.storage.from("bm-voice-greetings").list(folder,{limit:1000});
  const stale=oldFiles?.filter((file)=>file.name.startsWith("design-preview-"))??[];
  if(stale.length) await admin.storage.from("bm-voice-greetings").remove(stale.map((file)=>`${folder}/${file.name}`));

  const previews=[];
  for(const candidate of candidates.slice(0,3)){
    const bytes=Uint8Array.from(atob(candidate.audio_base_64),character=>character.charCodeAt(0));
    const path=`${folder}/design-preview-${crypto.randomUUID()}.mp3`;
    const {error:uploadError}=await admin.storage.from("bm-voice-greetings").upload(path,bytes,{contentType:"audio/mpeg",upsert:false});
    if(uploadError) return Response.json({error:"Voice preview audio could not be stored privately."},{status:500,headers:cors});
    const {data:signed,error:signedError}=await admin.storage.from("bm-voice-greetings").createSignedUrl(path,300);
    if(signedError||!signed?.signedUrl) return Response.json({error:"Voice preview link could not be created."},{status:500,headers:cors});
    previews.push({generated_voice_id:candidate.generated_voice_id,preview_url:signed.signedUrl,media_type:"audio/mpeg"});
  }
  const {data:existingPreferences,error:preferencesError}=await admin.from("bm_couple_preferences")
    .select("settings").eq("relationship_id",rid).eq("user_id",user.id).maybeSingle();
  if(preferencesError) return Response.json({error:"Private Voice Labs settings could not be saved."},{status:500,headers:cors});
  const currentSettings=existingPreferences?.settings&&typeof existingPreferences.settings==="object"?existingPreferences.settings:{};
  const pendingPreviews=previews.map((preview:any)=>({
    generatedVoiceId:preview.generated_voice_id,
    description:voiceDescription,
    language,
    expiresAt:new Date(Date.now()+10*60*1000).toISOString(),
  }));
  const {error:pendingError}=await admin.from("bm_couple_preferences").upsert({
    relationship_id:rid,user_id:user.id,
    settings:{...currentSettings,voiceLabPendingPreviews:pendingPreviews},
    updated_at:new Date().toISOString(),
  },{onConflict:"relationship_id,user_id"});
  if(pendingError) return Response.json({error:"Voice previews were created but could not be linked to your private library."},{status:500,headers:cors});
  return Response.json({previews},{headers:cors});
});