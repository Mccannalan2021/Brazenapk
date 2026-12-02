import React from "react";
import { InboxScreen } from "~/components/bm/inbox";
import { PrivateGate } from "~/components/bm/gate";
export default function Screen() {
  return (
    <PrivateGate>
      <InboxScreen />
    </PrivateGate>
  );
}
