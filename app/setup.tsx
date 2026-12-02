import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { SetupScreen } from "~/components/bm/setup";

export default function Setup() {
  return (
    <PrivateGate mode="setup">
      <SetupScreen />
    </PrivateGate>
  );
}
