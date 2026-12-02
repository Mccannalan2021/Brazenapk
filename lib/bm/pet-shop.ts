import { supabase } from "./client";
import { type Note, insertNote, notesOfType } from "./notes";
import type { IconName } from "~/lib/icons/LucideIcon";

/**
 * Pet wardrobe. She spends Pet Tokens (earned from her locked reminders) on outfits, smokes,
 * toys and animals for her pet to ride.
 * - Purchases are her own pet-purchase records {type:"pet-purchase", version:1, item, cost}
 *   (author-only).
 * - What it's wearing lives on bm_pets (`look`, saved through bm_pet_save).
 * Starter items cost 0 so she can dress it up straight away.
 */
export type Slot = "head" | "face" | "mouth" | "outfit" | "hand" | "ride";
export const SLOTS: { key: Slot; label: string; icon: IconName }[] = [
  { key: "head", label: "Hats", icon: "Crown" },
  { key: "face", label: "Eyewear", icon: "Glasses" },
  { key: "mouth", label: "Smokes & snacks", icon: "Cigarette" },
  { key: "outfit", label: "Outfits", icon: "Shirt" },
  { key: "hand", label: "Holding", icon: "Wine" },
  { key: "ride", label: "Rides", icon: "Rabbit" },
];
export type ShopItem = { key: string; slot: Slot; label: string; emoji: string; cost: number };
const item = (slot: Slot, key: string, label: string, emoji: string, cost: number): ShopItem => ({
  key,
  slot,
  label,
  emoji,
  cost,
});
export const SHOP: ShopItem[] = [
  item("head", "bow", "Pink bow", "🎀", 0),
  item("head", "tophat", "Top hat", "🎩", 40),
  item("head", "crown", "Crown", "👑", 150),
  item("head", "cap", "Ball cap", "🧢", 20),
  item("head", "sunhat", "Sun hat", "👒", 30),
  item("head", "grad", "Mortarboard", "🎓", 45),
  item("head", "helmet", "Army helmet", "🪖", 60),
  item("head", "flower", "Hair flower", "🌺", 15),
  item("face", "shades", "Sunglasses", "🕶️", 0),
  item("face", "specs", "Reading glasses", "👓", 15),
  item("face", "goggles", "Goggles", "🥽", 35),
  item("face", "mask", "Party mask", "🎭", 50),
  item("mouth", "cigarette", "Cigarette", "🚬", 0),
  item("mouth", "lollipop", "Lollipop", "🍭", 10),
  item("mouth", "rose", "Rose in its teeth", "🌹", 25),
  item("mouth", "bone", "Chew bone", "🦴", 10),
  item("mouth", "pacifier", "Dummy", "🍼", 20),
  item("outfit", "dress", "Little dress", "👗", 60),
  item("outfit", "bikini", "Bikini", "👙", 70),
  item("outfit", "swimsuit", "Swimsuit", "🩱", 50),
  item("outfit", "tie", "Shirt & tie", "👔", 45),
  item("outfit", "coat", "Fur coat", "🧥", 90),
  item("outfit", "kimono", "Kimono", "👘", 80),
  item("outfit", "chains", "Chains", "⛓️", 75),
  item("outfit", "pearls", "Pearls", "📿", 55),
  item("hand", "martini", "Martini", "🍸", 25),
  item("hand", "wine", "Red wine", "🍷", 25),
  item("hand", "champagne", "Champagne", "🍾", 60),
  item("hand", "balloon", "Balloon", "🎈", 10),
  item("hand", "cash", "Bag of cash", "💰", 120),
  item("hand", "whip", "Riding crop", "🪄", 40),
  item("hand", "heart", "Love heart", "💖", 15),
  item("ride", "pony", "Pony", "🐎", 0),
  item("ride", "unicorn", "Unicorn", "🦄", 120),
  item("ride", "pig", "Pig", "🐖", 30),
  item("ride", "cow", "Cow", "🐄", 40),
  item("ride", "camel", "Camel", "🐫", 60),
  item("ride", "zebra", "Zebra", "🦓", 70),
  item("ride", "elephant", "Elephant", "🐘", 110),
  item("ride", "giraffe", "Giraffe", "🦒", 100),
  item("ride", "bison", "Bison", "🦬", 90),
  item("ride", "deer", "Stag", "🦌", 80),
  item("ride", "turtle", "Turtle", "🐢", 35),
  item("ride", "croc", "Crocodile", "🐊", 130),
  item("ride", "shark", "Shark", "🦈", 160),
  item("ride", "whale", "Whale", "🐋", 200),
  item("ride", "trex", "T. rex", "🦖", 250),
  item("ride", "dragon", "Dragon", "🐉", 300),
];
export const shopItem = (key: string | undefined) => SHOP.find((i) => i.key === key);
export const PET_EMOJI: Record<string, string> = {
  kitten: "🐱",
  puppy: "🐶",
  bunny: "🐰",
  bird: "🐦",
};

export type Look = Partial<Record<Slot, string>>;
/** The look stored on bm_pets ({slot: item}), keeping only real shop items. */
export function lookFromServer(raw: Record<string, string> | undefined): Look {
  const look: Look = {};
  for (const [slot, key] of Object.entries(raw ?? {})) {
    const it = shopItem(key);
    if (it && it.slot === slot) look[it.slot] = it.key;
  }
  return look;
}
/** She dresses the pet through bm_pet_save (only owned items are accepted). */
export async function saveLook(look: Look) {
  const value: Record<string, string> = {};
  for (const s of SLOTS) if (look[s.key]) value[s.key] = look[s.key]!;
  const r = await supabase.rpc("bm_pet_save", { look: value });
  if (r.error) throw new Error(r.error.message);
}

type Purchase = { item: string; cost: number };
function parsePurchase(x: Record<string, unknown>): Purchase | null {
  const it = shopItem(typeof x.item === "string" ? x.item : undefined);
  const cost = typeof x.cost === "number" && x.cost >= 0 ? Math.trunc(x.cost) : null;
  return it && cost !== null ? { item: it.key, cost } : null;
}

/** Her wallet (`tokens`: her Pet Tokens balance) and wardrobe, from her own purchases. */
export function petWallet(notes: Note[], wifeId: string | undefined, tokens: number) {
  const bought = notesOfType(notes, "pet-purchase", parsePurchase).filter(
    (p) => !!wifeId && p.note.author_id === wifeId,
  );
  const owned = new Set(SHOP.filter((i) => i.cost === 0).map((i) => i.key));
  let spent = 0;
  for (const p of bought) {
    if (owned.has(p.data.item)) continue;
    owned.add(p.data.item);
    spent += p.data.cost;
  }
  return { spent, coins: Math.max(0, tokens), owned };
}

/** Buy one item with Pet Tokens. The note id is a stable request id, so retries never double-buy. */
export async function buyItem(
  rid: string,
  me: string,
  requestId: string,
  it: ShopItem,
  coins: number,
) {
  if (it.cost > coins)
    throw new Error("Not enough Pet Tokens yet — she earns them from her locked reminders.");
  try {
    await insertNote(rid, me, requestId, "Pet wardrobe", {
      type: "pet-purchase",
      version: 1,
      item: it.key,
      cost: it.cost,
    });
  } catch (e) {
    // The server's refusal still speaks of paw coins; they are Pet Tokens now.
    if (/paw coins/i.test(e instanceof Error ? e.message : ""))
      throw new Error("Not enough Pet Tokens yet — she earns them from her locked reminders.");
    throw e;
  }
}
