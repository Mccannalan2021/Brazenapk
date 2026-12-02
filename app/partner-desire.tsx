import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { DesireScreen } from "~/components/bm/desire";
export default function Screen() {
  return (
    <PrivateGate>
      <DesireScreen variant="partner" />
    </PrivateGate>
  );
}
