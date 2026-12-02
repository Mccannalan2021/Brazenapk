import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";

/** The shared calendar lives in the Diary now; old links (e.g. "/calendar?add=today") land there. */
export default function Screen() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  return (
    <PrivateGate>
      <Redirect href={to(R.history, { section: "calendar", ...(add ? { add } : {}) })} />
    </PrivateGate>
  );
}
