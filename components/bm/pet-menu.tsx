import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { type Href } from "expo-router";
import {
  Action,
  ErrorBox,
  Hint,
  Loading,
  MenuGroup,
  NavigationRow,
  Section,
  SmallButton,
  Text,
  formatDay,
  formatWhen,
  DoneFold,
  plural,
  useAction,
} from "./ui";
import { TaskBoxView } from "./reminders";
import { ReviewPanel } from "./review";
import { PetTokens } from "./pet-tokens";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { assertResult, errorMessage, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { type HouseSettings } from "~/lib/bm/house";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type HerTask,
  clockOf,
  herRewards,
  herTasks,
} from "~/lib/bm/pet-menu";
import { R } from "~/lib/bm/routes";

/** Long overdue piles stay tidy: the rest open with "Show all". */
const FIRST = 8;
const lower = (when: string) => when.replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());

/**
 * Her task menu inside the pet sheet, laid out like His rewards: her points, then Tasks (today's
 * Good Girl tasks as red boxes that turn green once sent — sending one feeds the pet) and Rewards
 * (claim → pending → completed). He sees the same menu: her boxes read-only with his verdict
 * inline, what her claims wait for, and shortcuts to set tasks and rewards. `go` closes the pet
 * sheet before navigating.
 */
export function PetMenu({
  house,
  petName,
  go,
}: {
  house: HouseSettings;
  petName: string;
  go: (href: Href) => void;
}) {
  const bm = useBM();
  const d = useData("tasks", "rewards", "balances");
  const wife = bm.relationship?.role === "wife";
  const wifeId = bm.relationship?.members?.find((m) => m.role === "wife")?.user_id;
  // Her balance: the ledger sum from the server (bm_balances).
  const balance = d.balances?.wife?.points ?? 0;
  const tasks = herTasks(d, wifeId, new Set(house.removed));
  const rewards = herRewards(d, wifeId, house, balance, d.balances?.wife?.petTokens ?? 0);
  const inReach = rewards.rewards.filter(
    (x) => !x.pending && !x.soldOut && !x.reward.locked && x.affordable,
  ).length;
  if (!d.ready) return <Loading error={d.error} onRetry={d.retry} rows={2} />;
  return (
    <View className="gap-4">
      {/* The pet menu's balance is her Pet Tokens (contract B12). */}
      <PetTokens petName={petName} />
      <TasksTab tasks={tasks} petName={petName} go={go} />
      {/* Rewards live on the Rewards tab; this is just the door. */}
      <MenuGroup>
        <NavigationRow
          icon="Gift"
          title="Tasks"
          subtitle={
            wife
              ? rewards.toMarkDone.length
                ? plural(rewards.toMarkDone.length, "reward") + " to mark done"
                : inReach
                  ? plural(inReach, "reward") + " in reach"
                  : rewards.doneStep
                    ? "Ask, enjoy, mark it done"
                    : "Claim, pending and delivered"
              : rewards.toGiver.length
                ? plural(rewards.toGiver.length, "reward") +
                  (rewards.doneStep ? " waiting on you" : " to deliver")
                : rewards.doneStep
                  ? "Set rewards and answer her asks"
                  : "Set rewards and deliver her claims"
          }
          onPress={() => go(R.rewards)}
        />
      </MenuGroup>
    </View>
  );
}

