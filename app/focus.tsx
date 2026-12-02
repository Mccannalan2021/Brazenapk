import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { FocusScreen } from "~/components/bm/demands";
export default function Screen() {
  return (
    <PrivateGate>
      <FocusScreen />
    </PrivateGate>
  );
}
