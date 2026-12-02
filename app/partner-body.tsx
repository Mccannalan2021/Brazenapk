import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { BodyScreen } from "~/components/bm/body";
export default function Screen() {
  return (
    <PrivateGate>
      <BodyScreen variant="partner" />
    </PrivateGate>
  );
}
