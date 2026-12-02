import { authStorage } from "./storage";
import type { BabyDue, BabyName, Gender, NameStone } from "./baby-names";
import rankedData from "./baby-names-ranked.json";

export type CuratedNameEntry = {
  name: string;
  gender: Gender;
  origin: string;
  meaning: string;
  pronunciation?: string;
};

/** Notes in our own words based on the references in docs/features.md. */
const rows: [name: string, gender: Gender, origin: string, meaning: string, pronunciation?: string][] = [
  ["Diane", "girl", "French, from Latin", "French form of Diana, an ancient Roman name whose exact meaning is uncertain.", "dye-AN (English)"],
  ["Diana", "girl", "Latin", "Name of the Roman goddess Diana. The name's exact meaning is uncertain."],
  ["Dianne", "girl", "From Latin via Diana", "A spelling variant of Diane and Diana, from the ancient Roman name."],
  ["Alice", "girl", "Old French, from Germanic", "From Aliz, an Old French name with a Germanic root meaning noble."],
  ["Aisha", "girl", "Arabic", "From the Arabic name ʿĀʾishah, meaning alive or living."],
  ["Anne", "girl", "French and English, from Hebrew", "Form of Anna, ultimately from Hannah, whose Hebrew root means favour or grace."],
  ["Astrid", "girl", "Old Norse", "From Ástríðr, an Old Norse name combining words for a god and beauty."],
  ["Aurora", "girl", "Latin", "The Latin word for dawn."],
  ["Claire", "girl", "French, from Latin", "French form of Clara, from the Latin word for clear or bright."],
  ["Clara", "girl", "Latin", "From clarus, a Latin word meaning clear, bright, or renowned."],
  ["Emma", "girl", "Germanic", "A form of Erma, from a Germanic name element meaning whole or universal."],
  ["Fatima", "girl", "Arabic and Portuguese usage", "The Arabic name Fāṭimah is associated with weaning. The Portuguese form also refers to the town of Fátima."],
  ["Grace", "girl", "English, from Latin", "From the English word grace, which comes from Latin gratia."],
  ["Leila", "girl", "Arabic and Persian usage", "A form associated with the word for night."],
  ["Naomi", "girl", "Hebrew", "The Hebrew name is associated with pleasantness or delight."],
  ["Niamh", "girl", "Irish", "From an Old Irish word for sheen or brilliance.", "NEEV"],
  ["Nora", "girl", "Several origins", "A short form of Eleonora or related names, among other origins."],
  ["Rose", "girl", "English and French, from Latin", "A form of Rosa, associated with the rose flower."],
  ["Ruth", "girl", "Hebrew", "The Hebrew name's meaning is uncertain. Friendship is one proposed interpretation."],
  ["Sarah", "girl", "Hebrew", "From a Hebrew word for princess or lady."],
  ["Sophie", "girl", "French and German, from Greek", "A form of Sophia, from the Greek word for wisdom."],
  ["Aaron", "boy", "Hebrew biblical name", "An English spelling of the biblical name Aharon. Its original meaning is uncertain."],
  ["Alexander", "boy", "Greek, via Latin", "From Alexandros, which combines Greek words for defending and man."],
  ["Amir", "boy", "Arabic", "One common form of Amir comes from an Arabic word for prince or commander."],
  ["Arthur", "boy", "Likely Celtic", "An English form of Artur. A connection to the Old Irish word for bear is one theory."],
  ["Daniel", "boy", "Hebrew", "From Daniyyel, meaning God is my judge."],
  ["David", "boy", "Hebrew", "From Dawid, probably related to the Hebrew word for beloved."],
  ["Elias", "boy", "Greek and Latin, from Hebrew", "A form of Elijah that came into use through Greek and Latin."],
  ["Finn", "boy", "Irish and Old Norse usage", "The Irish form is associated with fairness or whiteness. The Old Norse name has a separate origin."],
  ["Hugo", "boy", "Germanic", "A short form of names with a Germanic element meaning mind or spirit."],
  ["James", "boy", "English, from Hebrew via Latin", "The English form developed from Jacomus, a form of the name Jacob."],
  ["Leo", "boy", "Latin", "Leo is the Latin word for lion."],
  ["Liam", "boy", "Irish", "A short form of William used in Irish."],
  ["Luca", "boy", "Italian", "Italian form of Lucas."],
  ["Mateo", "boy", "Spanish, from Hebrew via Latin", "The Spanish form of Matthew, ultimately from a Hebrew name meaning gift of God."],
  ["Noah", "boy", "Hebrew", "The Hebrew name is associated with rest or comfort."],
  ["Oscar", "boy", "Irish and English usage", "One Irish interpretation combines the words for deer and friend. There are several proposed origins."],
  ["Robin", "boy", "English", "A medieval short form of Robert."],
  ["Robin", "girl", "English", "A medieval short form of Robert now used for more than one gender."],
  ["Santiago", "boy", "Spanish", "From Santo Iago, meaning Saint James."],
  ["Yusuf", "boy", "Arabic, from Hebrew", "The Arabic form of Joseph."],
];

