import { worldEnabled } from "~/lib/bm/pet-world";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { type Href, router } from "expo-router";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Figure,
  Hint,
  Meta,
  Sheet,
  Skeleton,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import type { useDesire } from "~/lib/bm/desire";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  PET_KINDS,
  PET_NAME_MAX,
  type PetKind,
  petFromServer,
  petStats,
  savePet,
  statsFromServer,
} from "~/lib/bm/pet";
import { herRewards, herTasks } from "~/lib/bm/pet-menu";
import { useHouse } from "~/lib/bm/house";
import { lookFromServer } from "~/lib/bm/pet-shop";
import { PetAvatar, Wardrobe, describeLook } from "./pet-wardrobe";
import { PetMenu } from "./pet-menu";
import LucideIcon from "~/lib/icons/LucideIcon";
import { R } from "~/lib/bm/routes";

const MOOD_TONE: Record<string, { ring: string; icon: string; bar: string }> = {
  full: { ring: "border-tertiary bg-secondary", icon: "text-tertiary", bar: "bg-tertiary" },
  content: {
    ring: "border-primary/60 bg-secondary",
    icon: "text-secondary-foreground",
    bar: "bg-primary",
  },
  peckish: {
    ring: "border-primary/40 bg-secondary",
    icon: "text-secondary-foreground",
    bar: "bg-primary",
  },
  hungry: {
    ring: "border-destructive/60 bg-muted",
    icon: "text-destructive",
    bar: "bg-destructive",
  },
  starving: {
    ring: "border-destructive bg-muted",
    icon: "text-destructive",
    bar: "bg-destructive",
  },
  sulking: {
    ring: "border-destructive/60 bg-muted",
    icon: "text-destructive",
    bar: "bg-destructive",
  },
  dead: { ring: "border-border bg-muted", icon: "text-muted-foreground", bar: "bg-muted-foreground" },
};

function Bar({ value, tone, label }: { value: number; tone: string; label: string }) {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: value }}
      className="h-2 overflow-hidden rounded-full bg-muted"
    >
      <View className={"h-full rounded-full " + tone} style={{ width: `${value}%` }} />
    </View>
  );
}

function Meter({
  label,
  detail,
  value,
  tone,
  a11y,
}: {
  label: string;
  detail: string;
  value: number;
  tone: string;
  a11y: string;
}) {
  return (
    <View className="flex-1 gap-1.5">
      <View className="flex-row items-baseline justify-between gap-2">
        <Text className="text-caption text-muted-foreground">{label}</Text>
        <Text
          className="text-caption text-secondary-foreground"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {detail}
        </Text>
      </View>
      <Bar value={value} tone={tone} label={a11y} />
    </View>
  );
}

type SheetMode = "feed" | "style" | "wardrobe" | null;

/**
 * Her pet: lives on her real Good Girl tasks and pet-care rewards. Submitting a task fills it up;
 * claiming a pet-care reward feeds it too. His approval adds the task's points as XP (and banks
 * the same points as real reward points via the backend); a pet-care claim adds its cost as XP.
 * Hunger timing, XP curve and the hunger alert come from his house settings.
 * `compact` is the Home summary (tapping opens the same pet sheet). The sheet holds the pet's
 * stats and her task menu (PetMenu: points, Tasks / Rewards — laid out like His rewards);
 * choosing/naming and the wardrobe open in the same sheet.
 */
