import React, { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  Action,
  Card,
  Field,
  Hint,
  MenuGroup,
  Meta,
  NavigationRow,
  SmallButton,
  Text,
  formatDay,
  plural,
} from "./ui";
import { AddPhoto } from "./photo";
import { PointsPill, ReviewNote, SubmissionView, reviewOf } from "./review";
import {
  AssignmentListScreen,
  CardMeta,
  OwnerButtons,
  type Row,
  FILTERS,
  cap,
  isArchived,
  taskMatches,
  taskRank,
  useAssignmentList,
} from "./assignments-shared";
import { errorMessage } from "~/lib/bm/client";
import { taskRewardLabel } from "~/lib/bm/task-reward";
import { useData } from "~/lib/bm/data";
import LucideIcon from "~/lib/icons/LucideIcon";
import type { Photo } from "~/lib/bm/photos";
import { DIFFICULTIES } from "~/lib/bm/house";
import { SUBMISSION_TEXT_MAX, saveSubmission } from "~/lib/bm/submissions";
import { R, to } from "~/lib/bm/routes";
import { deadlineOf, isDemand, isOverdue, reportDemand, tierLabel } from "~/lib/bm/demands";
import { indexPenanceStates } from "~/lib/bm/submissions";
import {
  DemandVerdict,
  PenanceUnder,
  PetitionLine,
  PetitionSheet,
  type PetitionTarget,
  PetitionVerdict,
} from "./demands";
import { PenanceReviewPanel, PenanceSheet, useCoupleIds } from "./assignments-penance";
import { HerTaskMenu } from "./task-list";
import { InitiateButton } from "./initiate";

/**
 * Her one-tap submission for a Good Girl task, with an optional collapsed note/photo area.
 * Never blocked by a missing photo; the photo uploads only after the completion succeeds.
 */
