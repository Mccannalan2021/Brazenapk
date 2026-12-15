import { PrivateGate } from "~/components/bm/gate";
import { PetWorldScreen } from "~/components/bm/pet-world";
export default function Screen() {
  return (
    <PrivateGate>
      <PetWorldScreen />
    </PrivateGate>
  );
}
