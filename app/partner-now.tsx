import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { PartnerNowScreen } from "~/components/bm/check-in";
export default function Screen() {
  return (
    <PrivateGate>
      <PartnerNowScreen />
    </PrivateGate>
  );
}
