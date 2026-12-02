import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { CircleChatScreen } from "~/components/bm/circle-chat";
export default function Screen() {
  return (
    <PrivateGate>
      <CircleChatScreen />
    </PrivateGate>
  );
}
