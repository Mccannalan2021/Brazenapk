import { Platform } from "react-native";
import {File as NativeFile} from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../bm-database";
import { assertResult, supabase } from "./client";
export type BodyMedia = {
  id: string;
  relationship_id: string;
  subject_id: string;
  uploader_id: string;
  body_part: string;
  caption: string;
  storage_path: string;
  media_type: "photo" | "video";
  created_at: string;
};
type MediaDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      bm_body_media: {
        Row: BodyMedia;
        Insert: Omit<BodyMedia, "id" | "created_at">;
        Update: never;
        Relationships: [];
      };
    };
    Functions: Database["public"]["Functions"] & {
      bm_delete_body_media: { Args: { media_id: string }; Returns: undefined };
    };
  };
};
// Intended backend contract tracked in task 7e2a506c27. No schema changes in this app.
const client = supabase as unknown as SupabaseClient<MediaDatabase>;
export const MEDIA_BUCKET = "bm-body-media";
export async function loadMedia(rid: string, subject: string, part: string, offset = 0) {
  return (
    assertResult(
      await client
        .from("bm_body_media")
        .select("*")
        .eq("relationship_id", rid)
        .eq("subject_id", subject)
        .eq("body_part", part)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + 19),
    ) ?? []
  );
}
export type MediaAsset = { uri: string; type: "photo" | "video"; mime: string; file?: File };
export const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
export async function pickBodyMedia(): Promise<MediaAsset | null> {
  if (Platform.OS !== "web") {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted)
      throw new Error("Allow photo library access in your phone’s settings, then try again.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    quality: 0.72,
    allowsMultipleSelection: false,
    videoMaxDuration: 60,
  });
  if (result.canceled || !result.assets?.length) return null;
  const a = result.assets[0],
    type = a.type === "video" ? "video" : "photo";
  const mime = a.mimeType || a.file?.type || (type === "video" ? "video/mp4" : "image/jpeg");
  if (!EXT[mime]) throw new Error("Choose a JPG, PNG, WebP, HEIC photo or MP4, MOV, WebM video.");
  if ((a.fileSize ?? a.file?.size ?? 0) > 50 * 1024 * 1024)
    throw new Error("Choose a file under 50 MB. Short videos work best.");
  return { uri: a.uri, type, mime, file: a.file };
}
export async function uploadBodyMedia(
  rid: string,
  subject: string,
  me: string,
  part: string,
  caption: string,
  asset: MediaAsset,
) {
  if(!EXT[asset.mime])throw Error("Unsupported media type.");
  const local=Platform.OS!=="web"?new NativeFile(asset.uri):null;
  if(local&&local.size>50*1024*1024)throw Error("Choose a file under 50 MB.");
  const body = Platform.OS === "web" && asset.file ? asset.file : local?await local.arrayBuffer():await (await fetch(asset.uri)).arrayBuffer();
  const size = body instanceof ArrayBuffer ? body.byteLength : body.size;
  if (size > 50 * 1024 * 1024) throw new Error("Choose a file under 50 MB.");
  const path = [rid, subject, me, randomUUID() + "." + EXT[asset.mime]].join("/");
  assertResult(
    await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(path, body, { contentType: asset.mime, upsert: false }),
  );
  const result = await client
    .from("bm_body_media")
    .insert({
      relationship_id: rid,
      subject_id: subject,
      uploader_id: me,
      body_part: part,
      caption: caption.trim(),
      storage_path: path,
      media_type: asset.type,
    })
    .select()
    .single();
  if (result.error) {
    const cleanup = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
    throw new Error(
      cleanup.error
        ? "Your media was not added, and temporary upload cleanup failed. Try again later."
        : "Your media wasn’t added. Try again. " + result.error.message,
    );
  }
}
export async function bodyMediaUrl(path: string) {
  const r = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, 300);
  if (r.error || !r.data?.signedUrl)
    throw new Error("Couldn’t open this media. Close it and try again.");
  return r.data.signedUrl;
}
/** Removes the row, then the uploader's now-unreferenced file (best effort; it's unreadable either way). */
export async function deleteBodyMedia(id: string, path?: string) {
  assertResult(await client.rpc("bm_delete_body_media", { media_id: id }));
  if (path)
    await supabase.storage
      .from(MEDIA_BUCKET)
      .remove([path])
      .catch(() => null);
}
