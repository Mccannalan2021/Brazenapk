import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { PregnancyScreen } from "~/components/bm/pregnancy";
export default function Screen() {
  return (
    <PrivateGate>
      <PregnancyScreen />
    </PrivateGate>
  );
}
