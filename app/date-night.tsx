import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { DateNightScreen } from "~/components/bm/date-night";

export default function Screen() {
  return (
    <PrivateGate>
      <DateNightScreen />
    </PrivateGate>
  );
}
