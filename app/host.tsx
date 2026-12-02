import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { HostScreen } from "~/components/bm/host";
export default function Screen() {
  return (
    <PrivateGate>
      <HostScreen />
    </PrivateGate>
  );
}
