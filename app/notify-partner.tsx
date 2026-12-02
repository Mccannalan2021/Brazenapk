import React from "react";
import { Redirect } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";
/** Old link: Notify partner with the Send sheet up. */
export default function Screen() {
  return (
    <PrivateGate>
      <Redirect href={to(R.alerts, { compose: "1" })} />
    </PrivateGate>
  );
}
