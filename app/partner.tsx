import React from "react";
import { Redirect, router } from "expo-router";
import { useBM } from "~/lib/bm/provider";
import { wifeTitle } from "~/lib/bm/titles";
import { PrivateGate } from "~/components/bm/gate";
import { PartnerCode } from "~/components/bm/setup";
import { Action, Heading, Hint, Page } from "~/components/bm/ui";
import { R } from "~/lib/bm/routes";
export default function Partner() {
  const bm = useBM();
  return (
    <PrivateGate>
      {bm.relationship?.role === "wife" ? (
        <Redirect href={R.home} />
      ) : (
        <Page>
          <Heading
            title={
              bm.relationship?.partner_joined
                ? "She said yes."
                : "Summon your " + wifeTitle(bm.relationship)
            }
            subtitle={
              bm.relationship?.partner_joined
                ? "Your " +
                  wifeTitle(bm.relationship) +
                  " is in. The doors are locked, and it’s just the two of you."
                : "Slip her this code. She signs in to her own account, enters it, and you’re linked."
            }
            icon="Heart"
          />
          {bm.relationship?.partner_joined ? (
            <Hint>
              You each keep your own key. Everything else — the rules, the rewards, the secrets —
              you now share.
            </Hint>
          ) : (
            <PartnerCode />
          )}
          <Action label="Meet Scott" icon="Sparkles" onPress={() => router.push(R.host)} />
        </Page>
      )}
    </PrivateGate>
  );
}
