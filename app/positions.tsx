import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { PositionsScreen } from "~/components/bm/positions";
export default function Screen() {
  return (
    <PrivateGate>
      <PositionsScreen />
    </PrivateGate>
  );
}
