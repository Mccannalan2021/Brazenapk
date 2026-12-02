import { supabase } from "./client";

/**
 * The BrazenMallice API (Hono app in this project): safety copies of a couple's data, kept apart
 * from Supabase. Every call carries the API key and the signed-in user's Supabase token, and the
 * API reads Supabase as that user, so RLS still decides what gets copied.
 */
const BASE = (process.env.EXPO_PUBLIC_BM_API_URL ?? "").replace(/\/+$/, "");
const KEY = process.env.EXPO_PUBLIC_BM_API_KEY ?? "";

export const backupApiConfigured = Boolean(BASE && KEY);

export type BackupStatus = "running" | "completed" | "partial";
export type Backup = {
  id: string;
  relationshipId: string;
  label: string | null;
  status: BackupStatus;
  tablesTotal: number;
  tablesDone: number;
  tablesFailed: number;
  rowCount: number;
  createdAt: string;
  completedAt: string | null;
};
export type BackupDetail = Backup & {
  tables: {
    table: string;
    status: "pending" | "done" | "failed";
    rowCount: number;
    error: string | null;
  }[];
};
export type ApiStatus = {
  environment: string;
  supabase: {
    configured: boolean;
    reachable: boolean;
    latencyMs: number | null;
    error: string | null;
  };
  database: { provider: string | null; ok: boolean; error: string | null };
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!backupApiConfigured) throw new Error("Safety copies aren’t switched on in this build yet.");
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const headers = new Headers(init.headers);
  headers.set("x-api-key", KEY);
  if (token) headers.set("x-supabase-token", token);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  const res = await fetch(BASE + path, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok)
    throw new Error(body?.error || "The safe keeping service answered " + res.status + ".");
  return body as T;
}

export const getApiStatus = () => call<ApiStatus>("/v1/status");

export const listBackups = (relationshipId: string) =>
  call<{ data: Backup[] }>(
    "/v1/backups?limit=20&relationshipId=" + encodeURIComponent(relationshipId),
  ).then((r) => r.data);

export const getBackup = (id: string) => call<BackupDetail>("/v1/backups/" + id);

export const deleteBackup = (id: string) => call<void>("/v1/backups/" + id, { method: "DELETE" });

/** The API copies a dozen tables per request; keep resuming until it's finished (bounded). */
const MAX_ROUNDS = 15;

export async function takeBackup(
  relationshipId: string,
  label: string | undefined,
  onProgress?: (b: BackupDetail) => void,
): Promise<BackupDetail> {
  let b = await call<BackupDetail>("/v1/backups", {
    method: "POST",
    body: JSON.stringify({ relationshipId, ...(label ? { label } : {}) }),
  });
  onProgress?.(b);
  for (let round = 0; b.status === "running" && round < MAX_ROUNDS; round++) {
    b = await call<BackupDetail>("/v1/backups/" + b.id + "/resume", { method: "POST" });
    onProgress?.(b);
  }
  return b;
}
