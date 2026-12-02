import React from "react";
import { router } from "expo-router";
import { Heading, Page, Skeleton } from "./ui";
import { PetMenu } from "./pet-menu";
import { useBM } from "~/lib/bm/provider";
import { useHouse } from "~/lib/bm/house";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { usePetIdentity } from "~/lib/bm/pet";

/** /task-menu — the same menu as the pet sheet, on its own page (linked from Good Girl). */
export function TaskMenuScreen() {
  const bm = useBM();
  const { house, loaded: houseLoaded } = useHouse();
  const wife = bm.relationship?.role === "wife";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const pet = usePetIdentity();
  const petName = pet.name || (wife ? "your pet" : "her pet");
  // The menu hides deleted tasks from his house settings, so wait for them.
  if (!houseLoaded)
    return (
      <Page>
        <Skeleton rows={3} />
      </Page>
    );
  return (
    <Page>
      <Heading
        eyebrow={wife ? "From " + his : "For " + her}
        title={wife ? "My task menu" : her + "’s task menu"}
        subtitle={
          wife
            ? "Today’s little tasks and the rewards your points buy."
            : "Her tasks today and the rewards she can earn — review, deliver and set new ones here."
        }
      />
      <PetMenu house={house} petName={petName} go={(href) => router.push(href)} />
    </Page>
  );
}
