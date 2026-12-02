import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { LiveScreen } from "~/components/bm/live";
export default function Screen() {
  return (
    <PrivateGate>
      <LiveScreen />
    </PrivateGate>
  );
}
