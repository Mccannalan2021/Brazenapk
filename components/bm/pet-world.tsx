import { useState } from "react";
import { View } from "react-native";
import { Action, Card, Choice, ErrorBox, Eyebrow, Hint, Loading, Page, Text } from "./ui";
import { PetCard } from "./pet";
import { PetRoom } from "./pet-room";
import { Arcade, Buttons, Relay } from "./pet-arcade";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { useDesire } from "~/lib/bm/desire";
import { usePartnerSeen, ACTIVE_NOW_MS } from "~/lib/bm/presence";
import { wifeTitle, husbandTitle } from "~/lib/bm/titles";
import {
  sharedRewards,
  worldEnabled,
  decor,
  paths,
  games,
  invites,
  lands,
  levels,
  quests,
  rooms,
  sharedWorld,
  type World,
} from "~/lib/bm/pet-world";
import { usePetWorld } from "~/lib/bm/use-pet-world";

function memory(entry: string, trail = "") {
  const [date, event, gain] = entry.split(" ");
  const index = Number(event.replace(/\D/g, ""));
  const title = event.startsWith("game")
    ? games[index][0]
    : event.startsWith("care")
      ? rooms[index][0] + " care"
      : event.startsWith("quest")
        ? quests[index]
        : lands[Math.floor(index / 5)][(index % 5) + 1] +
          " · " +
          paths[Math.floor(index / 5)][Number(trail[index] ?? 0)];
  return date + " · " + title + " · " + gain + " XP";
}
function Scrapbook({ world }: { world: World }) {
  const [page, go] = useState(0);
  const history = world.history ?? [];
  return (
    <>
      <Card>
        <Eyebrow>Shared records</Eyebrow>
        {Object.entries(world.wins ?? {}).map(([id, n]) => (
          <Text key={id}>
            🏅 {games[Number(id)][0]} × {n} {sharedRewards[Number(id) - 10] ?? ""}
          </Text>
        ))}
        <Hint>
          {world.chapter ?? 0} of 40 chapters ·{" "}
          {lands
            .filter((_, i) => (world.chapter ?? 0) >= (i + 1) * 5)
            .map((x) => x[6])
            .join(" ")}
        </Hint>
      </Card>
      <Card>
        <Eyebrow>Our last 100 memories</Eyebrow>
        {!history.length && <Hint>Your first shared adventure will appear here.</Hint>}
        {history.slice(page * 8, page * 8 + 8).map((entry, i) => (
          <Text key={i}>{memory(entry, world.trail)}</Text>
        ))}
        {history.length > 8 && (
          <Buttons
            items={["Newer", "Older"]}
            choose={(i) =>
              go(Math.max(0, Math.min(Math.floor((history.length - 1) / 8), page + (i ? 1 : -1))))
            }
          />
        )}
      </Card>
    </>
  );
}
function PetTools() {
  const desire = useDesire();
  return <PetCard desire={desire} embedded />;
}
export function PetWorldScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "",
    rid = bm.relationship?.relationship_id ?? "";
  return (
    <Page>{!worldEnabled ? <PetTools /> : <WorldView key={uid + rid} uid={uid} rid={rid} />}</Page>
  );
}
function WorldView({ uid, rid }: { uid: string; rid: string }) {
  const { relationship } = useBM();
  const partner =
    relationship?.role === "wife" ? husbandTitle(relationship) : wifeTitle(relationship);
  const status = useData("pet");
  const presence = usePartnerSeen();
  const active = !!presence.seen && Date.now() - presence.seen.valueOf() < ACTIVE_NOW_MS;
  const { world: w, busy, move, error, retry } = usePetWorld(uid, rid);
  const [tab, open] = useState("Home"),
    [room, visit] = useState(0),
    [reroll, roll] = useState(0);
  const [tools, toggle] = useState(false),
    [invite, show] = useState(false),
    [confirm, ask] = useState(false);
  if (!status.ready) return <Loading error={status.error} onRetry={status.retry} />;
  if (!w)
    return (
      <Loading
        error={error}
        onRetry={async () => {
          await retry();
        }}
      />
    );
  const level = 1 + Math.floor(w.xp / 100);
  const pet = status.pet?.pet?.name || "Little one";
  const favorite = Object.entries(w.counts ?? {}).sort((a, b) => b[1] - a[1])[0];
  const current = rooms[room];
  const pending = w.pending ?? {};
  const first = pending["care" + room];
  const care = first && first !== uid ? current[3] : current[2];
  const round = w.round,
    chapter = w.chapter ?? 0,
    land = lands[Math.floor(chapter / 5)];
  const day = Math.floor(Date.now() / 86400000);
  const choices = Array.from({ length: 3 }, (_, i) => (day + reroll * 3 + i) % quests.length);
  const walls = ["Velvet", "Iris", "Honey"];
  const needs = ["Happiness", "Energy", "Cleanliness", "Intelligence", "Affection"];
  const inviteId = w.invite?.id;
  const line = active
    ? "My two favorite humans are here!"
    : first && first !== uid
      ? partner + " started this. Can you help?"
      : favorite
        ? "Can we go back to the " + rooms[Number(favorite[0])][0].toLowerCase() + "?"
        : "Come closer. I saved you a spot!";
  return (
    <>
      <View className="gap-1">
        <Eyebrow>
          {sharedWorld
            ? "Family bond · Level " + level + " · " + w.daily + "/150 today"
            : "Practice · Local play only"}
        </Eyebrow>
        <Text className="text-h2">
          {pet} {favorite ? "· " + rooms[Number(favorite[0])][4] : ""}
        </Text>
        {sharedWorld ? (
          <>
            <View className="h-2 rounded-full bg-muted overflow-hidden">
              <View
                className="h-2 bg-tertiary"
                style={{ width: ((w.xp % 100) + "%") as `${number}%` }}
              />
            </View>
            <Hint>
              {partner} · {active ? "Active recently" : "Play at your own pace"} ·{" "}
              {100 - (w.xp % 100)} XP to next level
            </Hint>
          </>
        ) : (
          <Hint>
            Try games and rooms. Shared turns, bond and memories need the pet world backend.
            Practice care resets on exit.
          </Hint>
        )}
      </View>
      {!!error && <ErrorBox message={error} />}
      {sharedWorld && (
        <>
          <Action
            secondary
            label={invite ? "Close invitations" : "Invite " + partner}
            onPress={() => show(!invite)}
          />
          {invite && (
            <Buttons
              items={invites}
              disabled={busy}
              choose={(i) => {
                move("invite", i);
                show(false);
              }}
            />
          )}
          {inviteId !== undefined && (
            <Card>
              <Hint>
                {w.invite?.from === uid ? "Sent" : partner} · {invites[inviteId]}
              </Hint>
              <Buttons
                items={["Open", "Dismiss"]}
                choose={(i) => {
                  if (!i) {
                    open(inviteId === 0 ? "Games" : inviteId === 6 ? "Explore" : "Home");
                    visit(inviteId === 4 ? 4 : inviteId === 5 ? 2 : 0);
                  } else move("dismiss");
                }}
              />
            </Card>
          )}
          {round && tab !== "Games" && (
            <Action
              label={games[round.game][0] + (round.turn === uid ? " · Your turn" : " · Waiting")}
              onPress={() => open("Games")}
            />
          )}
        </>
      )}
      <Choice
        row
        label="Our Little World"
        value={tab}
        choices={["Home", "Games", "Explore", "Shop", "Memories"]}
        onChange={open}
      />
      {sharedWorld && w.history?.[0] && tab === "Home" && (
        <Hint>Last together · {memory(w.history[0], w.trail)}</Hint>
      )}
      {tab === "Home" && (
        <>
          <Choice
            row
            label="Room"
            value={current[0]}
            choices={rooms.map((x) => x[0])}
            onChange={(x) => visit(rooms.findIndex((r) => r[0] === x))}
          />
          {rooms.map((r, i) =>
            i !== room && pending["care" + i] && pending["care" + i] !== uid ? (
              <Action
                key={i}
                label={partner + " needs help · " + r[0]}
                secondary
                onPress={() => visit(i)}
              />
            ) : null,
          )}
          <Card glow>
            <PetRoom
              room={room}
              wall={w.wall?.[room] ?? 0}
              side={w.side?.[room] ?? 0}
              status={status.pet}
              item={w.rooms?.[room] ?? 0}
              line={line}
              care={care}
              act={() => move("care", room)}
            />
            <Action label={care} disabled={busy} onPress={() => move("care", room)} />
            {first === uid && (
              <Hint>
                {partner} can finish with “{current[3]}”.
              </Hint>
            )}
            <Hint>
              {current[5]} · {w.counts?.[room] ?? 0} visits here
            </Hint>
          </Card>
          <Card>
            <Eyebrow>Care diary</Eyebrow>
            {status.pet && (
              <Text>
                Fullness · {status.pet.fullness}% / Level {status.pet.level}
              </Text>
            )}
            {needs.map((need) => (
              <Text key={need}>
                {need} ·{" "}
                {rooms.reduce((a, x, i) => a + (x[5] === need ? (w.counts?.[i] ?? 0) : 0), 0)}{" "}
                moments
              </Text>
            ))}
            <Action
              secondary
              label={tools ? "Close pet menu" : "Feeding, tasks & wardrobe"}
              onPress={() => toggle(!tools)}
            />
          </Card>
          {tools && <PetTools />}
        </>
      )}
      {tab === "Games" &&
        !round &&
        Object.values(w.saved ?? {}).map((save) => (
          <Action
            key={save.game}
            disabled={busy}
            label={"Resume " + games[save.game][0] + " · " + save.step + " moves"}
            onPress={() => move("start", save.game)}
          />
        ))}
      {tab === "Games" &&
        (round ? (
          <>
            <Relay
              key={round.seed + "-" + round.step}
              round={round}
              waiting={busy || round.turn !== uid}
              move={(i) => move("play", round.game, i)}
            />
            <Hint>Progress saves after each move. You can save and return to this game later.</Hint>
            <Action
              label="Save & switch games"
              disabled={busy}
              onPress={() => {
                ask(false);
                move("pause");
              }}
            />
            {confirm ? (
              <Buttons
                items={["Keep playing", "End for both"]}
                choose={(i) => {
                  if (i) move("stop");
                  ask(false);
                }}
              />
            ) : (
              <Action secondary label="End shared game" onPress={() => ask(true)} />
            )}
          </>
        ) : (
          <Arcade
            scope={"pet." + uid + "." + rid}
            start={sharedWorld ? (i) => move("start", i) : undefined}
            busy={busy}
          />
        ))}
      {tab === "Explore" && (
        <>
          <Card glow>
            <Eyebrow>Adventure map · {chapter}/40</Eyebrow>
            {land ? (
              <>
                <Text className="text-h3">
                  {land[0]} {land[6]}
                </Text>
                <Text>{land[1 + (chapter % 5)]}.</Text>
                <Hint>
                  Chapter {(chapter % 5) + 1} · Tell the next part together. Agree on a path to
                  continue. Different picks reopen the choice.
                </Hint>
                {level < 10 ? (
                  <Hint>Unlock at bond level 10</Hint>
                ) : (
                  <>
                    {w.path !== undefined && (
                      <Text>Proposed · {paths[Math.floor(chapter / 5)][w.path]}</Text>
                    )}
                    {pending["story" + chapter] === uid ? (
                      <Hint>Waiting for {partner}</Hint>
                    ) : (
                      <Buttons
                        disabled={busy}
                        items={paths[Math.floor(chapter / 5)]}
                        choose={(v) => move("story", chapter, v)}
                      />
                    )}
                  </>
                )}
              </>
            ) : (
              <Text>You brought all eight treasures home!</Text>
            )}
            <Hint>{lands.map((x) => x[0]).join("  ·  ")}</Hint>
          </Card>
          <Eyebrow>Real-life quests</Eyebrow>
          <Hint>
            Choose one together or skip freely. Both confirm for 30 bond XP. No proof needed.
          </Hint>
          {quests.map((quest, i) => {
            const key = "quest" + i;
            const waiting = pending[key];
            return (waiting || choices.includes(i)) && !w.done?.[key] ? (
              <Card key={i}>
                <Text>{quest}</Text>
                {sharedWorld && (
                  <Action
                    disabled={busy || waiting === uid}
                    label={
                      waiting === uid
                        ? "Waiting for " + partner
                        : waiting
                          ? "Confirm together"
                          : "I did this"
                    }
                    onPress={() => move("quest", i)}
                  />
                )}
                {waiting && (
                  <Action secondary disabled={busy} label="Skip" onPress={() => move("skip", i)} />
                )}
              </Card>
            ) : null;
          })}
          <Action secondary label="Three more ideas" onPress={() => roll(reroll + 1)} />
        </>
      )}
      {tab === "Shop" && (
        <>
          <Text className="text-h3">Decorate the {current[0].toLowerCase()}</Text>
          <Choice
            label="Wallpaper"
            choices={walls}
            value={walls[w.wall?.[room] ?? 0]}
            onChange={(v) => move("wall", room, walls.indexOf(v))}
          />
          <Buttons
            items={["Move decor left", "Move decor right"]}
            disabled={busy}
            choose={(i) => move("side", room, 1 - i)}
          />
          <Action secondary label="See room" onPress={() => open("Home")} />
          <Hint>Unlocked by bond level. No pet tokens spent.</Hint>
          {decor.map((item, i) => (
            <Card key={item}>
              <Text>{item}</Text>
              <Action
                secondary
                disabled={busy || level < levels[i] || (w.rooms?.[room] ?? 0) === i}
                label={
                  level < levels[i]
                    ? "Level " + levels[i]
                    : (w.rooms?.[room] ?? 0) === i
                      ? "Placed"
                      : "Place here"
                }
                onPress={() => move("place", room, i)}
              />
            </Card>
          ))}
          <PetTools />
        </>
      )}
      {tab === "Memories" && <Scrapbook world={w} />}
    </>
  );
}
