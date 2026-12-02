import { Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import { assertResult, supabase } from "./client";
import { EXT, type MediaAsset } from "./media";

/**
 * Media → Photos (contract B6, switched couples): the couple's albums in the private
 * `bm-album-media` bucket at {relationship}/{album}/{uploader}/{uuid}.{ext}. Either partner makes
 * or renames albums (nothing is deleted); only the uploader removes an item.
 */
export const ALBUM_BUCKET = "bm-album-media";

export async function saveAlbum(albumId: string | null, title: string, archived = false) {
  const r = await supabase.rpc("bm_album_save", {
    album_id: albumId as string,
    title: title.trim(),
    archived,
  });
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/** Upload first, then register it; a refused registration removes the upload again. */
export async function addToAlbum(
  rid: string,
  albumId: string,
  me: string,
  asset: MediaAsset,
  caption: string,
) {
  const body =
    Platform.OS === "web" && asset.file ? asset.file : await (await fetch(asset.uri)).arrayBuffer();
  const path = [rid, albumId, me, randomUUID() + "." + EXT[asset.mime]].join("/");
  assertResult(
    await supabase.storage.from(ALBUM_BUCKET).upload(path, body, { contentType: asset.mime, upsert: false }),
  );
  const r = await supabase.rpc("bm_album_add", {
    album_id: albumId,
    storage_path: path,
    media_type: asset.type,
    caption: caption.trim(),
  });
  if (r.error) {
    await supabase.storage.from(ALBUM_BUCKET).remove([path]).catch(() => null);
    throw new Error("It wasn’t added. " + r.error.message);
  }
}

export async function albumMediaUrl(path: string) {
  const r = await supabase.storage.from(ALBUM_BUCKET).createSignedUrl(path, 300);
  if (r.error || !r.data?.signedUrl) throw new Error("Couldn’t open this. Try again.");
  return r.data.signedUrl;
}

/** The uploader removes the item, then their now-unreferenced file (best effort). */
export async function removeFromAlbum(itemId: string, path: string) {
  assertResult(await supabase.rpc("bm_album_remove", { item_id: itemId }));
  await supabase.storage.from(ALBUM_BUCKET).remove([path]).catch(() => null);
}
