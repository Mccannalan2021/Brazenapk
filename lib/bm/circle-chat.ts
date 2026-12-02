import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { assertResult, supabase } from "./client";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";
import { saveNote, type Role } from "./positions";

/**
 * The Circle's chat: the couple talking over their positions. Each message is a shared
 * position note (bm_position_notes, is_private = false) on the position it's about, so the same
 * words also show under that position in the Circle. Private notes never appear here.
 * Read while the chat is open: a poll every 5 s plus a realtime channel on bm_position_notes
 * (the poll is the fallback until the table is in the realtime publication).
 */
export type ChatMessage = {
  id: string;
  position_id: string;
  author_id: string | null;
  author_role: Role;
  body: string;
  created_at: string;
};
const LIMIT = 150;
const POLL_MS = 5000;

function useKey() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? null;
  const rid = bm.relationship?.relationship_id ?? null;
  return { uid, rid, key: uid && rid ? dataKey(uid, rid, "circle-chat") : null };
}

/** The last {LIMIT} shared messages, oldest first. */
export function useCircleChat() {
  const { rid, key } = useKey();
  const interval = usePoll(POLL_MS, () => {
    if (key) void queryClient.invalidateQueries({ queryKey: key });
  });
  const q = useQuery({
    queryKey: key ?? ["bm", "circle-chat", "off"],
    enabled: !!key,
    refetchInterval: interval,
    queryFn: async () => {
      const rows = assertResult(
        await supabase
          .from("bm_position_notes")
          .select("id, position_id, author_id, author_role, body, created_at")
          .eq("relationship_id", rid!)
          .eq("is_private", false)
          .order("created_at", { ascending: false })
          .limit(LIMIT),
      ) as ChatMessage[] | null;
      return (rows ?? []).slice().reverse();
    },
  });

  // Live: a partner's message re-reads the chat straight away.
  useEffect(() => {
    if (!rid || !key) return;
    const channel = supabase
      .channel("bm-circle-chat:" + rid + ":" + Math.random().toString(36).slice(2))
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bm_position_notes",
          filter: "relationship_id=eq." + rid,
        },
        () => void queryClient.invalidateQueries({ queryKey: key }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [rid, key?.join("|")]);

  return {
    messages: q.data ?? [],
    ready: q.isSuccess,
    error: q.error ? (q.error as Error).message || "The chat couldn’t be loaded." : "",
    loading: q.isLoading,
    reload: () => (key ? queryClient.invalidateQueries({ queryKey: key }) : Promise.resolve()),
  };
}

/** Send one message about a position (shared with the partner). */
export async function sendChat(positionId: string, text: string) {
  await saveNote(null, positionId, text.trim(), false);
}
