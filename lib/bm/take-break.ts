import { supabase } from "./client";

/**
 * Take a break (Us → Together): every tap is noted in the Diary as a `take_break` activity event
 * for whoever tapped (backend task: rpc `bm_take_break`, which folds taps within 2 minutes into
 * one). The alert itself is sent from Notify partner as usual. Resolves false while the server
 * doesn't have the RPC yet, so the button still opens the alert.
 */
export async function logBreak(): Promise<boolean> {
  const rpc = supabase.rpc as unknown as (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ error: { code?: string; message: string } | null }>;
  const { error } = await rpc("bm_take_break", {});
  if (!error) return true;
  if (error.code === "PGRST202" || /could not find the function/i.test(error.message)) return false;
  throw new Error(error.message);
}
