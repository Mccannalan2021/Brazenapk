import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { ContraceptionScreen } from "~/components/bm/contraception";
export default function Screen() {
  return (
    <PrivateGate>
      <ContraceptionScreen />
    </PrivateGate>
  );
}
