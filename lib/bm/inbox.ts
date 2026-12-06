import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "../bm-database";
import { assertResult, errorMessage, supabase } from "./client";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";

type Notice = Tables<"bm_notifications">;
type Cursor = Pick<Notice, "created_at" | "id">;
const HISTORY_PAGE = 50;
const UNREAD_PAGE = 1000;

function readNoticePage(uid: string, rid: string, unread: boolean, limit: number, cursor: Cursor | null) {
  let query = supabase
    .from("bm_notifications")
    .select("*")
    .eq("relationship_id", rid)
    .eq("user_id", uid)
    .not("item_type", "in", "(partner_alert,permission)");
  query = unread ? query.is("read_at", null) : query.not("read_at", "is", null);
  if (cursor) {
    query = query.or(
      `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`,
    );
  }
  return query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
}

async function readUnread(uid: string, rid: string) {
  const all: Notice[] = [];
  let cursor: Cursor | null = null;
  for (;;) {
    const page: Notice[] = assertResult(await readNoticePage(uid, rid, true, UNREAD_PAGE, cursor)) ?? [];
    all.push(...page);
    if (page.length < UNREAD_PAGE) return all;
    cursor = page[page.length - 1];
  }
}

export function useInbox(uid: string, rid: string, visible: boolean) {
  // Share the notifications prefix so existing realtime and writes update both lists.
  const key = dataKey(uid, rid, "notifications");
  const enabled = !!uid && !!rid && visible;
  const poll = usePoll(60_000, () => {
    if (!enabled) return;
    void queryClient.refetchQueries({
      queryKey: key,
      type: "active",
      predicate: (q) => q.state.isInvalidated || q.state.dataUpdatedAt < Date.now() - 45_000,
    }, { cancelRefetch: false });
  });
  const unread = useQuery({
    queryKey: [...key, "inbox-unread"],
    enabled,
    refetchInterval: poll,
    queryFn: () => readUnread(uid, rid),
  });
  const history = useInfiniteQuery({
    queryKey: [...key, "inbox-history"],
    enabled,
    refetchInterval: false,
    initialPageParam: null as Cursor | null,
    queryFn: async ({ pageParam }) =>
      assertResult(await readNoticePage(uid, rid, false, HISTORY_PAGE, pageParam)) ?? [],
    getNextPageParam: (page) => page.length === HISTORY_PAGE ? page[page.length - 1] : undefined,
  });
  const error = unread.error ?? history.error;
  return {
    unread: visible ? (unread.data ?? []) : [],
    history: visible ? (history.data?.pages ?? []) : [],
    ready: !visible || (unread.data !== undefined && history.data !== undefined),
    error: error ? errorMessage(error) : "",
    retry: async () => {
      if (enabled) await Promise.all([unread.refetch(), history.refetch()]);
    },
    hasOlder: Boolean(visible && history.hasNextPage),
    loadingOlder: history.isFetchingNextPage,
    loadOlder: () => history.fetchNextPage({ cancelRefetch: false }),
  };
}

type InboxDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      bm_mark_notifications_read: {
        Args: { p_relationship_id: string; p_notification_ids: string[] };
        Returns: undefined;
      };
    };
  };
};
const inboxClient = supabase as unknown as SupabaseClient<InboxDatabase>;
let checkBatchAfter = 0;

export async function markInboxSeen(rid: string, ids: string[]) {
  let offset = 0;
  if (Date.now() >= checkBatchAfter) {
    for (; offset < ids.length; offset += UNREAD_PAGE) {
      const result = await inboxClient.rpc("bm_mark_notifications_read", {
        p_relationship_id: rid,
        p_notification_ids: ids.slice(offset, offset + UNREAD_PAGE),
      });
      if (result.error?.code === "PGRST202") {
        checkBatchAfter = Date.now() + 10 * 60_000;
        break;
      }
      assertResult(result);
    }
  }
  // Older deployments keep the existing per-item RPC with a bounded number of in-flight writes.
  for (; offset < ids.length; offset += 4) {
    const results = await Promise.all(ids.slice(offset, offset + 4).map((id) =>
      supabase.rpc("bm_mark_notification_read", { notification_id: id }),
    ));
    for (const result of results) assertResult(result);
  }
}
