import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AIConnectionsScreen } from "~/components/bm/ai-connections";

export default function Screen() {
  return (
    <PrivateGate>
      <AIConnectionsScreen />
    </PrivateGate>
  );
}
