import React from "react";
import { PrivateGate } from "~/components/bm/gate";

/** Sends everyone to Welcome, relationship setup or the Lair. */
export default function Index() {
  return <PrivateGate mode="entry" />;
}
