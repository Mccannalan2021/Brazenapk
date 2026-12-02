import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./client";
import { useBM } from "./provider";
import { queryClient } from "./query";
import type { Gender } from "./baby-names";
import type { Json } from "../bm-database";

export type DuelSource = "personal" | "shared";
export type DuelCandidate = {
  id: string;
  name: string;
  gender: Gender;
  origin: string;
  meaning: string;
};
export type BabyNameDuel = {
  id: string;
  relationship_id: string;
  created_by: string;
  source_type: DuelSource;
  gender: Gender;
  status: "active" | "completed" | "abandoned";
  round_number: number;
  candidate_count: number;
  candidate_ids: string[];
  pool: DuelCandidate[];
  champion: DuelCandidate | null;
  version: number;
  created_at: string;
  updated_at: string;
};

const activeKey = (uid: string, rid: string) => ["bm", uid, rid, "baby-name-duel", "active"] as const;
const sessionKey = (uid: string, rid: string, id: string) =>
  ["bm", uid, rid, "baby-name-duel", id] as const;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function parseCandidate(value: unknown): DuelCandidate | null {
  const x = record(value);
  if (
    typeof x.id !== "string" ||
    typeof x.name !== "string" ||
    (x.gender !== "girl" && x.gender !== "boy")
  )
    return null;
  return {
    id: x.id,
    name: x.name,
    gender: x.gender,
    origin: typeof x.origin === "string" ? x.origin : "",
    meaning: typeof x.meaning === "string" ? x.meaning : "",
  };
}

function parseDuel(value: unknown): BabyNameDuel {
  const x = record(value);
  const pool = Array.isArray(x.pool)
    ? x.pool.map(parseCandidate).filter((n): n is DuelCandidate => !!n)
    : [];
  const champion = parseCandidate(x.champion);
  if (
    typeof x.id !== "string" ||
    typeof x.relationship_id !== "string" ||
    (x.source_type !== "personal" && x.source_type !== "shared") ||
    (x.gender !== "girl" && x.gender !== "boy") ||
    (x.status !== "active" && x.status !== "completed" && x.status !== "abandoned") ||
    typeof x.round_number !== "number" ||
    typeof x.candidate_count !== "number"
  )
    throw new Error("That name duel couldn’t be read. Refresh and try again.");
  return {
    id: x.id,
    relationship_id: x.relationship_id,
    created_by: typeof x.created_by === "string" ? x.created_by : "",
    source_type: x.source_type,
    gender: x.gender,
    status: x.status,
    round_number: x.round_number,
    candidate_count: x.candidate_count,
    candidate_ids: Array.isArray(x.candidate_ids)
      ? x.candidate_ids.filter((id): id is string => typeof id === "string")
      : [],
    pool,
    champion,
    version: typeof x.version === "number" ? x.version : 1,
    created_at: typeof x.created_at === "string" ? x.created_at : "",
    updated_at: typeof x.updated_at === "string" ? x.updated_at : "",
  };
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function readActive(rid: string): Promise<BabyNameDuel | null> {
  const { data, error } = await supabase
    .from("bm_baby_name_duels")
    .select("*")
    .eq("relationship_id", rid)
    .eq("status", "active")
    .maybeSingle();
  throwIfError(error);
  return data ? parseDuel(data) : null;
}

async function readDuel(id: string): Promise<BabyNameDuel> {
  const { data, error } = await supabase
    .from("bm_baby_name_duels")
    .select("*")
    .eq("id", id)
    .single();
  throwIfError(error);
  return parseDuel(data);
}

export function useBabyNameDuel(duelId: string | null) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const activeQuery = useQuery({
    queryKey: activeKey(uid, rid),
    enabled: !!uid && !!rid,
    queryFn: () => readActive(rid),
    refetchInterval: false,
  });
  const duelQuery = useQuery({
    queryKey: sessionKey(uid, rid, duelId ?? ""),
    enabled: !!uid && !!rid && !!duelId,
    queryFn: () => readDuel(duelId!),
    refetchInterval: false,
  });

  useEffect(() => {
    if (!uid || !rid) return;
    const channel = supabase
      .channel("bm-baby-name-duels:" + rid + ":" + Math.random().toString(36).slice(2))
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bm_baby_name_duels", filter: "relationship_id=eq." + rid },
        (event) => {
          const row = record(event.new);
          const old = record(event.old);
          const changedId = typeof row.id === "string" ? row.id : old.id;
          void queryClient.invalidateQueries({ queryKey: activeKey(uid, rid), exact: true });
          if (typeof changedId === "string")
            void queryClient.invalidateQueries({ queryKey: sessionKey(uid, rid, changedId), exact: true });
        },
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        void queryClient.invalidateQueries({ queryKey: activeKey(uid, rid), exact: true });
        if (duelId)
          void queryClient.invalidateQueries({ queryKey: sessionKey(uid, rid, duelId), exact: true });
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [uid, rid, duelId]);

  async function start(source: DuelSource, gender: Gender, candidateIds: string[]) {
    const { data, error } = await supabase.rpc("bm_baby_name_duel_start", {
      p_source_type: source,
      p_gender: gender,
      p_candidate_ids: candidateIds,
    });
    throwIfError(error);
    const duel = parseDuel(data as Json);
    queryClient.setQueryData(sessionKey(uid, rid, duel.id), duel);
    if (duel.status === "active") queryClient.setQueryData(activeKey(uid, rid), duel);
    return duel;
  }

  async function choose(nameId: string, roundNumber: number) {
    if (!duelId) throw new Error("Open the name duel again before choosing.");
    const { data, error } = await supabase.rpc("bm_baby_name_duel_choose", {
      p_duel_id: duelId,
      p_round_number: roundNumber,
      p_name_id: nameId,
    });
    throwIfError(error);
    const duel = parseDuel(data as Json);
    queryClient.setQueryData(sessionKey(uid, rid, duel.id), duel);
    if (duel.status === "active") queryClient.setQueryData(activeKey(uid, rid), duel);
    else queryClient.setQueryData(activeKey(uid, rid), null);
    return duel;
  }

  async function abandon() {
    if (!duelId) return;
    const { data, error } = await supabase.rpc("bm_baby_name_duel_abandon", { p_duel_id: duelId });
    throwIfError(error);
    const duel = parseDuel(data as Json);
    queryClient.setQueryData(sessionKey(uid, rid, duel.id), duel);
    queryClient.setQueryData(activeKey(uid, rid), null);
    return duel;
  }

  return {
    active: activeQuery.data ?? null,
    activeLoading: activeQuery.isLoading,
    activeError: activeQuery.error,
    session: duelQuery.data ?? null,
    sessionLoading: duelQuery.isLoading,
    sessionError: duelQuery.error,
    start,
    choose,
    abandon,
    reload: () => Promise.all([activeQuery.refetch(), duelQuery.refetch()]),
  };
}
