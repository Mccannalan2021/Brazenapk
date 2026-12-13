import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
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
  const key = Deno.env.get("ELEVENLABS_API_KEY");
  if (!url || !anon || !service || !key)
    return Response.json({ error: "Voice Labs is not configured on the server." }, { status: 503, headers: cors });

  const token = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!token) return Response.json({ error: "Sign in required." }, { status: 401, headers: cors });

  const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const admin = createClient(url, service);
  const { data: userData, error: userError } = await caller.auth.getUser(token);
  const user = userData.user;
  if (userError || !user) return Response.json({ error: "Session expired." }, { status: 401, headers: cors });

  const body = await req.json().catch(() => ({}));
  const rid = typeof body.relationshipId === "string" ? body.relationshipId : "";
  const voiceId = typeof body.voiceId === "string" ? body.voiceId : "";
  const previewText = typeof body.previewText === "string" ? body.previewText.trim() : "Hello. This is a preview of your saved character voice.";
  if (!rid || !voiceId || previewText.length < 10 || previewText.length > 250)
    return Response.json({ error: "Choose a saved voice and provide a short preview line." }, { status: 400, headers: cors });

  const { data: member } = await admin.from("bm_members").select("user_id")
    .eq("relationship_id", rid).eq("user_id", user.id).maybeSingle();
  const { data: relationship } = await admin.from("bm_relationships").select("closed_at").eq("id", rid).maybeSingle();
  if (!member || !relationship || relationship.closed_at !== null)
    return Response.json({ error: "An active partner connection is required." }, { status: 403, headers: cors });

  const { data: preferences, error: preferencesError } = await admin.from("bm_couple_preferences")
    .select("settings").eq("relationship_id", rid).eq("user_id", user.id).maybeSingle();
  if (preferencesError) return Response.json({ error: "Saved voice library could not be loaded." }, { status: 500, headers: cors });
  const settings = preferences?.settings && typeof preferences.settings === "object" ? preferences.settings as Record<string, unknown> : {};
  const voices = Array.isArray(settings.voiceLabCharacters) ? settings.voiceLabCharacters as Record<string, unknown>[] : [];
  const voice = voices.find((item) => item.voiceId === voiceId && item.createdBy === user.id);
  if (!voice) return Response.json({ error: "You can preview only a character voice saved to your own library." }, { status: 403, headers: cors });

  const speech = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg" },
    body: JSON.stringify({ text: previewText, model_id: "eleven_turbo_v2_5", voice_settings: { stability: 0.5, similarity_boost: 0.8 } }),
  });
  if (!speech.ok) return Response.json({ error: "The saved character voice could not be previewed." }, { status: 502, headers: cors });

  const folder = `${rid}/${user.id}`;
  const { data: oldFiles } = await admin.storage.from("bm-voice-greetings").list(folder, { limit: 1000 });
  const stale = oldFiles?.filter((file) => file.name.startsWith("saved-preview-")) ?? [];
  if (stale.length) await admin.storage.from("bm-voice-greetings").remove(stale.map((file) => `${folder}/${file.name}`));

  const path = `${folder}/saved-preview-${crypto.randomUUID()}.mp3`;
  const { error: uploadError } = await admin.storage.from("bm-voice-greetings").upload(path, await speech.arrayBuffer(), {
    contentType: "audio/mpeg",
    upsert: false,
  });
  if (uploadError) return Response.json({ error: "Preview audio could not be stored privately." }, { status: 500, headers: cors });

  const { data: signed, error: signedError } = await admin.storage.from("bm-voice-greetings").createSignedUrl(path, 300);
  if (signedError || !signed?.signedUrl)
    return Response.json({ error: "Preview audio link could not be created." }, { status: 500, headers: cors });

  return Response.json({ url: signed.signedUrl }, { headers: cors });
});
