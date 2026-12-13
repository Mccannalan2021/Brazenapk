import { createClient } from "npm:@supabase/supabase-js@2.117.2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const service = createClient(url, serviceKey, { auth: { persistSession: false } });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const token = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_+/-]{15,150}\]$/;
const secret = /^[A-Za-z0-9_-]{43}$/;
const triggers = new Set(["motion", "wake", "charger", "button", "touch", "test"]);
const operations = new Set(["register", "status", "revoke", "publish", "pull", "ack", "stop"]);

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A push is only a wake-up hint. The receiver obtains the actual incident from the
// authenticated service, so a duplicated or misrouted push cannot start an alarm.
async function wakePhone(target: string) {
  const access = Deno.env.get("EXPO_ACCESS_TOKEN");
  await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(access ? { Authorization: "Bearer " + access } : {}),
    },
    body: JSON.stringify({
      to: target,
      data: { brazen_sentry: "wake" },
      ttl: 35,
      priority: "high",
    }),
    signal: AbortSignal.timeout(2500),
  })
    .then((response) => response.body?.cancel())
    .catch(() => undefined);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "POST required" }, 405);
  // Enforce a byte cap before allocating the full request, including chunked requests.
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 4096))
    return json({ error: "Invalid Sentry request" }, 413);
  let raw: string;
  try {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Invalid Sentry request" }, 400);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    raw = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 4096) {
          void reader.cancel().catch(() => undefined);
          return json({ error: "Invalid Sentry request" }, 413);
        }
        raw += decoder.decode(chunk.value, { stream: true });
      }
      raw += decoder.decode();
    } finally { reader.releaseLock(); }
  } catch {
    return json({ error: "Invalid Sentry request" }, 400);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid Sentry request" }, 400);
  }
  if (
    !body || typeof body !== "object" || Array.isArray(body) ||
    !operations.has(body.action) ||
    typeof body.deviceSecret !== "string" ||
    !secret.test(body.deviceSecret)
  )
    return json({ error: "Invalid Sentry request" }, 400);

  let user: string | null = null;
  let relationship: string | null = null;
  const data: Record<string, unknown> = {};
  if (body.action === "register") {
    const jwt = request.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (
      !jwt ||
      typeof body.relationship !== "string" ||
      !uuid.test(body.relationship) ||
      typeof body.token !== "string" ||
      !token.test(body.token)
    ) {
      return json({ error: "Sentry registration requires an account and a phone token" }, 400);
    }
    const auth = await service.auth.getUser(jwt);
    if (auth.error || !auth.data.user) return json({ error: "Sign in again to pair Sentry" }, 401);
    user = auth.data.user.id;
    relationship = body.relationship;
    data.token = body.token;
    data.stopBoth = body.stopBoth === true;
  }
  if (body.id != null || ["publish", "ack", "stop"].includes(body.action)) {
    if (typeof body.id !== "string" || !uuid.test(body.id))
      return json({ error: "Invalid incident" }, 400);
    data.id = body.id;
  }
  if (body.action === "publish") {
    if (
      !triggers.has(body.trigger) ||
      !Number.isSafeInteger(body.startedAt) ||
      body.startedAt < 0 ||
      body.startedAt > 4_102_444_800_000
    )
      return json({ error: "Invalid alarm" }, 400);
    data.trigger = body.trigger;
    data.startedAt = body.startedAt;
  }
  if (body.action === "ack") data.missed = body.missed === true;

  const result = await service.rpc("bm_sentry_dispatch", {
    p_action: body.action,
    p_secret_hash: await hash(body.deviceSecret),
    p_user: user,
    p_relationship: relationship,
    p_data: data,
  });
  if (result.error) {
    const status = result.error.code === "42501" ? 403 : result.error.code === "P0001" ? 429 : 503;
    return json({ error: "Sentry request could not be completed" }, status);
  }
  if (!result.data || typeof result.data !== "object" || Array.isArray(result.data))
    return json({ error: "Sentry request could not be completed" }, 503);
  const { wakeToken, ...publicData } = result.data;
  if (typeof wakeToken === "string") await wakePhone(wakeToken);
  return json(publicData);
});