export const babyNameKey = (n: { name: string; gender: Gender }) =>
  n.gender + ":" + n.name.trim().normalize("NFC").toLowerCase();

const catalog = new Map<string, CuratedNameEntry>(
  rows.map(([name, gender, origin, meaning, pronunciation]) => {
    const entry = { name, gender, origin, meaning, pronunciation };
    return [babyNameKey(entry), entry];
  }),
);

export function lookupCuratedName(name: string, gender: Gender) {
  return catalog.get(babyNameKey({ name, gender })) ?? null;
}

// Established in English usage, including names borrowed from other languages.
// Each spelling and gender corresponds to a public starter record.
export const ENGLISH_STARTER_NAMES: Record<Gender, string[]> = {
  girl: [
    "Ada", "Alice", "Amelia", "Annie", "Arabella", "Aurora", "Ava", "Bella", "Bonnie", "Chloe",
    "Clara", "Clementine", "Cora", "Daisy", "Delilah", "Ellie", "Eloise", "Elsie", "Emma", "Esme",
    "Evie", "Freya", "Gemma", "Grace", "Harper", "Hattie", "Hazel", "Hope", "Imogen",
    "Iris", "Isla", "Ivy", "Jasmine", "Joy", "Lily", "Lottie", "Lucy", "Luna", "Mabel", "Mae",
    "Maisie", "Margot", "Matilda", "Millie", "Molly", "Naomi", "Nora", "Olive", "Olivia", "Ophelia",
    "Pearl", "Phoebe", "Pippa", "Poppy", "Primrose", "Rosalie", "Rosie", "Ruby", "Sadie", "Sienna",
    "Skye", "Sophie", "Stella", "Tessa", "Thea", "Tilly", "Vera", "Violet", "Willow", "Winnie",
    "Wren", "Zoe",
  ],
  boy: [
    "Albie", "Alexander", "Alfie", "Archie", "Arlo", "Arthur", "Asher", "Austin", "Billy", "Bobby",
    "Caleb", "Casper", "Charlie", "Declan", "Dexter", "Eli", "Elijah", "Ellis", "Emmett", "Ethan",
    "Evan", "Ezra", "Felix", "Finley", "Finn", "Frankie", "Freddie", "Gabriel", "George", "Gus",
    "Harvey", "Henry", "Hugo", "Isaac", "Jack", "Jasper", "Jonah", "Jude", "Kit", "Leo", "Leon",
    "Levi", "Liam", "Louie", "Lucas", "Mason", "Max", "Micah", "Milo", "Monty", "Nate", "Noah",
    "Noel", "Oliver", "Ollie", "Oscar", "Otis", "Patrick", "Reggie", "Rory", "Rowan", "Rupert",
    "Samuel", "Sebastian", "Silas", "Stanley", "Teddy", "Theo", "Toby", "Tommy", "Wyatt", "Zachary",
  ],
};

