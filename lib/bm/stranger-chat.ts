import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { assertResult, supabase } from "./client";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";
import type { Role } from "./positions";

/**
 * Chat with a stranger (Us → Together, /stranger-chat): the couple role-playing as two strangers
 * who've just met, each under a nickname they pick. Its own thread (`bm_stranger_messages`, backend
 * migration 20261026120000), apart from Pillow talk. Read while the chat is open: a poll every 5 s
 * plus a realtime channel; written only through `bm_stranger_send` / `bm_stranger_delete`.
 * The partner's inbox item never quotes the message (20261026130000).
 */
export type StrangerMessage = {
  id: string;
  author_id: string | null;
  author_role: Role;
  alias: string;
  body: string;
  created_at: string;
};
const LIMIT = 150;
const POLL_MS = 5000;
export const STRANGER_LIMITS = { message: 2000, name: 40 } as const;

function useKey(set: string) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? null;
  const rid = bm.relationship?.relationship_id ?? null;
  return { uid, rid, key: uid && rid ? dataKey(uid, rid, set) : null };
}

/** The last {LIMIT} messages, oldest first. */
export function useStrangerChat() {
  const { rid, key } = useKey("stranger-chat");
  const interval = usePoll(POLL_MS, () => {
    if (key) void queryClient.invalidateQueries({ queryKey: key });
  });
  const q = useQuery({
    queryKey: key ?? ["bm", "stranger-chat", "off"],
    enabled: !!key,
    refetchInterval: interval,
    queryFn: async () => {
      const rows = assertResult(
        await supabase
          .from("bm_stranger_messages")
          .select("id, author_id, author_role, alias, body, created_at")
          .eq("relationship_id", rid!)
          .order("created_at", { ascending: false })
          .limit(LIMIT),
      ) as StrangerMessage[] | null;
      return (rows ?? []).slice().reverse();
    },
  });

  // Live: a partner's message re-reads the chat straight away.
  useEffect(() => {
    if (!rid || !key) return;
    const channel = supabase
      .channel("bm-stranger-chat:" + rid + ":" + Math.random().toString(36).slice(2))
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bm_stranger_messages",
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
    reload: () => (key ? queryClient.invalidateQueries({ queryKey: key }) : Promise.resolve()),
  };
}

/**
 * The first-open warning: shown to each partner until they tap "Got it" (kept on the server, so
 * once per person on every device). `show` stays false until the answer arrives.
 */
export function useStrangerWarning() {
  const { key } = useKey("stranger-warning");
  const q = useQuery({
    queryKey: key ?? ["bm", "stranger-warning", "off"],
    enabled: !!key,
    staleTime: Infinity,
    queryFn: async () =>
      assertResult(await supabase.rpc("bm_stranger_chat_warning")) as boolean | null,
  });
  return {
    show: q.data === true,
    ready: q.isSuccess,
    error: q.error ? (q.error as Error).message || "The chat couldn’t be opened." : "",
    reload: () => (key ? queryClient.invalidateQueries({ queryKey: key }) : Promise.resolve()),
    acknowledge: async () => {
      assertResult(await supabase.rpc("bm_stranger_chat_ack"));
      if (key) queryClient.setQueryData(key, false);
    },
  };
}

/** Send one message under a nickname (empty keeps your last one, "Stranger" the first time). */
export async function sendStranger(text: string, nickname: string) {
  const message = text.trim();
  if (!message) throw new Error("Write something first.");
  assertResult(
    await supabase.rpc("bm_stranger_send", {
      message,
      stranger_name: nickname.trim() || undefined,
    }),
  );
}

/** Remove one of your own messages. */
export async function deleteStranger(id: string) {
  assertResult(await supabase.rpc("bm_stranger_delete", { message_id: id }));
}
