import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { ToyControlScreen } from "~/components/bm/toy-control";
export default function Screen() {
  return (
    <PrivateGate>
      <ToyControlScreen />
    </PrivateGate>
  );
}
