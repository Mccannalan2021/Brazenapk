import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { TaskMenuScreen } from "~/components/bm/task-menu";
export default function Screen() {
  return (
    <PrivateGate>
      <TaskMenuScreen />
    </PrivateGate>
  );
}