export function PetCard({
  desire,
  compact = false,
  embedded = false,
}: {
  desire: ReturnType<typeof useDesire>;
  compact?: boolean;
  embedded?: boolean;
}) {
  const bm = useBM();
  const wife = bm.relationship?.role === "wife";
  const wifeId = bm.relationship?.members?.find((m) => m.role === "wife")?.user_id;
  const { house, loaded: houseLoaded } = useHouse();
  // The pet lives on the server (bm_pets + bm_pet_status, contract B12).
  const server = useData("pet");
  const pet = petFromServer(server.pet);
  const look = lookFromServer(server.pet?.pet?.look);
  const d = useData("tasks", "rewards", "balances");
  const balance = d.balances?.wife?.points ?? 0;
  // Fallback only if the server answered without a pet status.
  const s = server.pet
    ? statsFromServer(server.pet)
    : petStats(d.habits, d.occurrences, wifeId, {
        claims: d.claims,
        house,
      });
  const tasks = herTasks(d, wifeId, new Set(house.removed));
  const rewards = herRewards(d, wifeId, house, balance, d.balances?.wife?.petTokens ?? 0);
  const inReach = rewards.rewards.filter(
    (x) => !x.pending && !x.soldOut && !x.reward.locked && x.affordable,
  ).length;
  const kind = PET_KINDS.find((k) => k.key === pet.kind)!;
  // Until she has chosen, show a neutral paw rather than a default species.
  const kindIcon = pet.chosen ? kind.icon : "PawPrint";
  const tone = MOOD_TONE[s.state] ?? MOOD_TONE.starving;
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const name = pet.name || (wife ? "Your pet" : "Her pet");
  // Short enough to stay on one line beside the avatar.
  const eyebrow = pet.chosen
    ? (wife ? "Your pet · " : her + "’s pet · ") + kind.label
    : "Unnamed pet";
  const levelPct = Math.max(
    0,
    Math.min(100, Math.round(((s.xp - s.levelStart) / (s.levelEnd - s.levelStart)) * 100)),
  );
  const [mode, setMode] = useState<SheetMode>(null);
  /** Close the sheet, then go (editor, rewards…). */
  const go = (href: Href) => {
    setMode(null);
    router.push(href);
  };
  const header = (
    <View className="flex-row items-center gap-4">
      <View className={"h-16 w-16 items-center justify-center rounded-full border-2 " + tone.ring}>
        {pet.chosen ? (
          <View className="overflow-hidden rounded-full">
            <PetAvatar kind={pet.kind} look={look} size={60} />
          </View>
        ) : (
          <LucideIcon name={kindIcon} className={"h-7 w-7 " + tone.icon} />
        )}
        <View className="absolute -bottom-1.5 rounded-full bg-primary px-2 py-0.5">
          <Figure value={"Lv " + s.level} size={10} className="text-primary-foreground" />
        </View>
      </View>
      <View className="flex-1 gap-0.5">
        <Eyebrow>{eyebrow}</Eyebrow>
        <Text className="text-h3">{name}</Text>
        <Text className="text-caption text-secondary-foreground">
          {s.title + " · " + s.stateLabel}
        </Text>
      </View>
      <LucideIcon name="ChevronRight" className="h-5 w-5 text-muted-foreground" />
    </View>
  );
  const bars = (
    <View className="flex-row gap-4">
      <Meter
        label="Fullness"
        detail={s.fullness + "%"}
        value={s.fullness}
        tone={tone.bar}
        a11y={name + " fullness"}
      />
      <Meter
        label={"To level " + (s.level + 1)}
        detail={s.xp + "/" + s.levelEnd + " XP"}
        value={levelPct}
        tone="bg-tertiary"
        a11y={name + " experience"}
      />
    </View>
  );
  // At a glance on the compact card: today's tasks, and rewards in reach or to mark done (her) /
  // waiting on him (him).
  const glance = (
    <View className="flex-row flex-wrap gap-2">
      <Meta
        icon="ListChecks"
        text={
          tasks.today.length
            ? tasks.done + " of " + plural(tasks.today.length, "task") + " done today"
            : "No tasks today"
        }
      />
      {wife
        ? rewards.toMarkDone.length > 0
          ? <Meta icon="Gift" text={rewards.toMarkDone.length + " to mark done"} tone="gold" />
          : inReach > 0 && (
              <Meta icon="Gift" text={plural(inReach, "reward") + " in reach"} tone="gold" />
            )
        : rewards.toGiver.length > 0 && (
            <Meta
              icon="Gift"
              text={rewards.toGiver.length + (rewards.doneStep ? " waiting on you" : " to deliver")}
              tone="gold"
            />
          )}
    </View>
  );
  const hungerLine = s.hungry ? (
    <View className="flex-row items-start gap-2">
      <LucideIcon name="TriangleAlert" className="mt-0.5 h-4 w-4 text-destructive" />
      <Text className="flex-1 text-caption leading-5 text-destructive">
        {wife
          ? name + " is getting hungry — a Good Girl task or a pet-care reward will fix that."
          : name + " is getting hungry. Give her a little task, or let her earn a pet-care treat."}
      </Text>
    </View>
  ) : null;
  // Species and name live on the server pet; until it has loaded, show a quiet placeholder
  // instead of a default.
  if (!server.ready)
    return (
      <Card glow>
        <View className="flex-row items-center gap-4">
          <View className="h-16 w-16 rounded-full bg-muted" />
          <View className="flex-1 gap-2">
            <View className="h-3 w-24 rounded-full bg-muted" />
            <View className="h-5 w-32 rounded-full bg-muted" />
          </View>
        </View>
        <View className="h-2 rounded-full bg-muted" />
      </Card>
    );
  const feedable = tasks.open;
  const sheet = (
    <Sheet
      open={mode !== null}
      onClose={() => setMode(null)}
      eyebrow={eyebrow}
      maxHeight={0.9}
      title={
        mode === "style"
          ? "Choose & name your pet"
          : mode === "wardrobe"
            ? wife
              ? "Dress up " + name
              : name + "’s wardrobe"
            : wife
              ? "Feed " + name
              : name
      }
    >
      {mode === "wardrobe" ? (
        <Wardrobe desire={desire} kind={pet.kind} look={look} petName={name} />
      ) : mode === "style" ? (
        <NamePet initial={pet} onDone={() => setMode(null)} />
      ) : (
        <>
          <Hint>
            {wife
              ? s.stateLine
              : s.state === "hungry" || s.state === "starving" || s.state === "sulking"
                ? "Her pet is hungry. Give her a little task to feed it."
                : "Her pet is " + s.stateLabel.toLowerCase() + ". She’s been good."}
          </Hint>
          {bars}
          {hungerLine}
          <Text className="text-caption text-muted-foreground">
            {s.xp +
              " XP in total · " +
              s.pendingXp +
              " waiting on " +
              (wife ? his : "you") +
              (s.lastFed
                ? " · fed " +
                  formatWhen(s.lastFed).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())
                : "")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <SmallButton
              icon="Shirt"
              label={wife ? "Dress up" : "See its wardrobe"}
              onPress={() => setMode("wardrobe")}
            />
            {wife && (
              <SmallButton
                icon="PawPrint"
                label="Rename or change pet"
                onPress={() => setMode("style")}
              />
            )}
          </View>
          <View className="border-t border-primary/20 pt-4">
            <PetMenu house={house} petName={name} go={go} />
          </View>
        </>
      )}
    </Sheet>
  );
  // Fullness, level and what's in reach are only shown once the server has answered.
  if (!d.ready || !houseLoaded || !server.ready) return <Skeleton rows={1} />;
  const worldLink = !embedded && worldEnabled && (
    <Action label="Our Little World" onPress={() => router.push(R.petWorld)} />
  );
  if (compact)
    return (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            name + ", " + s.stateLabel + ", level " + s.level + ", " + describeLook(look) + ". Open"
          }
          onPress={() => setMode("feed")}
          className="rounded-3xl web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <Card glow>
            {header}
            {bars}
            {glance}
            {hungerLine}
          </Card>
        </Pressable>
        {worldLink}
        {sheet}
      </>
    );
  return (
    <Card glow>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          name + ", " + s.stateLabel + ", level " + s.level + ". " + (wife ? "Feed" : "Details")
        }
        onPress={() => setMode("feed")}
        className="gap-3 rounded-2xl web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        {header}
        {bars}
      </Pressable>
      {hungerLine}
      {wife && !pet.name && (
        <Text className="text-caption text-tertiary">
          It doesn’t have a name yet. Tap it, then “Rename or change pet”.
        </Text>
      )}
      <View className="flex-row gap-2">
        <View className="flex-1">
          {wife ? (
            <Action
              label={feedable ? "Feed · " + feedable : "Feed"}
              icon="Cookie"
              onPress={() => setMode("feed")}
            />
          ) : (
            <Action
              label="Give her a task"
              icon="Plus"
              onPress={() => go({ pathname: R.editor, params: { kind: "habit" } })}
            />
          )}
        </View>
        <View>
          {wife ? (
            <Action label="Dress up" icon="Shirt" secondary onPress={() => setMode("wardrobe")} />
          ) : (
            <Action label="Details" icon="Info" secondary onPress={() => setMode("feed")} />
          )}
        </View>
      </View>
      {worldLink}
      {sheet}
    </Card>
  );
}

