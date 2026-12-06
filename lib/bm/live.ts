import { Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { assertResult, supabase } from "./client";
import * as ImagePicker from "expo-image-picker";
import { ALERT_PROOF_MAX_BYTES, uploadAlertPhoto } from "./alert-proof";

/**
 * Live sessions (backend migration 20261009130000_brazenmallice_live_sessions). The button
 * menu is NOT copied here — it is read from bm_live_catalog() so it always matches the backend.
 */
export const LIVE_BUCKET = "bm-live-photos";
export type LiveSide = "controller" | "follower";
export type LivePreset = {
  code: string;
  label: string;
  emoji: string;
  kind: "command" | "status";
  side: LiveSide;
  group: string;
};
export type LiveCustom = {
  id: string;
  side: LiveSide;
  label: string;
  emoji: string;
  sort_order: number;
};
export type LiveCatalog = {
  safeword: { code: string; label: string; emoji: string };
  groups: Record<string, { title: string; color: string }>;
  buttons: LivePreset[];
  finish: { code: string; label: string; emoji: string; suggested_locations: string[] };
  levels: { level: number; label: string; emoji: string }[];
  custom_buttons: LiveCustom[];
  /** Present once the backend accepts videos in live sessions (see docs/backend/README.md). */
  media?: { videos?: boolean; max_video_seconds?: number; max_video_bytes?: number };
};
export type LiveSummary = {
  end_reason: string;
  safeword_used: boolean;
  duration_seconds: number;
  commands: { label: string; emoji: string | null; count: number }[];
  statuses: { label: string; emoji: string | null; count: number }[];
  prompts: string[];
  finishes: string[];
  orgasms: number;
  peak_level: number | null;
  level_timeline: [number, number][];
  photos: number;
  videos?: number;
  control_changes: number;
  events: number;
};
export type LiveSession = {
  id: string;
  relationship_id: string;
  title: string;
  status: "waiting" | "active" | "ended";
  started_by: string | null;
  controller_id: string | null;
  pending_controller_id: string | null;
  pending_requested_by: string | null;
  follower_level: number | null;
  started_at: string;
  joined_at: string | null;
  last_activity_at: string;
  ended_at: string | null;
  ended_by: string | null;
  end_reason: "finished" | "safeword" | "expired" | "closed" | null;
  summary: LiveSummary | null;
};
export type LiveEvent = {
  id: number;
  session_id: string;
  relationship_id: string;
  sender_id: string | null;
  kind:
    | "command"
    | "finish"
    | "prompt"
    | "status"
    | "level"
    | "note"
    | "photo"
    | "video"
    | "system";
  code: string | null;
  label: string | null;
  emoji: string | null;
  level: number | null;
  photo_path: string | null;
  button_id: string | null;
  created_at: string;
};
type Sid = { session_id: string };
type LiveDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      bm_live_sessions: { Row: LiveSession; Insert: never; Update: never; Relationships: [] };
      bm_live_events: { Row: LiveEvent; Insert: never; Update: never; Relationships: [] };
    };
    Functions: Database["public"]["Functions"] & {
      bm_live_catalog: { Args: Record<string, never>; Returns: Json };
      bm_live_start: {
        Args: { controller: "me" | "partner"; title: string };
        Returns: LiveSession;
      };
      bm_live_join: { Args: Sid; Returns: LiveSession };
      bm_live_request_control_switch: { Args: Sid; Returns: LiveSession };
      bm_live_answer_control: { Args: Sid & { accept: boolean }; Returns: LiveSession };
      bm_live_send: {
        Args: Sid & {
          kind: string;
          code?: string;
          label?: string;
          level?: number;
          button_id?: string;
        };
        Returns: LiveEvent;
      };
      bm_live_send_photo: {
        Args: Sid & { photo_path: string; caption: string };
        Returns: LiveEvent;
      };
      bm_live_stop: { Args: Sid; Returns: LiveSession };
      bm_live_end: { Args: Sid; Returns: LiveSession };
      bm_live_delete_archive: { Args: Sid; Returns: undefined };
      bm_live_save_button: {
        Args: {
          button_id?: string;
          side: LiveSide;
          label: string;
          emoji: string;
          sort_order: number;
        };
        Returns: LiveCustom;
      };
      bm_live_delete_button: { Args: { button_id: string }; Returns: undefined };
    };
  };
};
const client = supabase as unknown as SupabaseClient<LiveDatabase>;

