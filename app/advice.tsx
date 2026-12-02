import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AdviceScreen } from "~/components/bm/advice";
export default function Screen() {
  return (
    <PrivateGate>
      <AdviceScreen />
    </PrivateGate>
  );
}