function GoodGirlSubmit({
  busy,
  his,
  task = false,
  onSubmit,
}: {
  busy: boolean;
  his: string;
  /** A little task: one "Done" button, no Not Completed (nothing to serve). */
  task?: boolean;
  /** Exactly two answers, Done As I Was Told or Not Completed (contract B3). */
  onSubmit: (text: string, photo: Photo | null, outcome: "done" | "not_completed") => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  return (
    <View className="gap-3">
      {open ? (
        <View className="gap-3 rounded-2xl border border-border bg-background/40 p-3">
          <Field
            label={"A note for " + his + " · optional"}
            value={text}
            onChange={setText}
            multiline
            maxLength={SUBMISSION_TEXT_MAX}
            placeholder="How it went, how it felt…"
          />
          <AddPhoto value={photo} onChange={setPhoto} disabled={busy} />
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a note or photo (optional)"
          onPress={() => setOpen(true)}
          className="flex-row items-center gap-2 self-start rounded-full py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <LucideIcon name="MessageSquarePlus" className="h-4 w-4 text-muted-foreground" />
          <Text className="text-caption text-muted-foreground">Add a note or photo · optional</Text>
        </Pressable>
      )}
      <Action
        label={busy ? "One sec…" : task ? "Done ✓" : "Done As I Was Told"}
        icon="Check"
        disabled={busy}
        onPress={() => onSubmit(open ? text : "", open ? photo : null, "done")}
      />
      {!task && <Hint>If your partner approves Not Completed and chooses deletion, the whole recurring task will be removed and saved to your shared library.</Hint>}
      {!task && (
        <Action
          label="Not Completed"
          icon="X"
          secondary
          disabled={busy}
          onPress={() => onSubmit(open ? text : "", open ? photo : null, "not_completed")}
        />
      )}
    </View>
  );
}

/** A submission whose words or photo didn't save; the completion itself already stands. */
type Retry = {
  id: string;
  title: string;
  text: string;
  photo: Photo | null;
  saved: boolean;
  error: string;
};

/**
 * The Good Girl tab (`variant` "demand": his demands with their penance) and the Tasks tab
 * ("task": little, cute point-earners with no penance). Same rows and review; a demand is a
 * habit with a penance attached (`isDemand`).
 */
export function HabitsScreen({ variant = "demand" }: { variant?: "demand" | "task" }) {
  const task = variant === "task";
  const list = useAssignmentList("habit");
  const { bm, house, removed, filter, a, husband, his, her, rid, status } = list;
  const many = task ? "Tasks" : list.many;
  // Demands with their penance, petitions and her safeword pause (contract B3).
  const d = useData("tasks", "flow", "petitions", "penance", "records");
  const paused = !!d.flow?.paused;
  const { wifeId, husbandId } = useCoupleIds();
  const lookup = useMemo(() => indexPenanceStates(d.notes, wifeId, husbandId), [d.notes, wifeId, husbandId]);
  const servedIds = useMemo(() => new Set(d.completions.map(c => c.punishment_id)), [d.completions]);
  // README decision 19: penances that aren't attached to a demand (set the old way) are
  // "Standing penance" here, each opening its card with the existing pay → verdict flow and Dock.
  const STANDING_LABEL: Record<string, string> = { open: "To serve", awaiting: "Awaiting his word", revise: "Sent back" };
  const standing = d.punishments
    .filter((p) => p.active && !p.source_occurrence && !removed.has(p.id) && !!wifeId && p.assigned_to === wifeId)
    .map((p) => ({
      p,
      state: lookup(p.id, servedIds.has(p.id)).state,
    }))
    .filter((x) => x.state !== "accepted");
  const [ask, setAsk] = useState<PetitionTarget | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [retries, setRetries] = useState<Record<string, Retry>>({});
  // Good Girl is hers: the tasks she sets him live on His rewards.
  const hers = (assigned: string | null) => !assigned || assigned === wifeId;
  const habits = new Map(
    d.habits.filter((h) => hers(h.assigned_to) && isDemand(h) === !task).map((h) => [h.id, h]),
  );
  // A link to the other kind's item (Diary, Needs you, Inbox) opens on the right tab.
  useEffect(() => {
    if (!d.ready || !list.item) return;
    const o = d.occurrences.find((x) => x.id === list.item);
    const h = o ? d.habits.find((x) => x.id === o.habit_id) : d.habits.find((x) => x.id === list.item);
    if (h && isDemand(h) === task) router.replace(to(task ? R.habits : R.tasks, { item: list.item }));
  }, [d.ready, list.item]);
  /** A demand's place on the page, from its state (the server decides overdue the same way). */
  const demandStatus = (
    o: (typeof d.occurrences)[number],
    h: (typeof d.habits)[number],
  ): string => {
    switch (o.state) {
      case "submitted":
        return "Awaiting review";
      case "approved_done":
      case "approved_not_completed":
      case "penance_approved":
        return "Completed";
      case "penance_active":
      case "penance_submitted":
        return "Penance owed";
      case "skipped":
        return "Skipped";
    }
    if (isOverdue(o, h, paused)) return "Overdue";
    // Not overdue: it's either still to come or running until its deadline (midnight).
    return status(o.due_at, null) === "Upcoming" ? "Upcoming" : "Today";
  };
  let rows: Row[] = d.occurrences
    // A task on ice keeps its history (done and awaiting-review days) but its open days are
    // paused: they aren't due, overdue or upcoming until he brings it back.
    .filter(
      (o) =>
        !(o.state === "skipped" && o.outcome === "not_completed") &&
        habits.has(o.habit_id) &&
        !removed.has(o.habit_id) &&
        (habits.get(o.habit_id)!.active || !!o.completed_at),
    )
    .map((o) => {
      const h = habits.get(o.habit_id)!;
      const review = reviewOf(o);
      const deadline = deadlineOf(o, h);
      return {
        id: o.id,
        title: h.title,
        description: h.description,
        active: h.active,
        assigned_to: o.assigned_to,
        due: deadline?.toISOString(),
        completed: o.completed_at,
        points: o.points,
        currency: o.reward_currency,
        frequency:
          h.frequency === "custom" ? "Every " + plural(h.interval_days ?? 1, "day") : h.frequency,
        habit: h,
        occurrence: o,
        status: demandStatus(o, h),
        review,
        feedback: o.review_feedback,
      };
    });
  for (const h of habits.values()) {
    if (removed.has(h.id)) continue;
    // One card per archived task, so it can be restored or deleted.
    if (!h.active && h.library_entry_id === h.id) continue;
    if (!h.active)
      rows.push({
        id: h.id,
        title: h.title,
        description: h.description,
        active: false,
        assigned_to: h.assigned_to,
        points: h.points,
        currency: h.reward_currency,
        frequency: h.frequency === "custom" ? "Every " + h.interval_days + " days" : h.frequency,
        habit: h,
        status: "Inactive",
      });
    else if (!d.occurrences.some((o) => o.habit_id === h.id))
      rows.push({
        id: h.id,
        title: h.title,
        description: h.description,
        active: h.active,
        assigned_to: h.assigned_to,
        due: h.due_at,
        points: h.points,
        currency: h.reward_currency,
        frequency: h.frequency,
        habit: h,
        status: h.assigned_to ? "Upcoming" : "Awaiting partner",
      });
  }
  if (!husband) rows = rows.filter((r) => r.assigned_to === bm.session?.user.id);
  // `?item=<occurrence id>`: just that day's card (his review panel shows inline on it). A demand's
  // own id (from the Diary) opens its card too.
  const focused = list.focus(
    rows,
    (r) =>
      r.id === list.item ||
      r.habit?.id === list.item ||
      (!!r.occurrence &&
        d.petitions.some(
          (p) =>
            p.id === list.item &&
            (p.occurrence_id === r.occurrence!.id ||
              (!!r.occurrence!.penance_id && p.punishment_id === r.occurrence!.penance_id)),
        )),
    (r) =>
      husband
        ? r.status === "Awaiting review" ||
          d.petitions.some(
            (p) =>
              p.status === "pending" &&
              (p.occurrence_id === r.id ||
                (!!r.occurrence?.penance_id && p.punishment_id === r.occurrence.penance_id)),
          )
        : !r.completed,
  );
  // Good Girl days are materialised ahead; "All" shows what needs attention plus each task's next one.
  if (filter === "All") {
    const urgent = (r: Row) =>
      r.status === "Awaiting review" ||
      r.status === "Penance owed" ||
      (r.active && (r.status === "Overdue" || r.status === "Today"));
    const nextFor = new Map<string, Row>();
    for (const r of rows)
      if (!urgent(r) && r.status !== "Completed") {
        const key = r.habit?.id ?? r.id;
        const prev = nextFor.get(key);
        if (!prev || (r.due || "") < (prev.due || "")) nextFor.set(key, r);
      }
    const covered = new Set(rows.filter(urgent).map((r) => r.habit?.id ?? r.id));
    rows = [
      ...rows.filter((r) => urgent(r) || isArchived(r)),
      ...[...nextFor.entries()].filter(([k]) => !covered.has(k)).map(([, r]) => r),
    ];
  }
  // Whatever needs the viewer's action comes first, then by due date.
  rows =
    focused?.rows ??
    list.shown(
      rows,
      (r) => taskMatches(r, filter, list.today),
      (r) => taskRank(r, husband),
    );
  async function completeHabit(
    row: Row,
    text: string,
    photo: Photo | null,
    outcome: "done" | "not_completed" = "done",
  ) {
    await reportDemand(row.id, outcome);
    let extra = "";
    const uid = bm.session?.user.id;
    if ((text.trim() || photo) && rid && uid) {
      const id = randomUUID();
      const retry: Retry = { id, title: row.title, text, photo, saved: false, error: "" };
      try {
        const r = await saveSubmission({
          rid,
          uid,
          id,
          occurrenceId: row.id,
          taskTitle: row.title,
          text,
          photo,
        });
        if (r.photoError) {
          setRetries((prev) => ({
            ...prev,
            [row.id]: { ...retry, saved: r.saved, error: r.photoError },
          }));
          extra = " Your photo didn’t upload — tap Retry photo on the card.";
        }
      } catch (e) {
        setRetries((prev) => ({
          ...prev,
          [row.id]: { ...retry, error: "Done — but your note didn’t save. " + errorMessage(e) },
        }));
        extra = " Your note didn’t save — tap Retry on the card.";
      }
    }
    await list.invalidate("tasks", "records", "needs");
    a.setMessage("Sent to " + his + (outcome === "not_completed" ? ". They can choose to delete this entire recurring task and save it to the library when approving." : ". Awaiting his word.") + extra);
  }
  async function retrySubmission(occurrenceId: string) {
    const retry = retries[occurrenceId];
    const uid = bm.session?.user.id;
    if (!retry || !rid || !uid) return;
    const r = await saveSubmission({
      rid,
      uid,
      id: retry.id,
      occurrenceId,
      taskTitle: retry.title,
      text: retry.text,
      photo: retry.photo,
      exists: retry.saved,
    });
    if (r.photoError) {
      setRetries((prev) => ({
        ...prev,
        [occurrenceId]: { ...retry, saved: r.saved, error: r.photoError },
      }));
      throw new Error(r.photoError);
    }
    setRetries((prev) => {
      const next = { ...prev };
      delete next[occurrenceId];
      return next;
    });
    await list.invalidate("records");
    a.setMessage(
      retry.photo ? "Photo added. " + his + " will see it with your task." : "Note saved.",
    );
  }
  /** Her latest ask about this day or penance, if any. */
  const petitionFor = (id: string) =>
    d.petitions.find((p) => p.occurrence_id === id || p.punishment_id === id);
  /** A demand with its penance underneath, her two answers and his verdict. */
  function renderDemand(r: Row) {
    const where = many + " › " + r.title;
    const o = r.occurrence;
    const h = r.habit;
    const state = o?.state ?? "open";
    const petition = o ? petitionFor(o.id) : undefined;
    const pun = o?.penance_id ? d.punishments.find((p) => p.id === o.penance_id) : undefined;
    const served = !!pun && servedIds.has(pun.id);
    const pstate = pun ? lookup(pun.id, served).state : null;
    const mercy = pun ? petitionFor(pun.id) : undefined;
    const open = state === "open" && r.active && r.status !== "Upcoming";
    return (
      <Card>
        <View className="flex-row items-start justify-between gap-3">
          <Text quote={where} className="flex-1 text-h4">
            {r.title}
          </Text>
          {r.points !== undefined && <PointsPill text={taskRewardLabel(r.points, r.currency, "+")} />}
        </View>
        {!!r.description && (
          <Text quote={where} className="text-body leading-6 text-muted-foreground" numberOfLines={3}>
            {r.description}
          </Text>
        )}
        <CardMeta
          r={r}
          pill={isArchived(r) ? "Inactive" : r.status}
          label={!husband && r.status === "Awaiting review" ? "Awaiting his word" : undefined}
          timer={state === "open" && !paused}
        >
          {!!h && h.deadline_enabled === false && !r.completed && <Meta icon="Infinity" text="Any time" />}
          {paused && state === "open" && <Meta icon="ShieldCheck" text="Paused" />}
        </CardMeta>
        {!!h && !task && state !== "penance_active" && state !== "penance_submitted" && <PenanceUnder habit={h} />}
        {state === "submitted" &&
          !!o &&
          !!h &&
          (husband ? (
            <DemandVerdict occurrence={o} habit={h} />
          ) : (
            <>
              <SubmissionView occurrence={o} title={r.title} />
              <View className="flex-row items-center gap-2">
                <LucideIcon name="Hourglass" className="h-4 w-4 text-tertiary" />
                <Text className="flex-1 text-caption text-muted-foreground">
                  {(o.outcome === "not_completed" ? "Not Completed — sent to " : "Sent to ") +
                    his +
                    ". Awaiting his word."}
                </Text>
              </View>
            </>
          ))}
        {!!r.feedback && state !== "submitted" && (
          <ReviewNote status={r.review ?? null} feedback={r.feedback} where={where} />
        )}
        {!!pun && (state === "penance_active" || state === "penance_submitted" || state === "penance_approved") && (
          <View className="gap-2 rounded-2xl border border-destructive/40 bg-destructive/5 p-3">
            <Text className="text-caption uppercase tracking-[1.2px] text-destructive">
              {(pstate === "accepted" || state === "penance_approved" ? "Penance served · " : "Penance owed · ") +
                (tierLabel(pun.tier) || "Penance")}
            </Text>
            <Text className="text-h6">{pun.title}</Text>
            {!!pun.description && (
              <Text className="text-caption leading-5 text-muted-foreground">{pun.description}</Text>
            )}
            {served && pstate === "awaiting" &&
              (husband ? (
                <PenanceReviewPanel punishmentId={pun.id} title={pun.title} />
              ) : (
                <Hint>{"Served. Awaiting " + his + "’s word."}</Hint>
              ))}
            {!husband && pun.active && !served && (
              <InitiateButton type="penance" itemId={pun.id} title={pun.title} />
            )}
            {!husband && pun.active && (!served || pstate === "revise") && (
              <Action
                label="Done As I Was Told"
                icon="Check"
                disabled={a.busy}
                onPress={() => setPaying(pun.id)}
              />
            )}
            {!!mercy && <PetitionLine petition={mercy} />}
            {!!mercy && husband && mercy.status === "pending" && (
              <PetitionVerdict petition={mercy} title={pun.title} />
            )}
            {!husband && pun.active && !served && !mercy && (
              <View className="flex-row">
                <SmallButton
                  icon="HandHeart"
                  label="Beg for mercy"
                  onPress={() => setAsk({ kind: "mercy", id: pun.id, title: pun.title })}
                />
              </View>
            )}
          </View>
        )}
        {!!petition && <PetitionLine petition={petition} />}
        {!!petition && husband && petition.status === "pending" && (
          <PetitionVerdict petition={petition} title={r.title} />
        )}
        {husband ? (
          <OwnerButtons
            list={list}
            r={r}
            onRemove={() =>
              list.remove(r, (id) => {
                if (d.occurrences.some((x) => x.habit_id === id && reviewOf(x) === "pending"))
                  throw new Error("Give your word on “" + r.title + "” first.");
              })
            }
          />
        ) : open && !!o ? (
          <>
            {!!h && <InitiateButton type={task ? "task" : "demand"} itemId={h.id} title={r.title} />}
            <GoodGirlSubmit
              busy={a.busy}
              his={his}
              task={task}
              onSubmit={(text, photo, outcome) =>
                void a.run(() => completeHabit(r, text, photo, outcome))
              }
            />
            {!task && (!petition?.status || petition.status !== "pending") ? (
              <View className="flex-row flex-wrap gap-2">
                <SmallButton
                  icon="HandHeart"
                  label="Beg to skip"
                  onPress={() => setAsk({ kind: "skip", id: o.id, title: r.title })}
                />
                {!!h && h.deadline_enabled !== false && (
                  <SmallButton
                    icon="Clock"
                    label="Ask for more time"
                    onPress={() =>
                      setAsk({
                        kind: "move_deadline",
                        id: o.id,
                        title: r.title,
                        due: deadlineOf(o, h),
                      })
                    }
                  />
                )}
              </View>
            ) : null}
          </>
        ) : r.status === "Upcoming" && state === "open" ? (
          <Text className="text-caption text-muted-foreground">
            {"Opens " + formatDay(o?.due_at ?? r.due ?? "") + ". Patience."}
          </Text>
        ) : null}
      </Card>
    );
  }
  function renderCard(r: Row) {
    if (r.occurrence) return renderDemand(r);
    // A task with no day to show yet (archived, or waiting for its first day).
    const where = many + " › " + r.title;
    const difficulty = house.tasks[r.habit?.id ?? r.id]?.difficulty;
    const retry = retries[r.id];
    return (
      <Card>
        <View className="flex-row items-start justify-between gap-3">
          <Text quote={where} className="flex-1 text-h4">
            {r.title}
          </Text>
          {r.points !== undefined && <PointsPill text={taskRewardLabel(r.points, r.currency, "+")} />}
        </View>
        {!!r.description && (
          <Text
            quote={where}
            className="text-body leading-6 text-muted-foreground"
            numberOfLines={3}
          >
            {r.description}
          </Text>
        )}
        <CardMeta r={r} pill={isArchived(r) ? "Inactive" : r.status}>
          {!!difficulty && (
            <Meta
              icon="Gauge"
              text={DIFFICULTIES.find((d) => d.key === difficulty)?.label ?? cap(difficulty)}
            />
          )}
          {r.review !== "approved" && (r.points ?? 0) > 0 && (
            <Meta icon="Sparkles" tone="gold" text="On approval" />
          )}
        </CardMeta>
        {!!retry && (
          <View className="gap-2 rounded-2xl border border-destructive/40 p-3">
            <Text className="text-caption leading-5 text-destructive">{retry.error}</Text>
            <View className="flex-row">
              <SmallButton
                icon="RotateCcw"
                label={retry.photo ? "Retry photo" : "Retry note"}
                disabled={a.busy}
                onPress={() => void a.run(() => retrySubmission(r.id))}
              />
            </View>
          </View>
        )}
        {husband ? (
          <OwnerButtons
            list={list}
            r={r}
            onRemove={() =>
              list.remove(r, (id) => {
                if (d.occurrences.some((o) => o.habit_id === id && reviewOf(o) === "pending"))
                  throw new Error("Review " + her + "’s submission for “" + r.title + "” first.");
              })
            }
          />
        ) : r.status === "Upcoming" || !r.active ? (
          <Text className="text-caption text-muted-foreground">
            {r.active ? "Opens " + formatDay(r.due ?? "") + ". Patience." : "Archived."}
          </Text>
        ) : null}
      </Card>
    );
  }
  return (
    <AssignmentListScreen
      list={list}
      status={{ ready: d.ready && list.houseLoaded, error: d.error, retry: d.retry }}
      rows={rows}
      focus={focused?.state}
      title={task ? "Tasks" : undefined}
      newLabel={task ? "New task" : undefined}
      newParams={task ? { prefill: JSON.stringify({ task: true }) } : undefined}
      subtitle={
        task
          ? husband
            ? "Little things for " + her + " — choose Points, Pet Tokens or no reward."
            : "Little tasks from " + his + ". Complete them to earn the reward shown."
          : husband
            ? "Your demands for " + her + ", each with its penance. Obedience pays."
            : "Demands from " + his + ". Done as you were told, or the penance underneath."
      }
      header={
        <View className="gap-3">
          {/* Focus lives on the Lair and /focus only (owners' request). */}
          {task && (
            <MenuGroup>
              <NavigationRow
                icon="Gift"
                title="Rewards"
                subtitle={
                  husband
                    ? "What her points buy, and his rewards from her"
                    : "Spend your points on something wicked"
                }
                onPress={() => router.push(R.rewards)}
              />
            </MenuGroup>
          )}
          {!task && husband && <HerTaskMenu />}
          {!task && standing.length > 0 && (
            <View className="gap-2">
              <Text accessibilityRole="header" className="text-h5">
                Standing penance
              </Text>
              <MenuGroup>
                {standing.map(({ p, state }) => (
                  <NavigationRow
                    key={p.id}
                    icon="Gavel"
                    title={p.title}
                    subtitle={
                      state === "awaiting" && husband
                        ? "Awaiting your verdict"
                        : state === "open" && husband
                          ? "She owes this"
                          : STANDING_LABEL[state]
                    }
                    onPress={() => router.push(to(R.punishments, { item: p.id }))}
                  />
                ))}
              </MenuGroup>
            </View>
          )}
        </View>
      }
      filters={FILTERS}
      emptyTitle={
        task
          ? husband
            ? "No little tasks yet."
            : "Nothing little to do yet."
          : husband
            ? "No Good Girl tasks yet."
            : "No orders yet."
      }
      renderItem={(r) => renderCard(r)}
      after={
        <>
          <PetitionSheet
            target={ask}
            onClose={() => setAsk(null)}
            onDone={(message) => {
              setAsk(null);
              a.setMessage(message);
            }}
          />
          <PenanceSheet
            punishment={paying ? (d.punishments.find((p) => p.id === paying) ?? null) : null}
            mode={
              paying && d.completions.some((c) => c.punishment_id === paying) ? "more" : "pay"
            }
            onClose={() => setPaying(null)}
            onDone={(message) => {
              setPaying(null);
              a.setMessage(message);
            }}
          />
        </>
      }
    />
  );
}
