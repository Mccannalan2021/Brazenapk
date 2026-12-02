import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { ApprovalsScreen } from "~/components/bm/approvals";

export default function Screen() {
  return (
    <PrivateGate>
      <ApprovalsScreen />
    </PrivateGate>
  );
}