function TasksTab({
  tasks,
  petName,
  go,
}: {
  tasks: ReturnType<typeof herTasks>;
  petName: string;
  go: (href: Href) => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const wife = bm.relationship?.role === "wife";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const act = useAction();
  const [all, setAll] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [laterOpen, setLaterOpen] = useState(false);
  const shown = all ? tasks.today : tasks.today.slice(0, FIRST);

  /** Her: send one task for his verdict. The backend ignores repeats of an already sent day. */
  async function send(t: HerTask) {
    try {
      assertResult(await supabase.rpc("bm_task_submit", { occurrence_id: t.occurrence.id }));
    } catch (e) {
      const m = errorMessage(e);
      if (/future day/i.test(m)) throw new Error("“" + t.habit.title + "” isn’t open yet.");
      if (/inactive/i.test(m))
        throw new Error(his + " has put “" + t.habit.title + "” on hold. Nothing was sent.");
      throw e;
    }
    await invalidate("tasks", "needs");
    act.setMessage(
      "Sent to " +
        his +
        ". " +
        petName +
        " is munching happily — your points land when he approves.",
    );
  }

  const chipsFor = (t: HerTask) => {
    const out: { icon: IconName; text: string }[] = [];
    if (t.state === "overdue")
      out.push({ icon: "AlarmClock", text: "Overdue · " + formatDay(t.occurrence.due_at) });
    if (t.state === "returned") out.push({ icon: "RotateCcw", text: "Sent back" });
    return out;
  };
  const chipFor = (t: HerTask): { icon: IconName; text: string } => {
    const pts = t.occurrence.points + " pts";
    if (t.state === "approved") return { icon: "Coins", text: "+" + pts };
    if (t.state === "pending")
      return {
        icon: "Hourglass",
        text: (wife ? "Waiting on " + his : "Needs your verdict") + " · " + pts,
      };
    return { icon: "Gem", text: pts };
  };
  const detailsFor = (t: HerTask) =>
    t.state === "returned" && !!t.occurrence.review_feedback
      ? (wife ? his : "You") + ": “" + t.occurrence.review_feedback + "”"
      : t.habit.description;
  // His taps: a sent task opens his verdict right here; an open one opens it in the editor.
  const editFor = (t: HerTask) =>
    wife
      ? undefined
      : t.state === "pending"
        ? () => setReviewing((id) => (id === t.occurrence.id ? null : t.occurrence.id))
        : t.done
          ? undefined
          : () => go({ pathname: R.editor, params: { kind: "habit", id: t.habit.id } });

  return (
    <>
      <Section title={wife ? "Your tasks today" : her + "’s tasks today"}>
        {tasks.today.length ? (
          <View className="gap-2">
            <Text className="text-caption text-muted-foreground">
              {tasks.done + " of " + tasks.today.length + " done"}
            </Text>
            {shown.filter((t) => !t.done).map((t) => (
              <View key={t.occurrence.id} className="gap-2">
                <TaskBoxView
                  title={t.habit.title}
                  details={detailsFor(t)}
                  time={t.dueToday ? clockOf(t.occurrence.due_at) : ""}
                  repeat="daily"
                  done={t.done}
                  busy={act.busy}
                  readOnly={!wife}
                  lockedWhenDone
                  chips={chipsFor(t)}
                  chip={chipFor(t)}
                  onToggle={() => void act.run(() => send(t))}
                  onEdit={editFor(t)}
                />
                {!wife && t.state === "pending" && reviewing === t.occurrence.id && (
                  <ReviewPanel occurrence={t.occurrence} title={t.habit.title} />
                )}
              </View>
            ))}
            <DoneFold
              label="Done today"
              count={tasks.today.filter((t) => t.done).length}
              open={doneOpen}
              onToggle={() => setDoneOpen((v) => !v)}
            >
              {tasks.today
                .filter((t) => t.done)
                .map((t) => (
                  <TaskBoxView
                    key={t.occurrence.id}
                    title={t.habit.title}
                    details={detailsFor(t)}
                    time={t.dueToday ? clockOf(t.occurrence.due_at) : ""}
                    repeat="daily"
                    done
                    busy={act.busy}
                    readOnly
                    lockedWhenDone
                    chips={chipsFor(t)}
                    chip={chipFor(t)}
                  />
                ))}
            </DoneFold>
            {!all && tasks.today.length > FIRST && (
              <View className="flex-row">
                <SmallButton
                  icon="ChevronDown"
                  label={"Show all " + tasks.today.length}
                  onPress={() => setAll(true)}
                />
              </View>
            )}
          </View>
        ) : (
          <Hint>
            {wife
              ? "Nothing from " +
                his +
                " today. Ask him nicely for a little task."
              : "Nothing set for " +
                her +
                " today. Give her something to earn."}
          </Hint>
        )}
        <ErrorBox message={act.error} />
        {!!act.message && <Hint>{act.message}</Hint>}
        {!wife && (
          <Action
            icon="Plus"
            label={"Set " + her + " a task"}
            onPress={() => go({ pathname: R.editor, params: { kind: "habit" } })}
          />
        )}
      </Section>
      {!!tasks.upcoming.length && (
        <MenuGroup>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: laterOpen }}
            onPress={() => setLaterOpen((v) => !v)}
            className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
          >
            <LucideIcon name="CalendarClock" className="h-5 w-5 text-muted-foreground" />
            <Text className="flex-1 text-h6">{"Coming up · " + tasks.upcoming.length}</Text>
            <LucideIcon
              name={laterOpen ? "ChevronUp" : "ChevronDown"}
              className="h-5 w-5 text-muted-foreground"
            />
          </Pressable>
          {laterOpen &&
            tasks.upcoming.map((u) => {
              const line =
                "Due " +
                lower(formatWhen(u.occurrence.due_at)) +
                " · " +
                u.occurrence.points +
                " pts";
              const body = (
                <View className="flex-1 gap-0.5">
                  <Text className="text-h6">{u.habit.title}</Text>
                  <Text className="text-caption text-muted-foreground">{line}</Text>
                </View>
              );
              return wife ? (
                <View key={u.occurrence.id} className="flex-row items-center gap-3 px-4 py-3">
                  {body}
                </View>
              ) : (
                <Pressable
                  key={u.occurrence.id}
                  accessibilityRole="button"
                  accessibilityLabel={"Edit " + u.habit.title}
                  onPress={() =>
                    go({ pathname: R.editor, params: { kind: "habit", id: u.habit.id } })
                  }
                  className="flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
                >
                  {body}
                  <LucideIcon name="Pencil" className="h-4 w-4 text-muted-foreground" />
                </Pressable>
              );
            })}
        </MenuGroup>
      )}
      <Hint>
        {wife
          ? "Your points land the moment " + his + " approves."
          : "The points you set are hers the moment you approve."}
      </Hint>
    </>
  );
}

