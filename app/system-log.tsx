import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { SystemLogScreen } from "~/components/bm/system-log";
export default function Screen() {
  return (
    <PrivateGate>
      <SystemLogScreen />
    </PrivateGate>
  );
}
