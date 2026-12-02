import React from "react";
import { NotifyScreen } from "~/components/bm/notify";
import { PrivateGate } from "~/components/bm/gate";
/** Notify partner: Send (updates and permission asks) and their conversations. */
export default function Screen() {
  return (
    <PrivateGate>
      <NotifyScreen />
    </PrivateGate>
  );
}
