import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });
  const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY");
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), key=Deno.env.get("ELEVENLABS_API_KEY");
  if(!url||!anon||!service||!key) return Response.json({error:"Voice provider is not configured."},{status:503,headers:cors});
  const token=(req.headers.get("Authorization")??"").replace(/^Bearer\s+/i,"");
  if(!token) return Response.json({error:"Sign in required."},{status:401,headers:cors});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}}});
  const admin=createClient(url,service);
  const {data,error}=await userClient.auth.getUser(token);
  if(error||!data.user) return Response.json({error:"Session expired."},{status:401,headers:cors});
  const body=await req.json().catch(()=>({}));
  const rid=typeof body.relationshipId==="string"?body.relationshipId:"";
  const {data:row,error:rowError}=await admin.from("bm_couple_preferences").select("settings")
    .eq("relationship_id",rid).eq("user_id",data.user.id).maybeSingle();
  const settings=row?.settings&&typeof row.settings==="object"?row.settings:{};
  const ownSample=typeof settings.voiceSamplePath==="string"&&settings.voiceSamplePath.startsWith(`${rid}/${data.user.id}/`);
  if(rowError||!rid||(settings.voiceProfileOwnerId!==data.user.id&&!ownSample))
    return Response.json({error:"Only the voice owner can delete this profile."},{status:403,headers:cors});
  const voiceId=typeof settings.voiceProfileId==="string"?settings.voiceProfileId:"";
  if(voiceId){
    const removed=await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`,{method:"DELETE",headers:{"xi-api-key":key}});
    if(!removed.ok&&removed.status!==404) return Response.json({error:"The voice provider could not delete this profile. Try again."},{status:removed.status,headers:cors});
  }
  const folder=`${rid}/${data.user.id}`;
  const {data:files}=await admin.storage.from("bm-voice-samples").list(folder,{limit:1000});
  if(files?.length) await admin.storage.from("bm-voice-samples").remove(files.map((f)=>`${folder}/${f.name}`));
  const next={...settings,voiceProfileId:null,voiceProfileOwnerId:null,voiceProfileApproved:false,
    voiceProfileRequiresVerification:false,voiceProfileApprovedAt:null,voiceSamplePath:"",voiceGreetingEnabled:false};
  const {error:saveError}=await admin.from("bm_couple_preferences").upsert({
    relationship_id:rid,user_id:data.user.id,settings:next,updated_at:new Date().toISOString()
  },{onConflict:"relationship_id,user_id"});
  if(saveError) return Response.json({error:"Provider profile deleted, but local preferences could not be updated."},{status:500,headers:cors});
  return Response.json({deleted:true},{headers:cors});
});
