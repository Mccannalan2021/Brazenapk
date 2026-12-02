import React from "react";
import { router } from "expo-router";
import { Action, Heading, Page } from "~/components/bm/ui";
import { R } from "~/lib/bm/routes";
export default function Missing() {
  return (
    <Page>
      <Heading title="Wrong room, darling." />
      <Action label="Take me home" onPress={() => router.replace(R.root)} />
    </Page>
  );
}
