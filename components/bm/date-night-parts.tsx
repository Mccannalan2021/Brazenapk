import { useState } from "react";
import type { useDesire } from "~/lib/bm/desire";
import { buzz } from "~/lib/bm/haptics";
import { type Pick, type PieceKey, draw } from "~/lib/bm/date-night";

/** Everything both views share: who you are, both desire maps, and every piece's pool. */
export type DateNightCtx = {
  uid: string;
  rid: string;
  role: "husband" | "wife";
  his: string;
  her: string;
  partnerName: string;
  partnerId: string;
  pools: Record<PieceKey, Pick[]>;
  desire: ReturnType<typeof useDesire>;
  /** "Her outfit" → "Wife’s outfit", in your titles. */
  label: (k: PieceKey) => string;
};

/** A short shuffle through the pool before a pick lands. */
export function useReel() {
  const [spinning, setSpinning] = useState<PieceKey | null>(null);
  const [reel, setReel] = useState("");
  async function roll(piece: PieceKey, pool: Pick[], land: () => Promise<void>) {
    setSpinning(piece);
    try {
      await new Promise<void>((done) => {
        let n = 0;
        const t = setInterval(() => {
          setReel(draw(pool)?.t ?? "");
          if (++n >= 12) {
            clearInterval(t);
            done();
          }
        }, 75);
      });
      await land();
      buzz("success");
    } finally {
      setSpinning(null);
    }
  }
  return { spinning, reel, roll };
}

