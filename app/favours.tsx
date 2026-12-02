import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { FavoursScreen } from "~/components/bm/favours";
export default function Screen() {
  return (
    <PrivateGate>
      <FavoursScreen />
    </PrivateGate>
  );
}
