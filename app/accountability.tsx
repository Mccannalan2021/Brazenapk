import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { AccountabilityScreen } from "~/components/bm/accountability";
export default function Screen() { return <PrivateGate><AccountabilityScreen /></PrivateGate>; }
