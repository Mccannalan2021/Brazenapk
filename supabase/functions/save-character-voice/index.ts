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
  const generatedVoiceId=typeof body.generatedVoiceId==="string"?body.generatedVoiceId:"";
  const name=typeof body.name==="string"?body.name.trim().slice(0,80):"";
  const description=typeof body.description==="string"?body.description.trim().slice(0,500):"";
  const language=typeof body.language==="string"?body.language.trim().toLowerCase():"en";
  if(!rid||!generatedVoiceId||!name||!description) return Response.json({error:"Missing voice selection details."},{status:400,headers:cors});
  const {data:member}=await admin.from("bm_members").select("user_id").eq("relationship_id",rid).eq("user_id",user.id).maybeSingle();
  const {data:relationship}=await admin.from("bm_relationships").select("closed_at").eq("id",rid).maybeSingle();
  if(!member||relationship?.closed_at) return Response.json({error:"An active relationship is required."},{status:403,headers:cors});
  const created=await fetch("https://api.elevenlabs.io/v1/text-to-voice/create",{
    method:"POST",headers:{"xi-api-key":key,"Content-Type":"application/json"},
    body:JSON.stringify({voice_name:name,voice_description:description,generated_voice_id:generatedVoiceId,labels:{language,source:"brazen_voice_labs"}}),
  });
  const result=await created.json().catch(()=>({}));
  if(!created.ok||typeof result.voice_id!=="string") return Response.json({error:result?.detail?.message??result?.detail??"ElevenLabs could not save the selected voice."},{status:created.status||502,headers:cors});
  const {data:existing}=await admin.from("bm_couple_preferences").select("settings").eq("relationship_id",rid).eq("user_id",user.id).maybeSingle();
  const current=existing?.settings&&typeof existing.settings==="object"?existing.settings:{};
  const voices=Array.isArray((current as Record<string,unknown>).voiceLabCharacters)?(current as Record<string,unknown>).voiceLabCharacters as unknown[]:[];
  const next={...current,voiceLabCharacters:[...voices,{voiceId:result.voice_id,name,description,language,createdAt:new Date().toISOString(),createdBy:user.id}]};
  const {error}=await admin.from("bm_couple_preferences").upsert({relationship_id:rid,user_id:user.id,settings:next,updated_at:new Date().toISOString()},{onConflict:"relationship_id,user_id"});
  if(error) return Response.json({error:"Voice saved by ElevenLabs but could not be linked to Brazen. Contact support before retrying."},{status:500,headers:cors});
  return Response.json({savedVoiceId:result.voice_id,name},{headers:cors});
});