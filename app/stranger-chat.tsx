import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { StrangerChatScreen } from "~/components/bm/stranger-chat";
export default function Screen() {
  return (
    <PrivateGate>
      <StrangerChatScreen />
    </PrivateGate>
  );
}
