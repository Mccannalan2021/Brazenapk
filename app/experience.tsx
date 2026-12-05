import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { CoupleExperienceScreen } from "~/components/bm/couple-experience";
export default function Screen() {
  return <PrivateGate><CoupleExperienceScreen /></PrivateGate>;
}
