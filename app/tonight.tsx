import React from "react";
import { Redirect } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";

/** Tonight was retired; everything it held lives on the Lair under "In the moment". */
export default function Screen() {
  return (
    <PrivateGate>
      <Redirect href={to(R.home, { section: "moment" })} />
    </PrivateGate>
  );
}
