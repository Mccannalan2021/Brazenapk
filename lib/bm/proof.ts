import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import { supabase } from "./client";

/** Private bucket owned by the Supabase Backend app. Path: {relationship}/{punishment}/{uuid}.{ext} */
export const PROOF_BUCKET = "bm-penance-proof";
export const PROOF_MAX_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 60;

export type ProofType = "photo" | "video";
export type ProofAsset = {
  uri: string;
  type: ProofType;
  mime: string;
  size?: number;
  file?: File;
};

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

/** Opens the camera or library. Returns null if the user backs out. */
export async function pickProof(source: "camera" | "library"): Promise<ProofAsset | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images", "videos"],
    quality: 0.8,
    videoMaxDuration: MAX_VIDEO_SECONDS,
    allowsMultipleSelection: false,
  };
  if (Platform.OS !== "web") {
    const permission =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted)
      throw new Error(
        source === "camera"
          ? "Camera access is off. Turn it on in your phone’s settings to take proof."
          : "Photo access is off. Turn it on in your phone’s settings to choose proof.",
      );
  }
  const result =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const isVideo = asset.type === "video" || asset.mimeType?.startsWith("video/");
  const mime = asset.mimeType || asset.file?.type || (isVideo ? "video/mp4" : "image/jpeg");
  if (!EXT[mime])
    throw new Error("That file type won’t work. Use a JPG, PNG, HEIC photo or an MP4/MOV video.");
  const size = asset.fileSize ?? asset.file?.size;
  if (size && size > PROOF_MAX_BYTES)
    throw new Error("That file is over 50 MB. Keep videos under a minute, or send a photo.");
  return { uri: asset.uri, type: isVideo ? "video" : "photo", mime, size, file: asset.file };
}

function proofSetupError(message: string) {
  return /bucket not found|could not find the function|PGRST202|schema cache/i.test(message)
    ? new Error("Proof uploads aren’t switched on yet. Hang tight — they’re being set up.")
    : new Error(message);
}

/**
 * Penance proof is optional since backend migration 20261015020938_brazenmallice_v5_directive. An
 * environment published before it still insists on a photo or video; the form treats that as a
 * gentle hint and keeps everything she typed.
 */
export class ProofRequiredError extends Error {}
const PROOF_REQUIRED = /photo or video proof is required/i;

/** Uploads proof and returns its storage path. */
export async function uploadProof(
  relationshipId: string,
  punishmentId: string,
  asset: ProofAsset,
): Promise<string> {
  const path = relationshipId + "/" + punishmentId + "/" + randomUUID() + "." + EXT[asset.mime];
  const body =
    Platform.OS === "web" && asset.file ? asset.file : await (await fetch(asset.uri)).arrayBuffer();
  const { error } = await supabase.storage
    .from(PROOF_BUCKET)
    .upload(path, body, { contentType: asset.mime, upsert: false });
  if (error) throw proofSetupError(error.message);
  return path;
}

/**
 * Marks a penance paid. Proof is optional: pass null path/type to pay without it. Idempotent —
 * the backend returns the existing completion if she taps twice.
 */
export async function completePenance(
  punishmentId: string,
  path: string | null,
  type: ProofType | null,
) {
  const { error } = await supabase.rpc("bm_complete_punishment", {
    punishment_id: punishmentId,
    // The generated types predate optional proof; the RPC accepts nulls at the SQL level.
    proof_path: path as string,
    proof_type: type as string,
  });
  if (!error) return;
  if (PROOF_REQUIRED.test(error.message))
    throw new ProofRequiredError(
      "For now penance still needs a photo or video — that’s being lifted. Add one above and try again.",
    );
  throw proofSetupError(error.message);
}

/** Best-effort cleanup for an upload that never got attached to a completion. */
export async function discardProof(path: string) {
  await supabase.storage.from(PROOF_BUCKET).remove([path]);
}

export async function proofUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(PROOF_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error("The proof couldn’t be loaded. Pull to refresh.");
  return data.signedUrl;
}
