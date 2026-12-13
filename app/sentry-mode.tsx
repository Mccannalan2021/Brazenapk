import React from "react";
import { PrivateGate } from "~/components/bm/gate";
import { SentryScreen } from "~/components/bm/sentry-mode";

export default function Screen() {
  return (
    <PrivateGate>
      <SentryScreen />
    </PrivateGate>
  );
}
