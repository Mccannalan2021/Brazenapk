import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { UpdatesScreen } from "~/components/bm/updates";
export default function Screen() {
  return (
    <PrivateGate>
      <UpdatesScreen />
    </PrivateGate>
  );
}
