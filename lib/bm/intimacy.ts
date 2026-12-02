import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import { supabase } from "./client";
import { useBM } from "./provider";
import { cleanText } from "./text";
import type { Tables } from "../bm-database";

export type IntimacyProfile = Tables<"bm_intimacy_profiles">;
export type ListKey = "hard_limits" | "soft_limits" | "want_to_try" | "favorites";
export const LIST_MAX = 50;
export const ITEM_MAX = 80;
const AVATAR_BUCKET = "bm-avatars";
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function blankProfile(userId: string): IntimacyProfile {
  return {
    user_id: userId,
    pronouns: "",
    role_title: "Wife",
    husband_title: "Husband",
    pet_name: "",
    bio: "",
    body_map: {},
    desire_map: {},
    avatar_path: null,
    safeword_stop: "",
    safeword_slow: "",
    nonverbal_signal: "",
    hard_limits: [],
    soft_limits: [],
    want_to_try: [],
    favorites: [],
    aftercare: "",
    updated_at: "",
  };
}

/** Missing table/columns means this environment hasn't been published with the intimacy-profile migrations. */
export function isNotSetUp(message: string) {
  return /could not find the table|PGRST205|PGRST204|schema cache|does not exist/i.test(message);
}

/** Loads my profile and my partner's (partner read is enforced by RLS). */
export function useIntimacy() {
  const bm = useBM();
  const me = bm.session?.user.id ?? null;
  const partner =
    bm.relationship?.members.find((m) => m.user_id !== me && m.user_id)?.user_id ?? null;
  const [mine, setMine] = useState<IntimacyProfile | null>(null);
  const [theirs, setTheirs] = useState<IntimacyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  /** True once a load succeeded, so screens never mistake defaults for saved answers. */
  const [ready, setReady] = useState(false);
  const loadedFor = useRef("");
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const mine_ = ++ticket.current;
    if (loadedFor.current && loadedFor.current !== me + "|" + partner) {
      loadedFor.current = "";
      setReady(false);
    }
    if (!me) {
      setMine(null);
      setTheirs(null);
      setLoading(false);
      return;
    }
    setError("");
    const ids = partner ? [me, partner] : [me];
    const { data, error: e } = await withRetry(() =>
      supabase.from("bm_intimacy_profiles").select("*").in("user_id", ids),
    );
    // Ignore responses that finished after a newer load (account switch, partner joined).
    if (mine_ !== ticket.current) return;
    if (e) {
      if (isNotSetUp(e.message)) {
        setUnavailable(true);
        setReady(true);
      } else setError(e.message);
      // Keep what was already on screen; only fall back to a blank profile the first time.
      if (!loadedFor.current) {
        setMine(blankProfile(me));
        setTheirs(null);
      }
    } else {
      setUnavailable(false);
      setMine(data?.find((r) => r.user_id === me) ?? blankProfile(me));
      setTheirs(partner ? (data?.find((r) => r.user_id === partner) ?? null) : null);
      loadedFor.current = me + "|" + partner;
      setReady(true);
    }
    setLoading(false);
  }, [me, partner]);
  useEffect(() => {
    void load();
  }, [load]);
  return { me, partner, mine, theirs, loading, ready, error, unavailable, reload: load };
}

/** Retry a read twice on transient failures (not on a missing table/column). */
export async function withRetry<R extends { error: { message: string } | null }>(
  read: () => PromiseLike<R>,
): Promise<R> {
  let result = await read();
  for (const wait of [700, 2000]) {
    if (!result.error || isNotSetUp(result.error.message)) return result;
    await new Promise((r) => setTimeout(r, wait));
    result = await read();
  }
  return result;
}

/**
 * Saves the profile fields only. body_map is owned by the Body list screen and avatar_path is
 * only sent when a new photo was uploaded, so a stale draft can't overwrite either.
 */
