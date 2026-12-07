import { useQuery } from "@tanstack/react-query";
import { supabase } from "./client";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";

/**
 * Threads (contract B7): every Send — a private update or a permission ask — is one
 * conversation with its answer, his report back and short replies, oldest first. Reads work for
 * every couple (the current app's history reads as threads); replies are for switched couples.
 */
export type ThreadKind = "alert" | "permission";
export type ThreadFilter = "all" | "alerts" | "permission" | "waiting_on_me" | "waiting_on_partner";
export type Thread = {
  kind: ThreadKind;
  id: string;
  at: string;
  last_at: string;
  from: "wife" | "husband";
  mine: boolean;
  state: "sent" | "awaiting_answer" | "approved" | "denied" | "awaiting_report" | "reported";
  waiting_on: "me" | "partner" | null;
  alert: {
    event: string;
    label: string;
    message: string;
    notes: string;
    proof_path: string | null;
  } | null;
  permission: {
    act: "touch" | "orgasm" | "both";
    message: string;
    answer: {
      id: string;
      by: string;
      decision: "approved" | "denied";
      note: string;
      spot: string | null;
      spot_other: string | null;
      at: string;
    } | null;
    report: {
      id: string;
      spot: string | null;
      spot_other: string | null;
      description: string;
      proof_path: string | null;
      at: string;
    } | null;
  } | null;
  replies: { id: string; by: "wife" | "husband"; mine: boolean; body: string; at: string }[];
  unread: boolean;
};

// The generated types don't list the B7 RPCs yet; these calls are typed here instead.
const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

export const threadsKey = (uid: string, rid: string, filter: ThreadFilter) =>
  dataKey(uid, rid, "threads:" + filter);

export function useThreads(filter: ThreadFilter, enabled = true) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const poll = usePoll(30000);
  return useQuery({
    queryKey: threadsKey(uid, rid, filter),
    enabled: enabled && !!uid && !!rid,
    refetchInterval: poll,
    queryFn: async () => {
      const r = await rpc("bm_threads", { filter, max_rows: 50 });
      if (r.error) throw new Error(r.error.message);
      return (Array.isArray(r.data) ? r.data : []) as Thread[];
    },
  });
}

/** One older page of threads (last activity before `before`), for full logs like the Diary's. */
export async function readThreads(filter: ThreadFilter, before: string, maxRows = 50) {
  const r = await rpc("bm_threads", { filter, before, max_rows: maxRows });
  if (r.error) throw new Error(r.error.message);
  return (Array.isArray(r.data) ? r.data : []) as Thread[];
}

export async function readThread(kind: ThreadKind, id: string) {
  const r = await rpc("bm_thread", { thread_kind: kind, thread_id: id });
  if (r.error) throw new Error(r.error.message);
  return r.data as Thread | null;
}

/** Marks the caller's inbox rows for this thread seen (call when it's opened). */
export async function seeThread(kind: ThreadKind, id: string) {
  const r=await rpc("bm_thread_seen", { thread_kind: kind, thread_id: id });
  if(r.error)throw new Error(r.error.message);
}

/** A short reply; `replyId` stays the same across retries of one send. */
export async function replyToThread(kind: ThreadKind, id: string, body: string, replyId: string) {
  const r = await rpc("bm_thread_reply", {
    thread_kind: kind,
    thread_id: id,
    body: body.trim(),
    reply_id: replyId,
  });
  if (r.error) throw new Error(r.error.message);
  return r.data as Thread;
}

/** Re-read every thread list and the inbox after something changed. */
export function rereadThreads(uid: string, rid: string) {
  return queryClient.invalidateQueries({
    predicate: (q) =>
      q.queryKey[0] === "bm" &&
      q.queryKey[1] === uid &&
      q.queryKey[2] === rid &&
      String(q.queryKey[3]).startsWith("threads:"),
  });
}

/** Inbox rows that belong to a Notify partner thread (private updates, permission asks). */
export function isThreadNotice(n: { item_type: string }) {
  return n.item_type === "partner_alert" || n.item_type === "permission";
}
