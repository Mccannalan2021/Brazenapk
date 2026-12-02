import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AccountScreen } from "~/components/bm/settings";
export default function Screen() {
  return (
    <PrivateGate>
      <AccountScreen />
    </PrivateGate>
  );
}
