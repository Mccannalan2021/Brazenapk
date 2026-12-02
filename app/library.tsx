import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { LibraryScreen } from "~/components/bm/library";

export default function Screen() {
  return (
    <PrivateGate>
      <LibraryScreen />
    </PrivateGate>
  );
}
