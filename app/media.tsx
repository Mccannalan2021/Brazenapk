import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { BodyMediaScreen } from "~/components/bm/media";
export default function Screen() {
  return (
    <PrivateGate>
      <BodyMediaScreen />
    </PrivateGate>
  );
}
