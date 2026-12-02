import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { PrivateGate } from "~/components/bm/gate";
import { R, to } from "~/lib/bm/routes";

/** The fantasy journal lives in the Diary now; old links (e.g. "/fantasy?tab=recaps") land there. */
export default function Screen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return (
    <PrivateGate>
      <Redirect href={to(R.history, { section: "fantasies", ...(tab ? { tab } : {}) })} />
    </PrivateGate>
  );
}
