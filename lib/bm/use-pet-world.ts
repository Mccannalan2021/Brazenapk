import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./client";
import { usePoll } from "./poll";
import { sharedWorld, type World } from "./pet-world";

type Command = { op: string; n: number; v: number; expected: number };
export function usePetWorld(uid: string, rid: string) {
  const client = useQueryClient();
  const key = ["bm", uid, rid, "petWorld"];
  const [practice, setPractice] = useState<World>({ xp: 0, revision: 0, daily: 0 });
  const poll = usePoll(30000);
  async function send(command: Command) {
    const { data, error } = await supabase.rpc("bm_pet_world_move", {
      rid,
      ...command,
    });
    if (error) throw new Error(error.message);
    return data as unknown as World;
  }
  const q = useQuery({
    queryKey: key,
    enabled: sharedWorld && !!uid && !!rid,
    queryFn: () => send({ op: "read", n: 0, v: 0, expected: 0 }),
    refetchInterval: poll,
    retry: false,
  });
  useEffect(() => {
    if (!sharedWorld || !rid || !uid) return;
    const channel = supabase
      .channel("pet-world-" + rid + "-" + uid)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bm_pet_world",
          filter: "relationship_id=eq." + rid,
        },
        () => {
          void client.invalidateQueries({ queryKey: ["bm", uid, rid, "petWorld"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [client, rid, uid]);
  const mutation = useMutation({
    mutationFn: send,
    retry: false,
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<World>(key, (old) => (old && old.revision > data.revision ? old : data));
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const world = sharedWorld ? q.data : practice;
  function move(op: string, n = 0, v = 0) {
    if (!world || mutation.isPending) return;
    if (sharedWorld) {
      mutation.mutate({ op, n, v, expected: world.revision });
      return;
    }
    if (op === "care")
      setPractice({
        ...practice,
        counts: { ...practice.counts, [n]: (practice.counts?.[n] ?? 0) + 1 },
      });
    if (op === "wall" || op === "side")
      setPractice({ ...practice, [op]: { ...practice[op], [n]: v } });
    if (op === "place") setPractice({ ...practice, rooms: { ...practice.rooms, [n]: v } });
  }
  return {
    world,
    move,
    busy: mutation.isPending,
    error: mutation.error?.message || q.error?.message,
    retry: q.refetch,
  };
}
