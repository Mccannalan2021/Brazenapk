import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { VoiceLabsScreen } from "~/components/bm/voice-labs";
export default function Screen() {
  return <PrivateGate><VoiceLabsScreen /></PrivateGate>;
}
