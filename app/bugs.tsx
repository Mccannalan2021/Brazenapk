import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { BugsScreen } from "~/components/bm/bugs";
export default function Screen() {
  return (
    <PrivateGate>
      <BugsScreen />
    </PrivateGate>
  );
}
