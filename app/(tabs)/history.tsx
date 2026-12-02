import React from "react";
import { DiaryScreen } from "~/components/bm/diary";
import { PrivateGate } from "~/components/bm/gate";
export default function Screen() {
  return (
    <PrivateGate>
      <DiaryScreen />
    </PrivateGate>
  );
}
