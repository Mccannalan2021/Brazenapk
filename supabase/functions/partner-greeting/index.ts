import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return Response.json({error:"Method not allowed"},{status:405,headers:cors});
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),key=Deno.env.get("ELEVENLABS_API_KEY");
  if(!url||!anon||!service||!key) return Response.json({error:"Voice greetings are not configured."},{status:503,headers:cors});
  const token = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if(!token) return Response.json({error:"Sign in required."},{status:401,headers:cors});
  const caller=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}}}),admin=createClient(url,service);
  const {data,error}=await caller.auth.getUser(token);
  if(error||!data.user) return Response.json({error:"Session expired."},{status:401,headers:cors});
  const {data:member}=await admin.from("bm_members").select("relationship_id,role").eq("user_id",data.user.id).order("joined_at",{ascending:false}).limit(1).maybeSingle();
  if(!member) return Response.json({error:"Active partner connection required."},{status:403,headers:cors});
  const {data:relationship}=await admin.from("bm_relationships").select("closed_at").eq("id",member.relationship_id).maybeSingle();
  if(!relationship||relationship.closed_at!==null) return Response.json({error:"Partner connection is closed."},{status:403,headers:cors});
  const {data:own}=await admin.from("bm_couple_preferences").select("settings").eq("relationship_id",member.relationship_id).eq("user_id",data.user.id).maybeSingle();
  const ownSettings=own?.settings&&typeof own.settings==="object"?own.settings:{};
  if(ownSettings.voiceGreetingEnabled!==true) return Response.json({error:"Partner greetings are switched off on this device."},{status:403,headers:cors});
  const partnerRole=member.role==="wife"?"husband":"wife";
  const {data:partner}=await admin.from("bm_members").select("user_id").eq("relationship_id",member.relationship_id).eq("role",partnerRole).maybeSingle();
  if(!partner) return Response.json({error:"Partner has not joined."},{status:404,headers:cors});
  const {data:partnerPrefs}=await admin.from("bm_couple_preferences").select("settings").eq("relationship_id",member.relationship_id).eq("user_id",partner.user_id).maybeSingle();
  const ps=partnerPrefs?.settings&&typeof partnerPrefs.settings==="object"?partnerPrefs.settings:{};
  if(ps.voiceProfileApproved!==true||ps.voiceProfileOwnerId!==partner.user_id||typeof ps.voiceProfileId!=="string")
    return Response.json({error:"Your partner has not approved a voice profile yet."},{status:409,headers:cors});
  const greeting=member.role==="wife"?"Hello, wife.":"Hello, husband.";
  const speech=await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(ps.voiceProfileId)}`,{
    method:"POST",headers:{"xi-api-key":key,"Content-Type":"application/json","Accept":"audio/mpeg"},
    body:JSON.stringify({text:greeting,model_id:"eleven_turbo_v2_5",voice_settings:{stability:0.5,similarity_boost:0.8}})
  });
  if(!speech.ok) return Response.json({error:"Voice greeting could not be generated."},{status:502,headers:cors});
  const audio=await speech.arrayBuffer();
  const folder=`${member.relationship_id}/${data.user.id}`;
  const {data:oldFiles}=await admin.storage.from("bm-voice-greetings").list(folder,{limit:100});
  const staleGreetings=oldFiles?.filter((f)=>f.name.startsWith("greeting-"))??[];
  if(staleGreetings.length) await admin.storage.from("bm-voice-greetings").remove(staleGreetings.map((f)=>`${folder}/${f.name}`));
  const path=`${folder}/greeting-${crypto.randomUUID()}.mp3`;
  const {error:uploadError}=await admin.storage.from("bm-voice-greetings").upload(path,audio,{contentType:"audio/mpeg",upsert:false});
  if(uploadError) return Response.json({error:"Generated greeting could not be stored."},{status:500,headers:cors});
  const {data:signed,error:signedError}=await admin.storage.from("bm-voice-greetings").createSignedUrl(path,60);
  if(signedError||!signed?.signedUrl) return Response.json({error:"Greeting audio link could not be created."},{status:500,headers:cors});
  return Response.json({url:signed.signedUrl,greeting},{headers:cors});
});