export async function saveIntimacy(profile: IntimacyProfile, newAvatarPath?: string) {
  const fields = {
    user_id: profile.user_id,
    pronouns: profile.pronouns.trim(),
    pet_name: profile.pet_name.trim(),
    bio: profile.bio.trim(),
    // Display-safe safewords (repairs stray "ÿ" artifacts and control characters).
    safeword_stop: cleanText(profile.safeword_stop).slice(0, 40),
    safeword_slow: cleanText(profile.safeword_slow).slice(0, 40),
    nonverbal_signal: profile.nonverbal_signal.trim(),
    aftercare: profile.aftercare.trim(),
    hard_limits: profile.hard_limits,
    soft_limits: profile.soft_limits,
    want_to_try: profile.want_to_try,
    favorites: profile.favorites,
    ...(newAvatarPath ? { avatar_path: newAvatarPath } : {}),
  };
  const { error } = await supabase
    .from("bm_intimacy_profiles")
    .upsert(fields, { onConflict: "user_id" })
    .select()
    .single();
  if (error)
    throw new Error(
      isNotSetUp(error.message)
        ? "Limits and kinks can’t be saved yet — that part of your backend is still being set up. Your name was saved."
        : error.message,
    );
}

export type AvatarPick = { uri: string; mime: string; file?: File };

export async function pickAvatar(): Promise<AvatarPick | null> {
  if (Platform.OS !== "web") {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted)
      throw new Error("Photo access is off. Turn it on in your phone’s settings.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const mime = asset.mimeType || asset.file?.type || "image/jpeg";
  if (!AVATAR_EXT[mime]) throw new Error("Use a JPG, PNG or WebP photo.");
  const size = asset.fileSize ?? asset.file?.size;
  if (size && size > AVATAR_MAX_BYTES)
    throw new Error("That photo is over 2 MB. Try a smaller one.");
  return { uri: asset.uri, mime, file: asset.file };
}

export async function uploadAvatar(userId: string, pick: AvatarPick): Promise<string> {
  const path = userId + "/avatar-" + randomUUID() + "." + AVATAR_EXT[pick.mime];
  const body =
    Platform.OS === "web" && pick.file ? pick.file : await (await fetch(pick.uri)).arrayBuffer();
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, body, { contentType: pick.mime, upsert: false });
  if (error) throw new Error("Your photo didn’t upload: " + error.message);
  return path;
}

export async function removeAvatar(path: string) {
  await supabase.storage.from(AVATAR_BUCKET).remove([path]);
}

export async function avatarUrl(path: string) {
  const { data } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? "";
}

const norm = (s: string) => s.trim().toLowerCase();

/** Things you both want (or already love), minus anything either of you ruled out. */
export function mutualYeses(a: IntimacyProfile, b: IntimacyProfile) {
  const no = new Set([...a.hard_limits, ...b.hard_limits].map(norm));
  const theirs = new Set([...b.want_to_try, ...b.favorites].map(norm));
  return [...a.want_to_try, ...a.favorites].filter(
    (x, i, all) =>
      theirs.has(norm(x)) && !no.has(norm(x)) && all.findIndex((y) => norm(y) === norm(x)) === i,
  );
}

/** Things on my wish list that are a hard no for them. */
export function offTheTable(a: IntimacyProfile, b: IntimacyProfile) {
  const no = new Set(b.hard_limits.map(norm));
  return [...a.want_to_try, ...a.favorites].filter((x) => no.has(norm(x)));
}

export const SUGGESTIONS = [
  "Blindfolds",
  "Restraints",
  "Spanking",
  "Hair pulling",
  "Role play",
  "Dirty talk",
  "Praise",
  "Degradation",
  "Toys",
  "Edging",
  "Orgasm control",
  "Denial",
  "Lingerie",
  "Massage",
  "Wax play",
  "Collars",
  "Pet names",
  "Marks or bruises",
  "Teasing in public",
  "Photos or videos",
  "Outdoors",
  "Overstimulation",
  "Breath play",
  "Humiliation",
  "Tickling",
  "Sensory play",
];