export async function liveCatalog(): Promise<LiveCatalog> {
  const raw = assertResult(await client.rpc("bm_live_catalog")) as unknown as LiveCatalog | null;
  if (!raw || !Array.isArray(raw.buttons) || !Array.isArray(raw.levels) || !raw.groups)
    throw new Error("The live menu couldn’t be loaded. Refresh to try again.");
  return { ...raw, custom_buttons: raw.custom_buttons ?? [] };
}
/** Buttons for one side, grouped in the backend's own group order. */
export function menuFor(catalog: LiveCatalog, side: LiveSide) {
  const presets = catalog.buttons.filter((b) => b.side === side);
  const order = Object.keys(catalog.groups);
  return order
    .map((key) => ({
      key,
      ...catalog.groups[key],
      buttons: presets.filter((b) => b.group === key),
    }))
    .filter((g) => g.buttons.length);
}
export async function openSession(rid: string) {
  const rows = assertResult(
    await client
      .from("bm_live_sessions")
      .select("*")
      .eq("relationship_id", rid)
      .neq("status", "ended")
      .order("started_at", { ascending: false })
      .limit(1),
  );
  return rows?.[0] ?? null;
}
export async function liveArchive(rid: string) {
  return (
    assertResult(
      await client
        .from("bm_live_sessions")
        .select("*")
        .eq("relationship_id", rid)
        .eq("status", "ended")
        .order("started_at", { ascending: false })
        .limit(20),
    ) ?? []
  );
}
export async function liveEvents(sid: string) {
  return (
    assertResult(
      await client
        .from("bm_live_events")
        .select("*")
        .eq("session_id", sid)
        .order("id", { ascending: false })
        .limit(200),
    ) ?? []
  ).reverse();
}

/** Fetch only new events after the last event already shown in the active Live thread. */
export async function liveEventsAfter(sid: string, afterId: number) {
  return (
    assertResult(
      await client
        .from("bm_live_events")
        .select("*")
        .eq("session_id", sid)
        .gt("id", Math.max(0, afterId))
        .order("id", { ascending: true })
        .limit(100),
    ) ?? []
  );
}
export async function startLive(controller: "me" | "partner", title: string) {
  return assertResult(await client.rpc("bm_live_start", { controller, title: title.trim() }));
}
export const joinLive = async (sid: string) =>
  assertResult(await client.rpc("bm_live_join", { session_id: sid }));
export const requestSwitch = async (sid: string) =>
  assertResult(await client.rpc("bm_live_request_control_switch", { session_id: sid }));
export const answerSwitch = async (sid: string, accept: boolean) =>
  assertResult(await client.rpc("bm_live_answer_control", { session_id: sid, accept }));
export async function safeword(sid: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    return assertResult(await client.rpc("bm_live_stop", { session_id: sid }).abortSignal(controller.signal));
  } finally {
    clearTimeout(timeout);
  }
}
export const endLive = async (sid: string) =>
  assertResult(await client.rpc("bm_live_end", { session_id: sid }));
/**
 * Removes a session from the archive, then deletes the photos/videos this user sent in it. Storage only
 * lets each partner delete their own uploads; the other partner's become unreadable to both.
 */
export async function deleteArchive(sid: string) {
  const me = (await supabase.auth.getSession()).data.session?.user.id;
  const mine = me
    ? (
        (
          await client
            .from("bm_live_events")
            .select("photo_path")
            .eq("session_id", sid)
            .eq("sender_id", me)
            .not("photo_path", "is", null)
        ).data ?? []
      )
        .map((e) => e.photo_path)
        .filter((p): p is string => !!p)
    : [];
  assertResult(await client.rpc("bm_live_delete_archive", { session_id: sid }));
  if (mine.length)
    await supabase.storage
      .from(LIVE_BUCKET)
      .remove(mine)
      .catch(() => null);
}
export async function sendLive(
  sid: string,
  kind: "command" | "status" | "level" | "finish" | "prompt" | "note",
  extra: { code?: string; label?: string; level?: number; button_id?: string } = {},
) {
  return assertResult(await client.rpc("bm_live_send", { session_id: sid, kind, ...extra }));
}
const MEDIA_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
export const LIVE_VIDEO_SECONDS = 60;
export const LIVE_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export type LiveMedia = {
  uri: string;
  type: "photo" | "video";
  mime: string;
  size?: number;
  file?: File;
};
export const videosEnabled = (c: LiveCatalog | null) => c?.media?.videos === true;
export const isVideoEvent = (e: Pick<LiveEvent, "kind" | "photo_path">) =>
  e.kind === "video" || /\.(mp4|mov|webm)$/i.test(e.photo_path ?? "");

