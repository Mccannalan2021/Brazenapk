import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";

/** Experiences live in the Diary now; old links (e.g. "/journal?add=1") land there. */
export default function Screen() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  return (
    <PrivateGate>
      <Redirect href={to(R.history, { section: "experiences", ...(add ? { add } : {}) })} />
    </PrivateGate>
  );
}
