import React from "react";
import { BabyNamesTab } from "~/components/bm/baby-names";
import { PrivateGate } from "~/components/bm/gate";
import { Heading, Page } from "~/components/bm/ui";

export default function BabyNamesScreen() {
  return (
    <PrivateGate>
      <Page>
        <Heading title="Baby names" />
        <BabyNamesTab />
      </Page>
    </PrivateGate>
  );
}
