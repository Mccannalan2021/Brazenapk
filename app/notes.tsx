import React from "react";
import { LoveNotesScreen } from "~/components/bm/love-notes";
import { PrivateGate } from "~/components/bm/gate";
export default function Screen() {
  return (
    <PrivateGate>
      <LoveNotesScreen />
    </PrivateGate>
  );
}
