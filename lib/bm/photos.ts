import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import {
  ALERT_PROOF_MAX_BYTES,
  type AlertPhoto,
  type PhotoUploadStage,
  alertPhotoPath,
  alertPhotoUrl,
  uploadAlertPhoto,
} from "./alert-proof";

/**
 * Optional photos on any submission (Good Girl, penance notes, check-ins, diary, bug reports…).
 * A photo is never required: forms submit the same with or without one, and a failed upload
 * never blocks the rest of the submission.
 *
 * Storage: the private, member-only `bm-permission-proof` bucket (path
 * {relationship}/{uploader}/{uuid}/photo.{ext}, photos only, 10 MB). Any active member may
 * upload under their own id and both members may read; leave/delete cleanup already covers it.
 * The note that owns the photo stores the path as `photo`.
 */
export const PHOTO_BUCKET = "bm-permission-proof";
export type Photo = AlertPhoto;
const EXT = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

/** Opens the camera or library. Permission is asked here — only after the user taps Add photo. */
export async function pickPhoto(source: "camera" | "library"): Promise<Photo | null> {
  if (Platform.OS !== "web") {
    const permission =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted)
      throw new Error(
        source === "camera"
          ? "Camera access is off. You can still send this without a photo."
          : "Photo access is off. You can still send this without a photo.",
      );
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    // Existing picker compression, tuned for smaller uploads on mobile. Original files are never changed.
    quality: Platform.OS === "web" ? 0.72 : 0.65,
    allowsMultipleSelection: false,
  };
  let result: ImagePicker.ImagePickerResult;
  try {
    result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
  } catch {
    throw new Error(
      source === "camera"
        ? "No camera available here. Choose from your library, or send without a photo."
        : "Couldn’t open your photos. You can still send this without one.",
    );
  }
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const mime = asset.mimeType || asset.file?.type || "image/jpeg";
  if (asset.type === "video" || !EXT.includes(mime))
    throw new Error("Choose a JPG, PNG, WebP or HEIC photo.");
  const size = asset.fileSize ?? asset.file?.size;
  if (size !== undefined && size > ALERT_PROOF_MAX_BYTES)
    throw new Error("Choose a photo smaller than 10 MB.");
  return { uri: asset.uri, mime, size, file: asset.file };
}

/** Uploads and returns the storage path to keep on the note. Throws a friendly error on failure. */
export async function uploadPhoto(rid: string, uid: string, photo: Photo, id: string = randomUUID(), onStage?: (stage: PhotoUploadStage) => void) {
  const path = alertPhotoPath(rid, uid, id, photo.mime);
  await uploadAlertPhoto(path, photo, PHOTO_BUCKET, ALERT_PROOF_MAX_BYTES, onStage);
  return path;
}

/** Short-lived signed URL for a private photo. */
export function photoUrl(path: string) {
  return alertPhotoUrl(path, PHOTO_BUCKET);
}

/** A stored photo path is only trusted when it sits under this relationship's folder. */
export function validPhotoPath(path: unknown, rid: string): path is string {
  return (
    typeof path === "string" &&
    path.startsWith(rid + "/") &&
    /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/photo\.(jpg|png|webp|heic|heif)$/.test(path)
  );
}
