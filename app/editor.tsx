import React from "react";
import { EditorScreen } from "~/components/bm/editor";
import { PrivateGate } from "~/components/bm/gate";
export default function Editor() {
  return (
    <PrivateGate>
      <EditorScreen />
    </PrivateGate>
  );
}
