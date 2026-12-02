import { useQuery } from "@tanstack/react-query";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";
import { pregnancyStatus } from "./pregnancy";

/**
 * Whether you've both said yes in Get Pregnant (bm_pregnancy_status().matched). Family planning
 * always opens; until then it shows a warning first (app/family-planning.tsx).
 */

const key = (uid: string, rid: string) => dataKey(uid, rid, "familyPlanningOpen");

/** `open` once you've both said yes; `ready` once the server has answered. False on any error. */
export function useFamilyPlanning() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const poll = usePoll(60000);
  const q = useQuery({
    queryKey: key(uid, rid),
    enabled: !!uid && !!rid,
    refetchInterval: poll,
    queryFn: async () => {
      try {
        return (await pregnancyStatus(rid)).matched;
      } catch {
        return false;
      }
    },
  });
  return { open: q.data === true, ready: q.data !== undefined || !uid || !rid };
}

/** Re-read after either of you changes your Get Pregnant choice. */
export function rereadFamilyPlanning(uid: string, rid: string) {
  return queryClient.invalidateQueries({ queryKey: key(uid, rid) });
}
