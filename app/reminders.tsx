import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { RemindersScreen } from "~/components/bm/reminders";
export default function Screen() {
  return (
    <PrivateGate>
      <RemindersScreen />
    </PrivateGate>
  );
}
