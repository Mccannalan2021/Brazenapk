import { useEffect } from "react";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { setUnreadBadge } from "~/lib/bm/push";

/** Keeps the app icon's badge at the number of unread inbox items. */
export function UnreadBadge() {
  const bm = useBM();
  const d = useData("unread");
  const signedIn = !!bm.session?.user.id;
  const linked = !!bm.relationship;
  const count = !signedIn || (bm.loaded && !linked) ? 0 : d.ready ? d.unread.length : null;
  useEffect(() => {
    if (count !== null) setUnreadBadge(count);
  }, [count]);
  return null;
}
