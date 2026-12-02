import React from "react";
import { Redirect } from "expo-router";
import { R } from "~/lib/bm/routes";
// Us now lives in its own tab (route /settings); older links land there.
export default function Screen() {
  return <Redirect href={R.settings} />;
}
