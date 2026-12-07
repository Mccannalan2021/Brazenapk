/** The AI host's name, used everywhere in the UI (its own module so lib/bm/powers.ts can share it). */
export const HOST_NAME = "Scott";

/** Temporary operator pause. Match only the development backend; production is unaffected. */
export const HOST_PAUSED_IN_DEVELOPMENT =
  process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") === "https://ponctxvihhgtkxeyczcu.supabase.co";