/** Take a photo, record a video, or choose from the gallery. Null if the user backs out. */
export async function pickLiveMedia(
  source: "photo" | "video" | "library",
  allowVideo: boolean,
): Promise<LiveMedia | null> {
  const camera = source !== "library";
  if (Platform.OS !== "web") {
    const permission = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted)
      throw new Error(
        camera
          ? "Camera access is off. Turn it on in your phone’s settings to send from the camera."
          : "Photo access is off. Turn it on in your phone’s settings to share from your gallery.",
      );
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes:
      source === "photo"
        ? ["images"]
        : source === "video"
          ? ["videos"]
          : allowVideo
            ? ["images", "videos"]
            : ["images"],
    quality: 0.8,
    videoMaxDuration: LIVE_VIDEO_SECONDS,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    allowsMultipleSelection: false,
  };
  const result = camera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const isVideo = asset.type === "video" || !!asset.mimeType?.startsWith("video/");
  const mime = (asset.mimeType || asset.file?.type || (isVideo ? "video/mp4" : "image/jpeg")).split(
    ";",
  )[0];
  if (isVideo && !allowVideo) throw new Error("Videos can’t be sent in live sessions just yet.");
  if (!MEDIA_EXT[mime])
    throw new Error(
      isVideo
        ? "That video format won’t work. Use MP4, MOV or WebM."
        : "That photo format won’t work. Use JPG, PNG, WebP or HEIC.",
    );
  if (isVideo && asset.duration && asset.duration / 1000 > LIVE_VIDEO_SECONDS + 1)
    throw new Error("Keep videos to a minute or less.");
  const size = asset.fileSize ?? asset.file?.size;
  const max = isVideo ? LIVE_VIDEO_MAX_BYTES : ALERT_PROOF_MAX_BYTES;
  if (size !== undefined && size > max)
    throw new Error(
      isVideo ? "That video is over 50 MB. Try a shorter clip." : "Choose a photo under 10 MB.",
    );
  return { uri: asset.uri, type: isVideo ? "video" : "photo", mime, size, file: asset.file };
}

/** Uploads to the private live bucket, then posts it into the session. */
export async function sendLiveMedia(
  rid: string,
  sid: string,
  me: string,
  media: LiveMedia,
  caption: string,
) {
  const ext = MEDIA_EXT[media.mime];
  if (!ext) throw new Error("That file type can’t be sent.");
  const path = rid + "/" + sid + "/" + me + "/" + randomUUID() + "." + ext;
  try {
    await uploadAlertPhoto(
      path,
      media,
      LIVE_BUCKET,
      media.type === "video" ? LIVE_VIDEO_MAX_BYTES : ALERT_PROOF_MAX_BYTES,
    );
  } catch (e) {
    throw new Error(
      media.type === "video"
        ? "Your video didn’t upload. Check your connection and try again."
        : e instanceof Error
          ? e.message
          : "Your photo didn’t upload. Try again.",
    );
  }
  return assertResult(
    await client.rpc("bm_live_send_photo", {
      session_id: sid,
      photo_path: path,
      caption: caption.trim(),
    }),
  );
}
/** Private link to a live photo/video. Lasts an hour so videos can be replayed mid-session. */
export async function liveMediaUrl(path: string) {
  const { data, error } = await supabase.storage.from(LIVE_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error("Couldn’t load this. Tap to try again.");
  return data.signedUrl;
}
export async function saveLiveButton(b: {
  id?: string;
  side: LiveSide;
  label: string;
  emoji: string;
  sort_order?: number;
}) {
  return assertResult(
    await client.rpc("bm_live_save_button", {
      ...(b.id ? { button_id: b.id } : {}),
      side: b.side,
      label: b.label.trim(),
      emoji: b.emoji.trim(),
      sort_order: b.sort_order ?? 0,
    }),
  );
}
export async function deleteLiveButton(id: string) {
  assertResult(await client.rpc("bm_live_delete_button", { button_id: id }));
}
/** Realtime changes for the couple's sessions and one session's events. */
export function watchLive(rid: string, sid: string | null, onChange: () => void): () => void {
  let channel: RealtimeChannel | null = supabase
    .channel("bm-live-db:" + rid + ":" + (sid ?? "none") + ":" + Platform.OS + Math.random())
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "bm_live_sessions",
        filter: "relationship_id=eq." + rid,
      },
      onChange,
    );
  if (sid)
    channel = channel.on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "bm_live_events",
        filter: "session_id=eq." + sid,
      },
      onChange,
    );
  channel.subscribe((status) => {
    // Recover changes made between the initial read and subscription, or during a reconnect.
    if (status === "SUBSCRIBED" && channel) onChange();
  });
  return () => {
    if (channel) void supabase.removeChannel(channel);
    channel = null;
  };
}
export function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  if (m < 1) return seconds + "s";
  if (m < 60) return m + " min";
  return Math.floor(m / 60) + " h " + (m % 60) + " min";
}
