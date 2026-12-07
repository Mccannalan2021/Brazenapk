import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AppCentre } from "~/components/bm/app-centre";
export default function Screen() {
  return <PrivateGate><AppCentre /></PrivateGate>;
}
