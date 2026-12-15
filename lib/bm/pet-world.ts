export const worldEnabled = process.env.EXPO_PUBLIC_PET_WORLD !== "off";
export const sharedWorld =
  worldEnabled &&
  process.env.EXPO_PUBLIC_PET_WORLD !== "practice" &&
  process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") ===
    "https://ponctxvihhgtkxeyczcu.supabase.co";
export const rooms = [
  ["Living room", "🛋️", "Stroke", "Cuddle", "Affectionate", "Affection"],
  ["Kitchen", "🥣", "Mix dough", "Bake biscuits", "Curious", "Happiness"],
  ["Bedroom", "🛏️", "Tell a story", "Tuck in", "Sleepy", "Energy"],
  ["Bathroom", "🛁", "Run a bath", "Brush fur", "Playful", "Cleanliness"],
  ["Garden", "🪴", "Plant seeds", "Water sprouts", "Adventurous", "Happiness"],
  ["Playground", "🛝", "Throw ball", "Catch ball", "Mischievous", "Happiness"],
  ["Training room", "🎪", "Show a trick", "High five", "Dramatic", "Intelligence"],
  ["Adventure portal", "🔮", "Spot tracks", "Follow tracks", "Curious", "Intelligence"],
  ["Boutique", "🪞", "Pick a bow", "Strike a pose", "Shy", "Affection"],
  ["Memory room", "🖼️", "Open album", "Snuggle", "Affectionate", "Affection"],
];
export const decor = [
  "Velvet cushion 🛋️",
  "Reading lamp 🕯️",
  "Moon moth 🦋",
  "Rose arch 🌹",
  "Crystal chandelier 💎",
  "Star mobile 🌠",
  "Phoenix plush 🐦‍🔥",
  "Sanctuary fountain ⛲",
];
export const levels = [1, 1, 5, 10, 15, 20, 30, 50];
export const quests = [
  "Tell each other one small thing you appreciated today.",
  "Walk together and choose a name for a landmark.",
  "Recreate a moment from your favorite date.",
  "Make a snack together. One prepares, one plates.",
  "Trade a small surprise you can make in five minutes.",
  "Each teach the other a silly dance move.",
  "Ask what brought joy today, what felt hard and what would help tomorrow.",
  "Spend ten quiet minutes together without screens.",
  "Pick a song each and explain why it reminds you of us.",
  "Take turns drawing our pet with your eyes closed.",
  "Plan a free date together for next week.",
  "Tell a bedtime story one sentence at a time.",
];
export const quick = [
  "Treat Toss",
  "Hide and Seek",
  "Paw Match",
  "Bubble Pop",
  "Zoomies",
  "Dig for Treasure",
  "Dress-Up Dash",
  "Sleepy Stars",
];
// Stable indices are shared with the backend. Each pair of turns is a handoff.
export const games = [
  ["Bubble Bath", "Blow a bubble", "Pop its twin", "🫧 🔵 🟡 🟣"],
  ["Kitchen Chaos", "Read the recipe", "Add the ingredient", "🥕 🍎 🍋 🍓"],
  ["Treasure Trouble", "Mark the map", "Move toward the marker", "⬆️ ➡️ ⬇️ ⬅️"],
  ["Perfect Catch", "Aim the throw", "Place the basket", "① ② ③ ④"],
  ["Puzzle Partners", "Place this piece", "Find its other half", "◢ ◣ ◤ ◥"],
  ["Musical Paws", "Play the note", "Echo one note higher", "Do Re Mi Fa"],
  ["Balloon Buddies", "Tap the balloon", "Bounce it one spot right", "🎈 🎀 🎊 🎁"],
  ["Maze Mates", "Pick the passage", "Open the opposite gate", "North East South West"],
  ["Double Trouble", "Flip the switch", "Flip its diagonal partner", "↖ ↗ ↙ ↘"],
  ["Rescue the Toys", "Find the toy", "Carry it home", "🧸 🪀 🪁 🪆"],
  ["Garden Grow", "Plant the seed", "Harvest the crop", "🌽 🥕 🍅 🥬"],
  ["Pet Café", "Take the order", "Serve the dish", "🥐 🍰 🍪 🥞"],
  ["Island Explorers", "Read the compass", "Sail one turn clockwise", "N E S W"],
  ["Build a Playground", "Collect materials", "Fit the matching part", "🪵 🧱 🪨 🪢"],
  ["Dreamland", "Trace a constellation", "Find the opposite star", "✦ ✧ ✴ ✵"],
  ["Pet Olympics", "Start the relay", "Pass the baton to the next lane", "① ② ③ ④"],
];
export type Round = { picks?: number[]; game: number; step: number; seed: number; turn: string };
export function puzzle({ game, step, seed, picks = [] }: Round) {
  const options = games[game][3].split(" ");
  const pair = Math.floor(step / 2);
  const free = step % 2 === 0 && [0, 3, 9, 10, 13].includes(game);
  const clue =
    step % 2 && picks[pair] !== undefined
      ? picks[pair]
      : (seed + pair * 3 + Math.floor(seed / (pair + 1))) % 4;
  const offset = [0, 0, 0, 0, 3, 1, 1, 2, 3, 0, 0, 0, 1, 0, 2, 1][game];
  const answer = step % 2 === 0 ? clue : offset === 3 ? 3 - clue : (clue + offset) % 4;
  return {
    free,
    options,
    clue,
    answer,
    prompt: games[game][1 + (step % 2)],
    length: game < 10 ? 8 : 24,
  };
}
export const lands = [
  [
    "Whispering Woods",
    "A branch taps out a message",
    "A fox needs a guide",
    "Fireflies spell your names",
    "A fallen log blocks the trail",
    "The oldest oak offers an acorn",
    "🍂",
  ],
  [
    "Moonlit Garden",
    "A rose hums in the dark",
    "A moth carries a letter",
    "Raindrops reveal a path",
    "The fountain runs backward",
    "A silver bud finally opens",
    "🌙",
  ],
  [
    "Crystal Caverns",
    "A tiny echo calls for help",
    "A crystal splits the light",
    "An underground lake glows",
    "Two tunnels start to sing",
    "A geode cracks open",
    "💎",
  ],
  [
    "Comet Harbor",
    "A boat drifts in without a sail",
    "Stars fall into the nets",
    "The lighthouse goes dark",
    "A whale draws a map",
    "A comet leads you home",
    "☄️",
  ],
  [
    "Enchanted Carnival",
    "A ticket floats by",
    "The carousel wakes up",
    "A juggler loses a star",
    "Mirrors show a hidden tent",
    "The parade needs a leader",
    "🎠",
  ],
  [
    "Starlight Library",
    "A book sneezes",
    "Ink footprints cross the floor",
    "A page escapes",
    "The shelves trade places",
    "A story chooses you",
    "📖",
  ],
  [
    "Dream Island",
    "A cloud becomes a raft",
    "The beach begins to float",
    "A sleepy dragon stirs",
    "Dreams rain from the sky",
    "Dawn leaves a feather",
    "🪶",
  ],
  [
    "The Forgotten Kingdom",
    "Vines cover a gate",
    "A bell rings below the city",
    "A crown rolls past",
    "Stone birds come alive",
    "The castle remembers your names",
    "👑",
  ],
];
export const invites = [
  "Come play with us",
  "Help me finish this",
  "Look what I found",
  "A surprise for you 🎁",
  "Meet me in the garden",
  "Let's tuck our pet in",
  "Start a date-night challenge",
];
export type World = {
  saved?: Record<number, Round>;
  path?: number;
  trail?: string;
  done?: Record<string, boolean>;
  revision: number;
  xp: number;
  daily: number;
  counts?: Record<number, number>;
  pending?: Record<string, string>;
  round?: Round;
  wins?: Record<number, number>;
  wall?: Record<number, number>;
  side?: Record<number, number>;
  rooms?: Record<number, number>;
  chapter?: number;
  history?: string[];
  invite?: { from: string; id: number };
  day?: string;
};

export const paths = [
  ["Follow the fox", "Climb the oldest oak"],
  ["Sing to the roses", "Light a lantern"],
  ["Follow the echoes", "Reflect the light"],
  ["Take the helm", "Signal from shore"],
  ["Join the parade", "Try a magic trick"],
  ["Read a spell", "Draw a new ending"],
  ["Ride a cloud", "Wake the dragon"],
  ["Ring the bell", "Open the gate"],
];

export const campaigns = [
  ["Seedling bed", "Greenhouse", "Orchard", "Harvest festival"],
  ["Morning rush", "Garden brunch", "Tea service", "Midnight feast"],
  ["Tide pools", "Rope bridge", "Volcano", "Treasure cove"],
  ["Swings", "Slide", "Treehouse", "Zip line"],
  ["Star gate", "Cloud maze", "Dream tower", "Sunrise"],
  ["Sprint", "Hurdles", "Swimming", "Relay final"],
];
export const sharedRewards = [
  "Golden watering can",
  "Strawberry apron",
  "Coral crown",
  "Treehouse lantern",
  "Dream wings",
  "Medal collar",
];
