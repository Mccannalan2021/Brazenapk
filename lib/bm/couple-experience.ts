import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { assertResult, supabase } from "./client";

type FeatureDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      bm_couple_preferences: {
        Row: { relationship_id: string; user_id: string; settings: Json; updated_at: string };
        Insert: { relationship_id: string; user_id: string; settings?: Json; updated_at?: string };
        Update: { relationship_id?: string; user_id?: string; settings?: Json; updated_at?: string };
        Relationships: [];
      };
    };
    Functions: Database["public"]["Functions"] & {
      bm_position_proposal_create: { Args: { p_position_id: string; p_position_name: string; p_category: string }; Returns: Json };
      bm_position_proposal_current: { Args: Record<string, never>; Returns: Json };
      bm_position_proposal_respond: { Args: { p_proposal_id: string; p_decision: string }; Returns: Json };
      bm_deadline_code_generate: { Args: Record<string, never>; Returns: string };
      bm_deadline_code_verify: { Args: { p_code: string }; Returns: boolean };
      bm_deadline_lock_sync: { Args: Record<string, never>; Returns: Json };
      bm_deadline_lock_manual: { Args: Record<string, never>; Returns: Json };
      bm_deadline_lock_emergency_exit: { Args: Record<string, never>; Returns: boolean };
      bm_live_play_create_shared_v2: {Args:{p_relationship_id:string;p_steps:Json;p_audio:Json;p_ambient_track?:number};Returns:Json};
      bm_live_play_favourite_set: {Args:{p_relationship_id:string;p_prompt_id:string;p_value:boolean};Returns:Json};
      bm_live_play_create_shared: {Args:{p_relationship_id:string;p_steps:Json;p_ambient_track?:number};Returns:Json};
      bm_live_play_sync_command: { Args: { p_relationship_id:string; p_action:string; p_session_id?:string; p_durations?:number[] }; Returns: Json };
      bm_couple_preferences_merge: { Args: { p_relationship_id: string; p_user_id: string; p_settings: Json }; Returns: Json };
    };
  };
};
export const experienceClient = supabase as unknown as SupabaseClient<FeatureDatabase>;

export async function loadCoupleSettings(relationshipId: string, userId: string) {
  const row = assertResult(await experienceClient.from("bm_couple_preferences")
    .select("settings").eq("relationship_id", relationshipId).eq("user_id", userId).maybeSingle());
  return row?.settings ?? null;
}
export async function saveCoupleSettings(relationshipId: string, userId: string, settings: Json) {
  assertResult(await experienceClient.rpc("bm_couple_preferences_merge", {
    p_relationship_id: relationshipId,
    p_user_id: userId,
    p_settings: settings,
  }));
}
export async function uploadVoiceSample(relationshipId: string, userId: string, path: string, bytes: ArrayBuffer, mimeType: string) {
  const { error } = await experienceClient.storage.from("bm-voice-samples").upload(path, bytes, {
    contentType: mimeType, upsert: false,
  });
  if (error) throw error;
}
export async function generateDeadlineCode() {
  return assertResult(await experienceClient.rpc("bm_deadline_code_generate"));
}
export async function verifyDeadlineCode(code: string) {
  return assertResult(await experienceClient.rpc("bm_deadline_code_verify", { p_code: code }));
}

export type DeadlineLock = { id: string; task_title: string; deadline_at: string; locked_at: string };
export async function manuallyLockPartnerApp(): Promise<DeadlineLock | null> {
  return (assertResult(await experienceClient.rpc("bm_deadline_lock_manual")) ?? null) as DeadlineLock | null;
}

export async function syncDeadlineLock(): Promise<DeadlineLock | null> {
  return (assertResult(await experienceClient.rpc("bm_deadline_lock_sync")) ?? null) as DeadlineLock | null;
}
export async function emergencyDeadlineExit() {
  return assertResult(await experienceClient.rpc("bm_deadline_lock_emergency_exit"));
}

export async function createVoiceProfile(relationshipId: string, samplePath: string) {
  const { data, error } = await experienceClient.functions.invoke("create-voice-profile", {
    body: { relationshipId, samplePath, ownerConsent: true },
  });
  if (error) throw error;
  return data as { voiceProfileCreated: boolean; requiresVerification: boolean; message: string };
}

export async function deleteOwnVoiceProfile(relationshipId: string) {
  const { data, error } = await experienceClient.functions.invoke("delete-voice-profile", {
    body: { relationshipId },
  });
  if (error) throw error;
  return data as { deleted: boolean };
}

export async function requestPartnerGreeting() {
  const { data, error } = await experienceClient.functions.invoke("partner-greeting", { body: {} });
  if (error) throw error;
  return data as { url: string; greeting: string };
}

export async function setPrivateFavourite(rid:string,id:string,value:boolean):Promise<string[]>{const result=assertResult(await experienceClient.rpc("bm_live_play_favourite_set",{p_relationship_id:rid,p_prompt_id:id,p_value:value}));if(!Array.isArray(result))throw Error("Invalid favourite response.");return result.filter((v):v is string=>typeof v==="string");}
