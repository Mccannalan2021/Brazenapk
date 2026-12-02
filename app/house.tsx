import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { HouseScreen } from "~/components/bm/house";
export default function Screen() {
  return (
    <PrivateGate>
      <HouseScreen />
    </PrivateGate>
  );
}
