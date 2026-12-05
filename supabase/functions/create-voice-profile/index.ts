import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("BM_ALLOWED_ORIGINS")?.split(",")[0]?.trim() ?? "null",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const elevenKey = Deno.env.get("ELEVENLABS_API_KEY");
  if (!url || !anon || !service || !elevenKey)
    return Response.json({ error: "Voice setup is not configured on the server yet." }, { status: 503, headers: cors });

  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Sign in required." }, { status: 401, headers: cors });

  const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const admin = createClient(url, service);
  const { data: userData, error: userError } = await caller.auth.getUser(token);
  const user = userData.user;
  if (userError || !user) return Response.json({ error: "Session expired. Sign in again." }, { status: 401, headers: cors });

  const body = await req.json().catch(() => ({}));
  const samplePath = typeof body.samplePath === "string" ? body.samplePath : "";
  const ownerConsent = body.ownerConsent === true;
  const relationshipId = typeof body.relationshipId === "string" ? body.relationshipId : "";
  if (!ownerConsent) return Response.json({ error: "The voice owner must explicitly approve cloning." }, { status: 403, headers: cors });
  if (!relationshipId || !samplePath.startsWith(`${relationshipId}/${user.id}/`) || samplePath.includes(".."))
    return Response.json({ error: "The sample must belong to the signed-in voice owner." }, { status: 403, headers: cors });

  const { data: membership, error: memberError } = await admin.from("bm_members")
    .select("relationship_id,role").eq("relationship_id", relationshipId).eq("user_id", user.id).maybeSingle();
  const { data: relationship } = await admin.from("bm_relationships").select("closed_at").eq("id", relationshipId).maybeSingle();
  if (memberError || !membership || relationship?.closed_at)
    return Response.json({ error: "An active partner connection is required." }, { status: 403, headers: cors });

  const { data: sample, error: sampleError } = await admin.storage.from("bm-voice-samples").download(samplePath);
  if (sampleError || !sample) return Response.json({ error: "The private voice sample could not be read." }, { status: 404, headers: cors });

  const form = new FormData();
  form.append("name", `Brazen private voice ${user.id.slice(0, 8)}`);
  form.append("description", "Voice owner-approved private partner greeting voice.");
  form.append("files", sample, "voice-sample");
  const clone = await fetch("https://api.elevenlabs.io/v1/voices/add", {
    method: "POST",
    headers: { "xi-api-key": elevenKey },
    body: form,
  });
  const result = await clone.json().catch(() => ({}));
  if (!clone.ok || typeof result.voice_id !== "string")
    return Response.json({ error: typeof result.detail === "string" ? result.detail : "The voice provider could not create this profile." }, { status: clone.status || 502, headers: cors });

  const { data: existing } = await admin.from("bm_couple_preferences")
    .select("settings").eq("relationship_id", relationshipId).eq("user_id", user.id).maybeSingle();
  const current = existing?.settings && typeof existing.settings === "object" ? existing.settings : {};
  const next = {
    ...current,
    voiceProfileId: result.voice_id,
    voiceProfileOwnerId: user.id,
    voiceProfileApproved: result.requires_verification !== true,
    voiceProfileRequiresVerification: result.requires_verification === true,
    voiceProfileApprovedAt: result.requires_verification === true ? null : new Date().toISOString(),
  };
  const { error: saveError } = await admin.from("bm_couple_preferences").upsert({
    relationship_id: relationshipId, user_id: user.id, settings: next, updated_at: new Date().toISOString(),
  }, { onConflict: "relationship_id,user_id" });
  if (saveError) return Response.json({ error: "Voice was created but its profile could not be saved. Contact support before retrying." }, { status: 500, headers: cors });

  return Response.json({
    voiceProfileCreated: true,
    requiresVerification: result.requires_verification === true,
    message: result.requires_verification === true ? "Voice created and awaiting provider verification." : "Your approved voice profile is ready.",
  }, { headers: cors });
});