export const CLASSIC_NAMES: Record<"all" | Gender, string[]> = {
  all: ["Diane", "James", "Alice", "Henry"],
  girl: ["Diane", "Claire", "Alice", "Grace"],
  boy: ["James", "David", "Henry", "Arthur"],
};

const englishStarterKeys = new Set([
  ...ENGLISH_STARTER_NAMES.girl.map((name) => babyNameKey({ name, gender: "girl" })),
  ...ENGLISH_STARTER_NAMES.boy.map((name) => babyNameKey({ name, gender: "boy" })),
]);

export const isEnglishStarterName = (name: { name: string; gender: Gender }) =>
  englishStarterKeys.has(babyNameKey(name));

type LinkedName = [id: string, origin: string, meaning: string];
type RankedRow = [
  name: string,
  girls: number,
  boys: number,
  girlRecord?: LinkedName | null,
  boyRecord?: LinkedName,
];

/** Public SSA totals and optional links to the app's existing public name records. */
export function rankedNameIdeas(filter: "all" | Gender) {
  return (rankedData as RankedRow[]).flatMap(([name, girls, boys, girlRecord, boyRecord], index) => {
    const gender = filter === "all" ? (girls >= boys ? "girl" : "boy") : filter;
    if (!(gender === "girl" ? girls : boys)) return [];
    const record = gender === "girl" ? girlRecord : boyRecord;
    const curated = lookupCuratedName(name, gender);
    return [{
      id: record?.[0] ?? null,
      name,
      gender,
      origin: curated?.origin ?? record?.[1] ?? "",
      meaning: curated?.meaning ?? record?.[2] ?? "",
      rank: index + 1,
      searchName: name.toLowerCase(),
    }];
  });
}

export function nameSearchKey(text: string) {
  return text.toLowerCase().trim().normalize("NFD").replace(/\p{M}/gu, "");
}

const PYTHAGOREAN_STONES: Record<number, Omit<NameStone, "number" | "master">> = {
  1: { title: "The Pioneer", stone: "Ruby", colour: "Crimson gold", day: "Sunday", planet: "Sun" },
  2: { title: "The Peacemaker", stone: "Moonstone", colour: "Pearl silver", day: "Monday", planet: "Moon" },
  3: { title: "The Storyteller", stone: "Citrine", colour: "Amber gold", day: "Thursday", planet: "Jupiter" },
  4: { title: "The Builder", stone: "Emerald", colour: "Forest green", day: "Saturday", planet: "Uranus" },
  5: { title: "The Explorer", stone: "Aquamarine", colour: "Sea blue", day: "Wednesday", planet: "Mercury" },
  6: { title: "The Nurturer", stone: "Rose Quartz", colour: "Blush rose", day: "Friday", planet: "Venus" },
  7: { title: "The Dreamer", stone: "Amethyst", colour: "Deep violet", day: "Monday", planet: "Neptune" },
  8: { title: "The Steadfast", stone: "Onyx", colour: "Midnight gold", day: "Saturday", planet: "Saturn" },
  9: { title: "The Compassionate", stone: "Opal", colour: "Warm ivory", day: "Tuesday", planet: "Mars" },
  11: { title: "The Illuminator", stone: "Labradorite", colour: "Starlight", day: "Monday", planet: "Moon" },
  22: { title: "The Master Architect", stone: "Diamond", colour: "Champagne", day: "Saturday", planet: "Uranus" },
  33: { title: "The Master Heart", stone: "Sapphire", colour: "Velvet rose", day: "Friday", planet: "Venus" },
};

/** Client-side Pythagorean numerology preview matching the server's NameStone shape. */
export function computeNameStone(name: string): NameStone | null {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, "");
  if (!letters) return null;
  let total = 0;
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i) - 65;
    total += (code % 9) + 1;
  }
  while (total > 9 && total !== 11 && total !== 22 && total !== 33) {
    total = String(total)
      .split("")
      .reduce((acc, ch) => acc + Number(ch), 0);
  }
  const master = total === 11 || total === 22 || total === 33;
  const info = PYTHAGOREAN_STONES[total] ?? PYTHAGOREAN_STONES[9];
  return { number: total, master, ...info };
}

