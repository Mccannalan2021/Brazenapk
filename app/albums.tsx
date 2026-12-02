import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AlbumsScreen } from "~/components/bm/albums";

export default function Screen() {
  return (
    <PrivateGate>
      <AlbumsScreen />
    </PrivateGate>
  );
}
