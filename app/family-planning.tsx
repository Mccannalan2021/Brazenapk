import React, { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useFamilyPlanning } from "~/lib/bm/features";
import { R } from "~/lib/bm/routes";
import { PrivateGate } from "~/components/bm/gate";
import { Action, Heading, Hint, Page, Sheet, Skeleton } from "~/components/bm/ui";
import { FamilyPlanningScreen } from "~/components/bm/family-planning";
export default function Screen() {
  return (
    <PrivateGate>
      <Opened />
    </PrivateGate>
  );
}
/**
 * Family planning always opens. Until you've both said yes in Get Pregnant (lib/bm/features.ts)
 * a warning asks first; entering anyway is fine. Checked inside the gate, so a cold start from a
 * link waits for your relationship first.
 */
function Opened() {
  const fp = useFamilyPlanning();
  const [entered, setEntered] = useState(false);
  if (!fp.ready)
    return (
      <Page>
        <Skeleton />
      </Page>
    );
  const allowed = fp.open || entered;
  return (
    <>
      {allowed ? (
        <FamilyPlanningScreen />
      ) : (
        <Page>
          <Heading eyebrow="Us" title="Family planning" />
        </Page>
      )}
      <Sheet
        open={!allowed}
        locked
        onClose={() => setEntered(true)}
        eyebrow="Before you go in"
        title="You haven’t both said yes yet"
      >
        <Hint>
          Family planning is for when you’ve both chosen “I’d like to try for a baby” in Get
          Pregnant, and that hasn’t happened yet. You may enter if you want to — nothing here
          changes your choices or tells your partner anything.
        </Hint>
        <View className="gap-2">
          <Action icon="DoorOpen" label="Enter anyway" onPress={() => setEntered(true)} />
          <Action
            secondary
            icon="Baby"
            label="Open Get Pregnant instead"
            onPress={() => router.replace(R.getPregnant)}
          />
          <Action
            secondary
            label="Not now"
            onPress={() => (router.canGoBack() ? router.back() : router.replace(R.home))}
          />
        </View>
      </Sheet>
    </>
  );
}
