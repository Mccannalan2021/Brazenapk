import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { PreferencesScreen } from "~/components/bm/settings";
export default function Screen() {
  return (
    <PrivateGate>
      <PreferencesScreen />
    </PrivateGate>
  );
}