function NamePet({
  initial,
  onDone,
}: {
  initial: { name: string; kind: PetKind };
  onDone: () => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<PetKind>(initial.kind);
  const a = useAction();
  return (
    <View className="gap-4">
      <View className="gap-2">
        <Text className="text-h6">Choose your pet</Text>
        <View className="flex-row gap-2">
          {PET_KINDS.map((k) => {
            const selected = k.key === kind;
            return (
              <Pressable
                key={k.key}
                accessibilityRole="radio"
                accessibilityLabel={k.label}
                accessibilityState={{ selected, checked: selected }}
                onPress={() => setKind(k.key)}
                className={
                  "flex-1 items-center gap-2 rounded-2xl border py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                  (selected ? "border-primary bg-secondary" : "border-border bg-card")
                }
              >
                <View
                  className={
                    "h-12 w-12 items-center justify-center rounded-full " +
                    (selected ? "bg-primary" : "bg-muted")
                  }
                >
                  <LucideIcon
                    name={k.icon}
                    className={
                      "h-6 w-6 " +
                      (selected ? "text-primary-foreground" : "text-secondary-foreground")
                    }
                  />
                </View>
                <Text
                  className={
                    "text-caption " + (selected ? "text-foreground" : "text-muted-foreground")
                  }
                >
                  {k.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Field
        label="Its name"
        value={name}
        onChange={setName}
        maxLength={PET_NAME_MAX}
        placeholder="Something sweet. Or wicked."
      />
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Saving…" : "Save my pet"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            const rid = bm.relationship?.relationship_id;
            if (!bm.session || !rid) throw new Error("Link with your partner first.");
            await savePet({ name, kind });
            await invalidate("pet");
            onDone();
          })
        }
      />
    </View>
  );
}
