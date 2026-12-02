import React from "react";
import { Redirect } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";

/** Permission is a Send type inside Notify partner (contract B7); old stored links still land. */
export default function Screen() {
  return (
    <PrivateGate>
      <Redirect href={to(R.alerts, { compose: "permission" })} />
    </PrivateGate>
  );
}
