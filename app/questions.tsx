import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { QuestionsScreen } from "~/components/bm/quote";
export default function Screen() {
  return (
    <PrivateGate>
      <QuestionsScreen />
    </PrivateGate>
  );
}
