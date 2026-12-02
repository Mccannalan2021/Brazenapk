import React from "react";
import { BackupsScreen } from "~/components/bm/backups";
import { PrivateGate } from "~/components/bm/gate";
export default function Screen() {
  return (
    <PrivateGate>
      <BackupsScreen />
    </PrivateGate>
  );
}
