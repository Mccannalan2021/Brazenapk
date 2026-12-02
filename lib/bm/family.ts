import { useQuery } from "@tanstack/react-query";
import { assertResult, supabase } from "./client";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";
import type { Tables } from "../bm-database";

/**
 * Family planning (contract B6, switched couples): her cycle estimates from her own history
 * (`bm_cycle_status`), the cycle days both doors write (`bm_cycle_log`, the Diary too),
 * contraception method cards with one-tap adherence, and pregnancy (trying mode, tests,
 * tracking). Get Pregnant stays exactly as it is.
 */
export type CycleStatus = {
  hasHistory: boolean;
  label: string;
  today: string;
  status: "on_period" | "ovulation_day" | "fertile_window" | "late" | "low_fertility" | "unknown";
  cycleDay: number | null;
  cycleLength: number;
  periodLength: number;
  shortest: number | null;
  longest: number | null;
  irregular: boolean;
  lastStart: string;
  predictedStart: string;
  predictedEnd: string;
  predictedOvulation: string;
  fertileFrom: string;
  fertileTo: string;
  late: boolean;
  trying: boolean;
  cycles: { start: string; periodDays: number; length: number | null; ovulation: string | null }[];
};
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : null);
export function parseCycleStatus(v: unknown): CycleStatus {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    hasHistory: x.has_history === true,
    label: s(x.label),
    today: s(x.today),
    status: (s(x.status) || "unknown") as CycleStatus["status"],
    cycleDay: n(x.cycle_day),
    cycleLength: n(x.cycle_length) ?? 28,
    periodLength: n(x.period_length) ?? 5,
    shortest: n(x.shortest),
    longest: n(x.longest),
    irregular: x.irregular === true,
    lastStart: s(x.last_start),
    predictedStart: s(x.predicted_start),
    predictedEnd: s(x.predicted_end),
    predictedOvulation: s(x.predicted_ovulation),
    fertileFrom: s(x.fertile_from),
    fertileTo: s(x.fertile_to),
    late: x.late === true,
    trying: x.trying === true,
    cycles: (Array.isArray(x.cycles) ? x.cycles : []).map((c) => {
      const y = c as Record<string, unknown>;
      return { start: s(y.start), periodDays: n(y.period_days) ?? 1, length: n(y.length), ovulation: s(y.ovulation) || null };
    }),
  };
}
export const STATUS_LABEL: Record<CycleStatus["status"], string> = {
  on_period: "On her period",
  ovulation_day: "Ovulation day",
  fertile_window: "Fertile window",
  late: "Period late",
  low_fertility: "Low fertility",
  unknown: "Not enough logged yet",
};

export type FamilyData = {
  status: CycleStatus;
  days: Tables<"bm_cycle_days">[];
  methods: Tables<"bm_contraception_methods">[];
  adherence: Tables<"bm_contraception_adherence">[];
  tests: Tables<"bm_pregnancy_tests">[];
  pregnancies: Tables<"bm_pregnancies">[];
  items: Tables<"bm_pregnancy_items">[];
  trying: boolean;
};

/** Everything the Family planning screen shows, read together (paused on the Baby names tab). */
export function useFamily(active = true) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const key = dataKey(uid, rid, "family");
  const poll = usePoll(30000);
  const q = useQuery({
    queryKey: key,
    enabled: !!uid && !!rid && active,
    refetchInterval: poll,
    queryFn: async (): Promise<FamilyData> => {
      const since = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
      const [status, days, methods, adherence, tests, pregnancies, items, trying] = await Promise.all([
        supabase.rpc("bm_cycle_status", {}),
        supabase.from("bm_cycle_days").select("*").eq("relationship_id", rid).gte("day", since).order("day"),
        supabase.from("bm_contraception_methods").select("*").eq("relationship_id", rid).order("created_at"),
        supabase
          .from("bm_contraception_adherence")
          .select("*")
          .eq("relationship_id", rid)
          .order("day", { ascending: false })
          .limit(200),
        supabase.from("bm_pregnancy_tests").select("*").eq("relationship_id", rid).order("day", { ascending: false }),
        supabase.from("bm_pregnancies").select("*").eq("relationship_id", rid).order("created_at", { ascending: false }),
        supabase.from("bm_pregnancy_items").select("*").eq("relationship_id", rid).order("created_at"),
        supabase.from("bm_trying_mode").select("*").eq("relationship_id", rid).maybeSingle(),
      ]);
      return {
        status: parseCycleStatus(assertResult(status)),
        days: assertResult(days) ?? [],
        methods: assertResult(methods) ?? [],
        adherence: assertResult(adherence) ?? [],
        tests: assertResult(tests) ?? [],
        pregnancies: assertResult(pregnancies) ?? [],
        items: assertResult(items) ?? [],
        trying: !!(assertResult(trying) as { active?: boolean } | null)?.active,
      };
    },
  });
  return { ...q, reload: () => queryClient.invalidateQueries({ queryKey: key }) };
}

/** Throws the server's own words (they're written for people). */
export async function call<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const r = await p;
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const dayIso = (d: Date) =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const addDays = (iso: string, k: number) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + k);
  return dayIso(d);
};
