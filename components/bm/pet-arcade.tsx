import { buzz } from "~/lib/bm/haptics";
import { useReducedMotion } from "react-native-reanimated";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Action, Card, Choice, Eyebrow, Hint, Text } from "./ui";
import { campaigns, games, quick, puzzle, type Round } from "~/lib/bm/pet-world";
import { authStorage } from "~/lib/bm/storage";

export function Buttons({
  items,
  choose,
  disabled = false,
}: {
  items: string[];
  choose: (i: number) => void;
  disabled?: boolean;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {items.map((item, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => choose(i)}
          className="min-h-12 grow items-center justify-center rounded-2xl border border-tertiary/40 bg-secondary px-3 py-2 active:opacity-60 disabled:opacity-50"
        >
          <Text className="text-secondary-foreground">{item}</Text>
        </Pressable>
      ))}
    </View>
  );
}
// Play the physical part of a turn locally. Only the final choice advances the
// couple's board. Leaving mid-gesture always returns to the same server turn.
function Playfield({ round, submit }: { round: Round; submit: (i: number) => void }) {
  const { game, step, seed } = round;
  const { options, answer, free, clue } = puzzle(round);
  const [progress, change] = useState(0);
  const [beat, tick] = useState(0);
  const [found, mark] = useState<number[]>([]);
  const [hint, say] = useState("");
  const [revealed, reveal] = useState(true);
  const reduced = useReducedMotion();
  const timed = [3, 6, 15].includes(game) && !reduced;
  const memory = [1, 5, 9, 14].includes(game);
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => tick((x) => (x + 1) % 4), 950);
    return () => clearInterval(t);
  }, [timed]);
  useEffect(() => {
    if (!memory || !revealed) return;
    const t = setTimeout(() => reveal(false), 2200);
    return () => clearTimeout(t);
  }, [memory, revealed]);
  const sequence = [(seed + step) % 4, (seed + step * 3 + 1) % 4, answer];
  const lane = step % 2 === 1;
  const target = free ? undefined : answer;
  const help = (message: string) => {
    say(message);
    change(0);
  };
  function choose(i: number) {
    if (timed && beat !== i) {
      say("Wait for the paw to reach that spot.");
      return;
    }
    if (target !== undefined && i !== target) {
      help("Give it another go. Check the clue.");
      return;
    }
    buzz("success");
    submit(i);
  }
  if ([2, 7, 12].includes(game)) {
    const route = [(seed + step) % 4, (seed + step + 1) % 4, answer];
    const arrows = ["↑", "→", "↓", "←"];
    return (
      <>
        <Hint>
          {game === 7 ? "Open the gates" : "Follow the route"} ·{" "}
          {route.map((x, i) => (i < progress ? "✓" : arrows[x])).join("  ")}
        </Hint>
        <View className="gap-2">
          {[[0], [3, 1], [2]].map((row, r) => (
            <View key={r} className="flex-row justify-evenly">
              {row.map((i) => (
                <Pressable
                  accessibilityRole="button"
                  key={i}
                  className="rounded-xl bg-secondary p-4"
                  onPress={() => {
                    if (i !== route[progress]) help("Wrong turn. Back to the start!");
                    else if (progress === 2) choose(i);
                    else change(progress + 1);
                  }}
                >
                  <Text className="text-h3">
                    {arrows[i]} {options[i]}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
        <Hint>{hint}</Hint>
      </>
    );
  }
  if (game === 0 || game === 9) {
    const spots = Array.from({ length: 8 }, (_, i) => (i * 3 + seed + step) % 4);
    return (
      <>
        <Hint>
          {game === 0
            ? "Pop both bubbles of one kind."
            : "Find both copies of one toy before it vanishes."}{" "}
          {hint}
        </Hint>
        <View className="flex-row flex-wrap justify-center gap-2">
          {spots.map((v, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              className="w-[21%] rounded-full bg-secondary py-4 items-center"
              onPress={() => {
                if (found.includes(i)) return;
                if (!found.length) {
                  if (!free && v !== clue) {
                    say("Look for " + options[clue]);
                    return;
                  }
                  mark([i]);
                } else if (spots[found[0]] === v) choose(v);
                else {
                  mark([]);
                  say("Try a matching pair.");
                }
              }}
            >
              <Text className="text-h3">
                {found.includes(i) ? "✓" : game === 9 && !revealed ? "?" : options[v]}
              </Text>
            </Pressable>
          ))}
        </View>
        {game === 9 && <Action secondary label="Peek" onPress={() => reveal(true)} />}
      </>
    );
  }
  if ([4, 8, 13].includes(game)) {
    const pieces = [0, 1, 2, 3].map((i) => (i + seed + step) % 4);
    return (
      <>
        <Hint>
          {game === 13
            ? "Stack three identical blocks."
            : game === 4
              ? "Rotate the piece until it fits."
              : "Turn off all switches except the correct one."}
        </Hint>
        {game === 4 ? (
          <>
            <Text className="text-center text-h2">{options[progress % 4]}</Text>
            <Buttons
              items={["Rotate", "Fit piece"]}
              choose={(i) => (i ? choose(progress % 4) : change(progress + 1))}
            />
          </>
        ) : (
          <Buttons
            items={pieces.map((i) => (found.includes(i) && game === 8 ? "Off" : options[i]))}
            choose={(j) => {
              const i = pieces[j];
              if (game === 8) {
                const next = found.includes(i) ? found.filter((x) => x !== i) : [...found, i];
                mark(next);
                if (next.length === 3) {
                  const last = pieces.find((x) => !next.includes(x))!;
                  if (last !== answer) mark([]);
                  choose(last);
                }
              } else if (found.length && found[0] !== i) mark([i]);
              else if (found.length === 2) choose(i);
              else mark([...found, i]);
            }}
          />
        )}
        <Hint>{game === 13 ? "🧱".repeat(found.length) : hint}</Hint>
      </>
    );
  }
  if (game === 5 || game === 14 || game === 1) {
    const notes = sequence.map((i) => options[i]);
    return (
      <>
        <Hint>
          {game === 1
            ? "Rebuild the recipe"
            : game === 5
              ? "Repeat the melody"
              : "Recall the stars"}{" "}
          · {progress}/3
        </Hint>
        <Text className="text-center text-h3">{revealed ? notes.join("   ") : "·  ·  ·"}</Text>
        <Buttons
          items={options}
          choose={(i) => {
            if (i !== sequence[progress]) {
              help("Start again");
              reveal(true);
            } else if (progress === 2) choose(i);
            else change(progress + 1);
          }}
        />
        <Buttons items={["Show again"]} choose={() => reveal(true)} />
        <Hint>{hint}</Hint>
      </>
    );
  }
  const actions =
    game === 10
      ? lane
        ? ["Water", "Harvest"]
        : ["Dig", "Sow"]
      : game === 11
        ? lane
          ? ["Plate", "Serve"]
          : ["Take order", "Prepare"]
        : [];
  return (
    <>
      {timed && (
        <View className="flex-row">
          {options.map((_, i) => (
            <Text key={i} className="flex-1 text-center text-h3">
              {i === beat ? "🐾" : "·"}
            </Text>
          ))}
        </View>
      )}
      {actions.length > progress ? (
        <Action label={actions[progress]} onPress={() => change(progress + 1)} />
      ) : (
        <Buttons items={options} choose={choose} />
      )}
      <Hint>
        {hint ||
          (timed ? "Tap when the paw reaches your lane." : "Choose a symbol to pass the turn.")}
      </Hint>
    </>
  );
}

export function Relay({
  round,
  waiting,
  move,
}: {
  round: Round;
  waiting: boolean;
  move: (answer: number) => void;
}) {
  const p = puzzle(round);
  const stage = campaigns[round.game - 10]?.[Math.floor(round.step / 6)];

  return (
    <Card glow>
      <Eyebrow>
        {games[round.game][0]} · {round.step + 1}/{p.length}
      </Eyebrow>
      <Text className="text-h4">{waiting ? "Partner’s turn" : p.prompt}</Text>
      {stage && (
        <View className="gap-2">
          <Eyebrow>
            {stage} · Stage {Math.floor(round.step / 6) + 1}/4
          </Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            {Array.from({ length: 12 }, (_, i) => (
              <View key={i} className="w-[22%] items-center rounded-xl bg-secondary py-2">
                <Text className="text-h3">
                  {i < Math.floor(round.step / 2)
                    ? p.options[round.picks?.[i] ?? 0]
                    : i === Math.floor(round.step / 2)
                      ? "🐾"
                      : "·"}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      <Text className="text-center text-h2">{p.free ? "Choose your own" : p.options[p.clue]}</Text>
      {waiting ? (
        <Hint>You can leave and resume when they’ve played.</Hint>
      ) : (
        <Playfield round={round} submit={move} />
      )}
    </Card>
  );
}
const random = (n: number) => Math.floor(Math.random() * n);
const icons = ["🐾", "🦋", "🍓", "🍄", "🌙", "💎"];
const instructions = [
  "Tap the bowl before it moves.",
  "Find the pet behind a door. A number tells you how many squares away it is.",
  "Turn over two matching cards.",
  "Pop bubbles matching the sample.",
  "Dodge the rocks. Tap the clear lane.",
  "Dig for gems. Follow the distance hints.",
  "Pick the accessory matching the outfit.",
  "Light the stars in numerical order.",
];
function shuffle<T>(values: T[]) {
  const a = values.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function Sprint({
  id,
  seconds,
  finish,
}: {
  id: number;
  seconds: number;
  finish: (score: number) => void;
}) {
  const [end] = useState(() => Date.now() + seconds * 1000);
  const [left, time] = useState(seconds);
  const [score, add] = useState(0);
  const [target, aim] = useState(() => random(12));
  const [tiles, setTiles] = useState(() => shuffle([...icons, ...icons]));
  const [shown, show] = useState<number[]>([]);
  const [first, flip] = useState(-1);
  const [hint, say] = useState("");
  const [beat, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      time(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
      tick((x) => x + 1);
    }, 250);
    return () => clearInterval(t);
  }, [end]);
  useEffect(() => {
    if (!left) finish(score);
  }, [left, score, finish]);
  const moving = (target + Math.floor(beat / (seconds === 30 ? 3 : 6))) % 12;
  const order = tiles.map((x, i) => icons.indexOf(x) + (tiles.indexOf(x) === i ? 1 : 7));
  const hats = ["👑", "🎓", "⛑️", "🤠"];
  const match = target % 4;
  const sample =
    id === 3
      ? icons[target % 6]
      : id === 6
        ? ["Royal", "Graduation", "Rescue", "Cowboy"][match]
        : "";
  function tap(i: number) {
    if (!left || shown.includes(i) || i === first) return;
    let hit = i === target;
    if (id === 0) hit = i === moving;
    if (id === 4) hit = i === moving % 3;
    if (id === 3) hit = tiles[i] === sample;
    if (id === 6) hit = i === match;
    if (id === 7) hit = order[i] === shown.length + 1;
    if (id === 2) {
      if (first < 0) {
        flip(i);
        return;
      }
      hit = tiles[first] === tiles[i];
      flip(-1);
    }
    if (!hit) {
      if (id === 1 || id === 5) {
        show([...shown, i]);
        say(
          "Distance · " +
            (Math.abs((i % 3) - (target % 3)) +
              Math.abs(Math.floor(i / 3) - Math.floor(target / 3))),
        );
      } else {
        say(id === 2 ? "You found " + tiles[i] + ". Try another pair." : "Oops! Try again.");
        add((x) => Math.max(0, x - 1));
      }
      return;
    }
    add((x) => x + 1);
    say("Lovely! ✦");
    const next = id === 2 ? [...shown, i, first] : [...shown, i];
    if ((id === 2 || id === 7) && next.length < 12) {
      show(next);
      return;
    }
    show([]);
    aim(random(12));
    setTiles(shuffle(tiles));
  }
  function label(i: number) {
    switch (id) {
      case 0:
        return i === moving ? "🥣" : "·";
      case 1:
        return "🚪";
      case 2:
        return i === first ? tiles[i] : "?";
      case 3:
        return tiles[i];
      case 4:
        return i === moving % 3 ? "🐾" : "🪨";
      case 5:
        return "🌱";
      case 6:
        return hats[i];
      default:
        return "☆ " + order[i];
    }
  }
  return (
    <Card glow>
      <Eyebrow>
        {quick[id]} · {left}s · {score} points
      </Eyebrow>
      <Text className="text-h5">
        {instructions[id]} {sample}
      </Text>
      <View className="flex-row flex-wrap justify-center gap-2">
        {tiles.slice(0, id === 4 ? 3 : id === 6 ? 4 : 12).map((_, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={label(i) + " " + (i + 1)}
            disabled={shown.includes(i)}
            onPress={() => tap(i)}
            className="w-[29%] h-14 rounded-xl bg-secondary items-center justify-center"
          >
            <Text className="text-h4 text-secondary-foreground">
              {shown.includes(i) ? "·" : label(i)}
            </Text>
          </Pressable>
        ))}
      </View>
      <Hint>{hint || "Ready, paws up!"}</Hint>
    </Card>
  );
}
export function Arcade({
  scope,
  start,
  busy,
}: {
  scope: string;
  start?: (i: number) => void;
  busy: boolean;
}) {
  const [group, select] = useState("Quick");
  const [difficulty, set] = useState("Relaxed");
  const [id, play] = useState(-1);
  const [picks, record] = useState<number[]>([]);
  const [step, advance] = useState(0);
  const [seed, roll] = useState(0);
  const [result, report] = useState("");
  const quickMode = group === "Quick";
  const list = quickMode
    ? quick
    : games.map((g) => g[0]).slice(group === "Together" ? 0 : 10, group === "Together" ? 10 : 16);
  function launch(i: number) {
    record([]);
    advance(0);
    roll(random(99999));
    play(i);
    report("");
  }
  function finish(score: number) {
    play(-1);
    report("Score · " + score);
    const key = scope + "." + id + "." + difficulty;
    void authStorage
      .getItem(key)
      .then(async (value) => {
        const best = Math.max(Number(value) || 0, score);
        await authStorage.setItem(key, String(best));
        report("Score · " + score + "   Personal best · " + best);
      })
      .catch(() => report("Score · " + score + " · Device storage unavailable"));
  }
  return (
    <>
      {id < 0 ? (
        <>
          <Choice
            label="Arcade"
            choices={["Quick", "Together", "Campaigns"]}
            value={group}
            onChange={select}
          />
          {quickMode ? (
            <Choice label="Pace" choices={["Relaxed", "Fast"]} value={difficulty} onChange={set} />
          ) : (
            <Hint>
              {start
                ? "Share one board. Each move passes play to your partner."
                : "Practice both roles on this device."}
            </Hint>
          )}
          {!!result && <Text className="text-h5 text-tertiary">{result}</Text>}
          {list.map((name, i) => {
            const index = group === "Campaigns" ? i + 10 : i;
            return (
              <Card key={name}>
                <Text className="text-h5">{name}</Text>
                <Hint>{quickMode ? instructions[i] : games[index].slice(1, 3).join(" → ")}</Hint>
                <Buttons
                  disabled={busy}
                  items={
                    quickMode ? ["Play"] : start ? ["Play together", "Practice"] : ["Practice"]
                  }
                  choose={(option) =>
                    !quickMode && start && option === 0 ? start(index) : launch(index)
                  }
                />
              </Card>
            );
          })}
        </>
      ) : (
        <>
          {quickMode ? (
            <Sprint id={id} seconds={difficulty === "Fast" ? 30 : 60} finish={finish} />
          ) : (
            <Relay
              key={step}
              round={{ game: id, seed, step, turn: "", picks }}
              waiting={false}
              move={(i) => {
                if (step % 2 === 0) record([...picks, i]);
                if (step + 1 === (id < 10 ? 8 : 24)) {
                  report("Practice complete!");
                  play(-1);
                } else advance(step + 1);
              }}
            />
          )}
          <Action secondary label="Leave game" onPress={() => play(-1)} />
        </>
      )}
    </>
  );
}
