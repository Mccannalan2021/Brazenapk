import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { ProfileScreen } from "~/components/bm/profile";
export default function Screen() {
  return (
    <PrivateGate>
      <ProfileScreen variant="partner" />
    </PrivateGate>
  );
}
