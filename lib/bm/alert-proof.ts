import { Platform } from "react-native";
import { supabase } from "./client";

export const ALERT_PROOF_BUCKET = "bm-alert-proof";
export const ALERT_PROOF_MAX_BYTES = 10 * 1024 * 1024;
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};
export type AlertPhoto = { uri: string; mime: string; size?: number; file?: File };
export function alertPhotoPath(rid: string, author: string, id: string, mime: string) {
  if (!EXT[mime]) throw new Error("This photo format isn’t supported.");
  return rid + "/" + author + "/" + id + "/photo." + EXT[mime];
}
export function validAlertPhotoPath(path: string, rid: string, author: string, id: string) {
  return Object.values(EXT).some((ext) => path === rid + "/" + author + "/" + id + "/photo." + ext);
}
export type PhotoUploadStage = "preparing" | "uploading";
export async function uploadAlertPhoto(
  path: string,
  asset: AlertPhoto,
  bucket: string = ALERT_PROOF_BUCKET,
  maxBytes: number = ALERT_PROOF_MAX_BYTES,
  onStage?: (stage: PhotoUploadStage) => void,
) {
  onStage?.("preparing");
  // Reject known oversized files before allocating their full native buffer.
  const knownSize = asset.file?.size ?? asset.size;
  if (knownSize !== undefined && (!Number.isFinite(knownSize) || knownSize <= 0 || knownSize > maxBytes))
    throw new Error("Choose a valid file smaller than " + Math.round(maxBytes / 1048576) + " MB.");
  // Keep the post-read size check for missing or inaccurate picker metadata.
  // fetch reads the selected local asset, not an external API.
  const body =
    Platform.OS === "web" && asset.file ? asset.file : await (await fetch(asset.uri)).arrayBuffer();
  const size = body instanceof ArrayBuffer ? body.byteLength : body.size;
  if (!size || size > maxBytes)
    throw new Error("Choose a file smaller than " + Math.round(maxBytes / 1048576) + " MB.");
  onStage?.("uploading");
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, body, { contentType: asset.mime, upsert: false });
  // Retry may find the same immutable upload after an interrupted response.
  if (
    error &&
    error.message !== "The resource already exists" &&
    String(error.statusCode) !== "409"
  )
    throw new Error(
      "Your photo upload wasn’t confirmed. Retry this update; it won’t create a second alert.",
    );
}
export async function alertPhotoUrl(path: string, bucket: string = ALERT_PROOF_BUCKET) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("Couldn’t load the private photo. Try again.");
  return data.signedUrl;
}
