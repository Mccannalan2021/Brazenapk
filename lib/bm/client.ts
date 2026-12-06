import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";
import { authStorage } from "./storage";
import type { Database } from "../bm-database";
import { clearFunctionActivity, recordingFetch } from "./diagnostics";
import { noteStatus } from "./poll";
export const configured = Boolean(
  process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);
/** Every answer (or its absence) sets the polling pace (lib/bm/poll.ts). */
const pacedFetch: typeof fetch = async (input, init) => {
  try {
    const response = await recordingFetch(input, init);
    noteStatus(response.status);
    return response;
  } catch (e) {
    if (!(e instanceof Error && e.name === "AbortError")) noteStatus(0);
    throw e;
  }
};
const cache = globalThis as typeof globalThis & {
  bmSupabaseClient?: ReturnType<typeof createClient<Database>>;
};
export const supabase =
  cache.bmSupabaseClient ??
  createClient<Database>(
    process.env.EXPO_PUBLIC_SUPABASE_URL || "https://unconfigured.supabase.co",
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "unconfigured",
    {
      auth: {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      // Same fetch, but failed requests (method, path, status only) are kept for bug reports.
      global: { fetch: pacedFetch },
    },
  );
if (!cache.bmSupabaseClient) {
  let lastUserId: string | undefined;
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id;
    if (userId !== lastUserId || !userId) clearFunctionActivity();
    lastUserId = userId;
  });
}
cache.bmSupabaseClient = supabase;
export function assertResult<R extends { error: { message: string } | null }>(
  result: R,
): R extends { data: infer D } ? D : undefined {
  if (result.error) throw new Error(result.error.message);
  return ("data" in result ? result.data : undefined) as R extends { data: infer D }
    ? D
    : undefined;
}
export function errorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "Something went wrong. Please try again.";
  // Only real transport failures (not server messages that merely quote a title like "Fetch…").
  if (
    /failed to fetch|fetch failed|load failed|network ?request failed|networkerror|network error|network connection/i.test(
      message,
    )
  )
    return "Could not reach your private space. Check your connection and try again.";
  // The database answered with a server page instead of data: it is down or still waking up.
  if (/<!doctype|<html|unexpected token '?<|\b52[0-9]\b|web server is down/i.test(message))
    return SERVER_ASLEEP;
  return message;
}
/** Shown (and retried) while the database is down or waking up from a pause. */
export const SERVER_ASLEEP =
  "Your private space is waking up — this can take a minute. We’ll keep trying.";
type ProfileFields = Omit<
  Database["public"]["Tables"]["bm_profiles"]["Update"],
  "user_id" | "updated_at"
>;
/**
 * bm_profiles only grants UPDATE on its editable columns (not user_id), so a PostgREST
 * upsert is always rejected. Update the existing row, or insert it the first time.
 */
export async function saveOwnProfile(userId: string, fields: ProfileFields) {
  const updated = await supabase.from("bm_profiles").update(fields).eq("user_id", userId).select();
  if (updated.error) throw new Error(updated.error.message);
  if (updated.data?.length) return;
  const inserted = await supabase.from("bm_profiles").insert({ user_id: userId, ...fields });
  if (!inserted.error) return;
  // A second tab may have created it in between; fall back to updating that row.
  if (inserted.error.code === "23505") {
    const retry = await supabase.from("bm_profiles").update(fields).eq("user_id", userId);
    if (!retry.error) return;
    throw new Error(retry.error.message);
  }
  throw new Error(inserted.error.message);
}