export type EnrichedBabyName = BabyName & {
  curated?: CuratedNameEntry | null;
  origins?: string[];
};

export function enrichBabyName<T extends BabyName>(item: T): T & { curated: CuratedNameEntry | null } {
  const curated = lookupCuratedName(item.name, item.gender);
  return {
    ...item,
    origin: curated?.origin ?? item.origin,
    meaning: curated?.meaning ?? item.meaning,
    numerology: item.numerology ?? computeNameStone(item.name),
    curated,
  };
}

const surnameKey = (uid: string, rid: string) => `bm_bn_surname:${uid}:${rid}`;

export async function getSavedSurname(uid: string, rid: string): Promise<string> {
  if (!uid || !rid) return "";
  return (await authStorage.getItem(surnameKey(uid, rid))) ?? "";
}

export async function saveSurname(uid: string, rid: string, surname: string): Promise<void> {
  if (!uid || !rid) return;
  const clean = surname.trim().slice(0, 40);
  if (!clean) await authStorage.removeItem(surnameKey(uid, rid));
  else await authStorage.setItem(surnameKey(uid, rid), clean);
}

/* ───────────────────────────── Birth month preview for Pregnancy ───────────────────────────── */

const MONTHS: Omit<BabyDue, "due_date">[] = [
  { month: "January", birthstone: "Garnet", also: [], flower: "Carnation", zodiac: "Capricorn / Aquarius", zodiac_symbol: "♑︎" },
  { month: "February", birthstone: "Amethyst", also: [], flower: "Violet", zodiac: "Aquarius / Pisces", zodiac_symbol: "♒︎" },
  { month: "March", birthstone: "Aquamarine", also: ["Bloodstone"], flower: "Daffodil", zodiac: "Pisces / Aries", zodiac_symbol: "♓︎" },
  { month: "April", birthstone: "Diamond", also: [], flower: "Daisy", zodiac: "Aries / Taurus", zodiac_symbol: "♈︎" },
  { month: "May", birthstone: "Emerald", also: [], flower: "Lily of the Valley", zodiac: "Taurus / Gemini", zodiac_symbol: "♉︎" },
  { month: "June", birthstone: "Pearl", also: ["Alexandrite", "Moonstone"], flower: "Rose", zodiac: "Gemini / Cancer", zodiac_symbol: "♊︎" },
  { month: "July", birthstone: "Ruby", also: [], flower: "Larkspur", zodiac: "Cancer / Leo", zodiac_symbol: "♋︎" },
  { month: "August", birthstone: "Peridot", also: ["Spinel"], flower: "Gladiolus", zodiac: "Leo / Virgo", zodiac_symbol: "♌︎" },
  { month: "September", birthstone: "Sapphire", also: [], flower: "Aster", zodiac: "Virgo / Libra", zodiac_symbol: "♍︎" },
  { month: "October", birthstone: "Opal", also: ["Tourmaline"], flower: "Marigold", zodiac: "Libra / Scorpio", zodiac_symbol: "♎︎" },
  { month: "November", birthstone: "Topaz", also: ["Citrine"], flower: "Chrysanthemum", zodiac: "Scorpio / Sagittarius", zodiac_symbol: "♏︎" },
  { month: "December", birthstone: "Turquoise", also: ["Tanzanite", "Zircon"], flower: "Narcissus", zodiac: "Sagittarius / Capricorn", zodiac_symbol: "♐︎" },
];

export function getBirthFacts(dueDate: string): BabyDue | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  const monthIdx = Number(dueDate.slice(5, 7)) - 1;
  const info = MONTHS[monthIdx];
  if (!info) return null;
  return { due_date: dueDate, ...info };
}
