import { taskRewardLabel } from "~/lib/bm/task-reward";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Figure,
  Heading,
  Hint,
  Loading,
  MenuGroup,
  Meta,
  Page,
  Section,
  Sheet,
  SmallButton,
  Text,
  DoneFold,
  formatWhen,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { Dropdown, DropItem, QUICK_TIMES, TaskBoxView } from "./reminders";
import {
  REMINDER_DETAILS_MAX,
  REMINDER_TITLE_MAX,
  REPEATS,
  type Repeat,
  linkedTask,
  repeatLabel,
  tasksFor,
  timeLabel,
} from "~/lib/bm/reminders";
import {
  type FavoursDraft,
  type HisClaim,
  type HisFavour,
  type HisTask,
  type HisTaskItem,
  useFavours,
} from "~/lib/bm/favours";
import { IdeaLibrary } from "./ideas";
import type { Idea } from "./ideas";
import { useItemParam } from "~/lib/bm/approvals";
import { FocusBar } from "./assignments-shared";
import { ReviewNote, ReviewPanel } from "./review";
import { RewardTimer } from "./reward-timer";
import { ClaimSheet, type ClaimTarget, claimLine } from "./reward-claims";
import { ProposalSection, ProposalSheet, ProposeSheet } from "./reward-proposals";
import { useData } from "~/lib/bm/data";
import { HusbandPenanceSection } from "./husband-penance";
import { nextStep, type Claim } from "~/lib/bm/reward-claims";
import {archiveMatches} from "~/lib/bm/archive-search";

/** Fits library text to the details limit, keeping its closing "Safety: …" note whole. */
function fitDetails(text: string) {
  if (text.length <= REMINDER_DETAILS_MAX) return text;
  const at = text.lastIndexOf("\n\nSafety: ");
  const safety = at >= 0 ? text.slice(at) : "";
  const room = REMINDER_DETAILS_MAX - safety.length - 1;
  if (!safety || room < 80) return text.slice(0, REMINDER_DETAILS_MAX - 1) + "…";
  return text.slice(0, room).trimEnd() + "…" + safety;
}
const blankTask: FavoursDraft = { title: "", details: "", time: "", repeat: "daily", points: 10 };
const COST_CHOICES = ["10", "25", "50", "100"];
type Editing = { id: string | null; newId: string; draft: FavoursDraft };

/** /favours — tasks She sets Him, and the rewards his points buy. */
export function FavoursScreen() {
  const f = useFavours({ totals: true });
  const his = f.hisCtx.his;
  const hers = f.hisCtx.hers;
  const params = useLocalSearchParams<{ tab?: string; make?: string; prefill?: string }>();
  const [tab, setTab] = useState(
    params.tab === "favours" || params.make === "favour" ? "Favours" : "Tasks",
  );
  // `?item=<claim id | occurrence id>` (from Needs you): just that claim or that task.
  const { item, clear: clearItem } = useItemParam();
  const linkedClaim = item ? f.claims.find((c) => c.id === item) : undefined;
  // A request for a new reward (`?item=<request id>`): its sheet opens over the Rewards view.
  const props = useData("proposals");
  const linkedProposal = item ? props.proposals.find((p) => p.id === item) : undefined;
  const linkedDay = item && !linkedClaim && !linkedProposal ? f.itemFor(item) : null;
  useEffect(() => {
    if (item && (linkedClaim || linkedProposal)) setTab("Favours");
  }, [item, !!linkedClaim, !!linkedProposal]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [favour, setFavour] = useState<{
    row: HisFavour | null;
    newId: string;
    initial?: { title: string; details: string; cost: number };
  } | null>(null);
  // From the library (contract B8): open her editor prefilled; nothing saves until she saves.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !f.loaded || !params.prefill) return;
    prefilled.current = true;
    let x: Record<string, unknown> = {};
    try {
      x = JSON.parse(params.prefill) as Record<string, unknown>;
    } catch {
      return;
    }
    const title = String(x.title ?? "").slice(0, REMINDER_TITLE_MAX);
    const details = fitDetails(String(x.description ?? ""));
    if (params.make === "favour")
      setFavour({
        row: null,
        newId: randomUUID(),
        initial: { title, details, cost: Math.max(1, Number(x.cost) || 25) },
      });
    else
      setEditing({
        id: null,
        newId: randomUUID(),
        draft: {
          ...blankTask,
          title,
          details,
          currency: x.reward_currency === "tokens" ? "tokens" : "points",
          points: Math.max(0, typeof x.points === "number" ? x.points : 10),
          ...(x.frequency === "daily" || x.frequency === "once" ? { repeat: x.frequency } : {}),
        },
      });
  }, [f.loaded, params.prefill, params.make]);
  const [othersOpen, setOthersOpen] = useState(false);
  const [otherCount, setOtherCount] = useState(8);
  // Every hook runs before the loading return below, so the hook order never changes.
  const [doneOpen, setDoneOpen] = useState(false);
  const act = useAction();

  if (!f.loaded)
    return (
      <Page>
        <Heading title="Good Boy Duties" />
        <Loading error={f.error} onRetry={f.retry} />
      </Page>
    );

  const openTask = (t?: HisTask) =>
    setEditing(
      t
        ? {
            id: t.id,
            newId: randomUUID(),
            draft: {
              title: t.title,
              details: t.details,
              time: t.time,
              repeat: t.repeat,
              points: t.points,
              currency: t.currency,
              auto: t.auto,
              link: t.link,
            },
          }
        : { id: null, newId: randomUUID(), draft: blankTask },
    );
  const done = f.todayTasks.filter((t) => t.done).length;
  const focus = !item || linkedProposal
    ? null
    : linkedClaim
      ? linkedClaim.given
        ? "handled"
        : "one"
      : linkedDay
        ? linkedDay.state === "pending" && f.isWife
          ? "one"
          : "handled"
        : "missing";

  return (
    <Page>
      <Heading
        eyebrow={f.isWife ? "For " + his : undefined}
        title={linkedClaim || linkedProposal || (!linkedDay && tab === "Favours") ? "His rewards" : "Good Boy Duties"}
        subtitle={
          f.isWife
            ? "Little favours, appreciation and rewards for " + his + ". Agree on tasks together, then approve the ones he completes."
            : hers +
              " sets your tasks and approves your work. Each task can earn Points or Pet Tokens" +
              ". The balances are separate."
        }
      />
      <Card glow>
        <Eyebrow>{f.isWife ? his + "’s balances" : "Your balances"}</Eyebrow>
        <View className="flex-row items-end gap-2">
          <Figure value={f.balance} size={44} className="text-foreground" />
          <Text className="pb-2 text-body text-muted-foreground">points</Text>
        </View>
        <Text className="text-h4 text-tertiary">{f.petTokens} Pet Tokens</Text>
        {f.earned !== null && f.spent !== null && (
          <Text className="text-caption text-muted-foreground">
            {f.earned + " points earned · " + f.spent + " spent on rewards"}
          </Text>
        )}
      </Card>

      {!!focus && <FocusBar state={focus} onClear={clearItem} />}
      {focus === "one" && linkedClaim ? (
        <FavoursTab
          f={f}
          his={his}
          hers={hers}
          only={linkedClaim.id}
          onEdit={(row) => setFavour({ row, newId: randomUUID() })}
          onNew={() => setFavour({ row: null, newId: randomUUID() })}
        />
      ) : linkedDay && focus !== "missing" ? (
        <HisTaskBox t={linkedDay} f={f} his={his} hers={hers} />
      ) : (
        <Choice
          label="Show"
          row
          choices={["Tasks", "Favours"]}
          value={tab}
          onChange={setTab}
          display={(v) => (v === "Favours" ? "Rewards" : "Good Boy Duties")}
        />
      )}

      {focus === "one" || (linkedDay && focus !== "missing") ? null : tab === "Tasks" ? (
        <>
          <HusbandPenanceSection />
          <Section title="Good Boy Duties · Today">
            {f.todayTasks.length ? (
              <View className="gap-2">
                <Text className="text-caption text-muted-foreground">
                  {done + " of " + f.todayTasks.length + " done"}
                </Text>
                {f.todayTasks
                  .filter((t) => !t.done)
                  .map((t) => (
                    <HisTaskBox
                      key={t.id}
                      t={t}
                      f={f}
                      his={his}
                      hers={hers}
                      busy={act.busy}
                      onToggle={() => act.run(() => f.complete(t))}
                      onEdit={f.isWife ? () => openTask(t) : undefined}
                    />
                  ))}
                <DoneFold
                  label="Done today"
                  count={done}
                  open={doneOpen}
                  onToggle={() => setDoneOpen((v) => !v)}
                >
                  {f.todayTasks
                    .filter((t) => t.done)
                    .map((t) => (
                      <HisTaskBox
                        key={t.id}
                        t={t}
                        f={f}
                        his={his}
                        hers={hers}
                        busy={act.busy}
                        onToggle={() => act.run(() => f.complete(t))}
                        onEdit={f.isWife ? () => openTask(t) : undefined}
                      />
                    ))}
                </DoneFold>
              </View>
            ) : (
              <Hint>
                {f.isWife
                  ? "Nothing set for him today. Give him something to earn."
                  : hers + " hasn’t set you anything today."}
              </Hint>
            )}
            <ErrorBox message={act.error} />
            {f.isWife && (
              <Action icon="Plus" label="Assign a duty" onPress={() => openTask()} />
            )}
          </Section>
          {f.isWife && !!f.otherTasks.length && (
            <MenuGroup>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: othersOpen }}
                onPress={() => { setOthersOpen((v) => !v); setOtherCount(8); }}
                className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
              >
                <Text className="flex-1 text-h6">{"Other days · " + f.otherTasks.length}</Text>
                <LucideIcon
                  name={othersOpen ? "ChevronUp" : "ChevronDown"}
                  className="h-5 w-5 text-muted-foreground"
                />
              </Pressable>
              {othersOpen &&
                f.otherTasks.slice(0, otherCount).map((t) => (
                  <Pressable
                    key={t.id}
                    accessibilityRole="button"
                    accessibilityLabel={"Edit " + t.title}
                    onPress={() => openTask(t)}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
                  >
                    <View className="flex-1 gap-0.5">
                      <Text className="text-h6">{t.title}</Text>
                      <Text className="text-caption text-muted-foreground">
                        {repeatLabel(t.repeat) + " · " + timeLabel(t.time) + " · " + taskRewardLabel(t.points, t.currency)}
                      </Text>
                    </View>
                    <LucideIcon name="Pencil" className="h-4 w-4 text-muted-foreground" />
                  </Pressable>
                ))}
              {othersOpen && f.otherTasks.length > otherCount && <Action secondary label="Show more scheduled duties" onPress={() => setOtherCount(n => n + 8)} />}
            </MenuGroup>
          )}
        </>
      ) : (
        <FavoursTab
          f={f}
          his={his}
          hers={hers}
          openProposal={linkedProposal?.id}
          onProposalClosed={() => linkedProposal && clearItem()}
          onEdit={(row) => setFavour({ row, newId: randomUUID() })}
          onNew={() => setFavour({ row: null, newId: randomUUID() })}
        />
      )}

      <TaskSheet
        editing={editing}
        his={his}
        ctx={f.hisCtx}
        onClose={() => setEditing(null)}
        onSave={async (id, draft) => {
          await f.saveTask(id, draft, editing?.newId);
          setEditing(null);
        }}
        onArchive={async (id) => {
          const task = f.tasks.find((t) => t.id === id);
          if (task) await f.archiveTask(task);
          setEditing(null);
        }}
      />
      <FavourSheet
        open={!!favour}
        row={favour?.row ?? null}
        initial={favour?.initial}
        onClose={() => setFavour(null)}
        onSave={async (id, x) => {
          await f.saveFavour(id, x, favour?.newId);
          setFavour(null);
        }}
        onArchive={async (row) => {
          await f.archiveFavour(row);
          setFavour(null);
        }}
      />
    </Page>
  );
}

type Favours = ReturnType<typeof useFavours>;

/**
 * One of his tasks as a red/green box. Switched couples: a sent one waits for her verdict (her
 * phone shows the verdict panel under it), and one she sent back shows her words.
 */
function HisTaskBox({
  t,
  f,
  his,
  hers,
  busy = false,
  onToggle,
  onEdit,
}: {
  t: HisTaskItem;
  f: Favours;
  his: string;
  hers: string;
  busy?: boolean;
  onToggle?: () => void;
  onEdit?: () => void;
}) {
  const pending = t.state === "pending";
  const feedback = t.occurrence?.review_feedback;
  return (
    <View className="gap-2">
      <TaskBoxView
        title={t.title}
        details={t.details}
        time={t.time}
        repeat={t.repeat}
        auto={t.auto}
        link={t.link}
        done={t.done}
        busy={busy}
        readOnly={f.isWife || pending || !onToggle}
        lockedWhenDone
        chips={
          pending
            ? [{ icon: "Hourglass", text: f.isWife ? "Waiting for your verdict" : "Sent to " + hers }]
            : t.state === "returned"
              ? [{ icon: "Undo2", text: "Sent back" }]
              : []
        }
        chip={{
          icon: t.done ? "Coins" : "Gem",
          text: taskRewardLabel(t.occurrence?.points ?? t.points, t.occurrence?.reward_currency ?? t.currency, t.done ? "+" : ""),
        }}
        onToggle={onToggle}
        onEdit={onEdit}
      />
      {pending && f.isWife && !!t.occurrence && (
        <ReviewPanel occurrence={t.occurrence} title={t.title} />
      )}
      {!!feedback && !pending && t.state !== "open" && (
        <ReviewNote
          status={t.state === "returned" ? "returned" : "approved"}
          feedback={feedback}
          where={"His rewards › " + t.title}
          by={hers}
        />
      )}
      {pending && !f.isWife && (
        <Text className="text-caption text-muted-foreground">
          {"Points land when " + hers + " approves it."}
        </Text>
      )}
      {t.state === "returned" && !f.isWife && (
        <Text className="text-caption text-muted-foreground">
          {"Do it again and tick it, " + his + "."}
        </Text>
      )}
    </View>
  );
}

function FavoursTab({
  f,
  his,
  hers,
  only,
  openProposal,
  onProposalClosed,
  onEdit,
  onNew,
}: {
  f: Favours;
  his: string;
  hers: string;
  /** Show just this pending claim (a `?item=` link) and nothing else. */
  only?: string;
  /** A request to open in its sheet (a `?item=` link). */
  openProposal?: string;
  onProposalClosed?: () => void;
  onEdit: (row: HisFavour) => void;
  onNew: () => void;
}) {
  const act = useAction();
  const [confirm, setConfirm] = useState<string | null>(null);
  // One request id per opened confirmation, so a retry can't claim twice.
  const request = useRef<string>("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveCount, setArchiveCount] = useState(8);
  const [archiveSearch,setArchiveSearch]=useState({scope:"",value:""});
  const archiveScope=JSON.stringify([f.wifeId,f.husbandId]);
  const archiveTerm=archiveSearch.scope===archiveScope?archiveSearch.value:"";
  const archiveRows=useMemo(()=>archiveOpen&&archiveTerm.trim()?f.completed.filter(c=>archiveMatches(archiveTerm,c.title,c.feedback)):f.completed,[archiveOpen,archiveTerm,f.completed]);
  const [sheet, setSheet] = useState<ClaimTarget | null>(null);
  // His requests for a new reward (from her): the form and the one open in its sheet.
  const props = useData("proposals");
  const [proposing, setProposing] = useState(false);
  const [proposalId, setProposalId] = useState<string | null>(openProposal ?? null);
  useEffect(() => {
    if (openProposal) setProposalId(openProposal);
  }, [openProposal]);
  const proposal = props.proposals.find((p) => p.id === proposalId) ?? null;
  const closeProposal = () => {
    setProposalId(null);
    onProposalClosed?.();
  };
  const toGive = only ? f.toGive.filter((c) => c.id === only) : f.toGive;
  const me = f.isWife ? f.wifeId : f.husbandId;
  /** The open claim on one of her offers, if any. */
  const openFor = (favourId: string) => f.toGive.find((c) => c.favourId === favourId);
  const notes = (
    <>
      <ErrorBox message={act.error} />
      {!!act.message && <Hint>{act.message}</Hint>}
    </>
  );
  return (
    <>
      {!!toGive.length && (
        <Section title="Pending">
          <Hint>
            {f.isWife
              ? f.doneStep
                ? "What " +
                  his +
                  " asked for. Approve it first; once he marks it done, leave your feedback and mark it complete."
                : "Claimed and paid for by " + his + ". Mark each one done once you’ve given it."
              : f.doneStep
                ? "What you asked for. Once " +
                  hers +
                  " approves, you can send instructions. Mark it done once you’ve had it."
                : "Claimed and paid for. Waiting for " + hers + " to give them to you."}
          </Hint>
          <View className="gap-2">
            {toGive.map((c) => {
              // Her move or his, as a red box with its button; otherwise a quiet waiting row.
              const step = nextStep(c.claim, f.doneStep, me);
              const todo = !!step;
              return (
                <View key={c.id} className="gap-2">
                  <View
                    className={
                      "flex-row items-center gap-3 rounded-2xl px-4 py-3 " +
                      (todo ? "bg-taskOpen" : "border border-tertiary/40 bg-card")
                    }
                  >
                    <LucideIcon
                      name={todo ? "Gem" : "Hourglass"}
                      className={"h-5 w-5 " + (todo ? "text-taskOpen-foreground" : "text-tertiary")}
                    />
                    <View className="flex-1">
                      <Text className={"text-h6 " + (todo ? "text-taskOpen-foreground" : "")}>
                        {c.title}
                      </Text>
                      <Text
                        className={
                          "text-caption " +
                          (todo ? "text-taskOpen-foreground opacity-90" : "text-muted-foreground")
                        }
                      >
                        {taskRewardLabel(c.cost, c.claim.currency) +
                          " · " +
                          claimLine(c.claim, f.doneStep, !f.isWife, f.isWife ? his : hers)}
                      </Text>
                      {c.claim.status === "claimed" && !!c.claim.redeem_note && (
                        <Text
                          quote={"His rewards › " + c.title}
                          className={
                            "mt-1 text-caption italic leading-5 " +
                            (todo ? "text-taskOpen-foreground" : "text-foreground")
                          }
                        >
                          {(f.isWife ? "How " + his + " wants it: “" : "Your instructions: “") +
                            c.claim.redeem_note +
                            "”"}
                        </Text>
                      )}
                    </View>
                    {!!step && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          (step === "approve"
                            ? "Approve or decline: "
                            : step === "redeem"
                              ? "Mark it done: "
                              : step === "mark_done"
                            ? "Mark it done: "
                            : step === "feedback"
                              ? "Give feedback: "
                              : "Mark done: ") + c.title
                        }
                        disabled={act.busy}
                        onPress={() => {
                          act.clear();
                          if (step === "deliver") void act.run(() => f.give(c));
                          else setSheet({ claim: c.claim, title: c.title });
                        }}
                        className="h-9 flex-row items-center gap-1 rounded-full bg-black/25 px-3"
                      >
                        <LucideIcon
                          name={
                            step === "approve"
                              ? "HandHeart"
                              : step === "feedback"
                                ? "MessageSquareHeart"
                                : "Check"
                          }
                          className="h-4 w-4 text-taskOpen-foreground"
                        />
                        <Text className="text-caption text-taskOpen-foreground">
                          {step === "approve"
                            ? "Decide"
                            : step === "feedback"
                                ? "Feedback"
                                : "Done"}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  <RewardTimer
                    claim={c.claim}
                    title={c.title}
                    mine={!!me && me === c.claim.claimed_by}
                  />
                </View>
              );
            })}
          </View>
        </Section>
      )}

      {!only && (
        <ProposalSection
          proposals={props.proposals}
          requesterId={f.husbandId}
          onOpen={(p) => setProposalId(p.id)}
          onNew={() => setProposing(true)}
        />
      )}
      {only ? (
        notes
      ) : (
        <Section title={f.isWife ? "Rewards you offer " + his : "Rewards from " + hers}>
          {f.favours.length ? (
            <View className="gap-3">
              {f.favours.map((row) => {
                const short = row.cost - f.balance;
                return (
                  <Card key={row.id}>
                    <View className="flex-row items-start gap-3">
                      <View className="flex-1 gap-1">
                        <Text className="text-h4">{row.title}</Text>
                        {!!row.details && <Hint>{row.details}</Hint>}
                      </View>
                      <Meta icon="Gem" text={row.cost + " pts"} tone="gold" />
                    </View>
                    {f.isWife ? (
                      <View className="flex-row flex-wrap items-center gap-2">
                        <SmallButton icon="Pencil" label="Edit" onPress={() => onEdit(row)} />
                        {f.pendingFavours.has(row.id) && (
                          <Meta
                            icon="Hourglass"
                            text={
                              !f.doneStep
                                ? "Pending — yours to give"
                                : openFor(row.id)?.requested
                                  ? his + " asked for it — your yes or no"
                                  : openFor(row.id)?.done
                                  ? his + " marked it done — your feedback"
                                  : "Claimed — " + his + " marks it done after"
                            }
                          />
                        )}
                      </View>
                    ) : f.pendingFavours.has(row.id) ? (
                      <View className="flex-row items-center gap-2">
                        <LucideIcon name="Hourglass" className="h-4 w-4 text-tertiary" />
                        <Text className="text-caption text-muted-foreground">
                          {!f.doneStep
                            ? "Pending — waiting for " + hers + " to give it"
                            : openFor(row.id)?.requested
                              ? "Asked — waiting for " + hers + " to approve it"
                              : openFor(row.id)?.done
                              ? "Marked done — waiting for " + hers + "’s feedback"
                              : "Claimed — mark it done above once you’ve had it"}
                        </Text>
                      </View>
                    ) : confirm === row.id ? (
                      <View className="gap-2">
                        <Text className="text-body">
                          {"Spend " +
                            row.cost +
                            " points on this? " +
                            (f.doneStep
                              ? "It moves to Pending — mark it done once you’ve had it, then " +
                                hers +
                                " completes it."
                              : "It moves to Pending until " + hers + " gives it.")}
                        </Text>
                        <Action
                          icon="Gem"
                          label={act.busy ? "Claiming…" : "Yes, claim it"}
                          disabled={act.busy}
                          onPress={() =>
                            act.run(async () => {
                              const claimed = await f.claim(row, request.current);
                              setConfirm(null);
                              // Straight to the instructions prompt (servers with the redeem step).
                              if (claimed && typeof claimed === "object" && "redeemed_at" in claimed)
                                setSheet({ claim: claimed as Claim, title: row.title });
                            })
                          }
                        />
                        <Action secondary label="Not yet" onPress={() => setConfirm(null)} />
                      </View>
                    ) : short > 0 ? (
                      <View className="gap-1.5">
                        <View className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <View
                            className="h-full rounded-full bg-tertiary"
                            style={{ width: `${Math.round((f.balance / row.cost) * 100)}%` }}
                          />
                        </View>
                        <Text className="text-caption text-muted-foreground">
                          {short + " more points to go"}
                        </Text>
                      </View>
                    ) : (
                      <Action
                        icon="Gem"
                        label="Claim this reward"
                        onPress={() => {
                          request.current = randomUUID();
                          act.clear();
                          setConfirm(row.id);
                        }}
                      />
                    )}
                  </Card>
                );
              })}
            </View>
          ) : (
            <Hint>
              {f.isWife
                ? "Offer him something worth working for — a massage, his pick tonight, breakfast in bed…"
                : hers + " hasn’t offered any rewards yet."}
            </Hint>
          )}
          {notes}
          {f.isWife && <Action icon="Plus" label="Spoil him with a reward" onPress={onNew} />}
        </Section>
      )}

      {!only && !!f.completed.length && (
        <MenuGroup>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: archiveOpen }}
            onPress={() => { setArchiveOpen((v) => !v); setArchiveCount(8); }}
            className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
          >
            <LucideIcon name="Archive" className="h-5 w-5 text-muted-foreground" />
            <Text className="flex-1 text-h6">{"Completed · " + f.completed.length}</Text>
            <LucideIcon
              name={archiveOpen ? "ChevronUp" : "ChevronDown"}
              className="h-5 w-5 text-muted-foreground"
            />
          </Pressable>
          {archiveOpen && <View className="gap-2 px-4 py-2"><Field label="Search completed rewards" value={archiveTerm} onChange={value=>{setArchiveSearch({scope:archiveScope,value});setArchiveCount(8);}} maxLength={100}/><Hint>{archiveRows.length} matching entries</Hint></View>}
          {archiveOpen &&
            archiveRows.slice(0, archiveCount).map((c: HisClaim) => (
              <View key={c.id} className="flex-row items-center gap-3 px-4 py-3">
                <LucideIcon name="CircleCheck" className="h-5 w-5 text-success" />
                <View className="flex-1">
                  <Text className="text-body">{c.title}</Text>
                  <Text className="text-caption text-muted-foreground">
                    {c.cost + " pts · completed " + formatWhen(c.givenAt ?? c.claimedAt)}
                  </Text>
                  {!!c.feedback && (
                    <Text
                      quote={"His rewards › " + c.title}
                      className="text-caption italic leading-5 text-muted-foreground"
                    >
                      {(f.isWife ? "You" : hers) + ": “" + c.feedback + "”"}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          {archiveOpen && archiveRows.length > archiveCount && <Action secondary label="Show more completed rewards" onPress={() => setArchiveCount(n => n + 8)} />}
        </MenuGroup>
      )}
      <ProposeSheet
        open={proposing}
        onClose={() => setProposing(false)}
        onDone={(message) => {
          setProposing(false);
          act.setMessage(message);
        }}
      />
      <ProposalSheet
        proposal={proposal}
        onClose={closeProposal}
        onDone={(message) => {
          closeProposal();
          act.setMessage(message);
        }}
      />
      <ClaimSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onDone={(message) => {
          setSheet(null);
          act.setMessage(message);
        }}
      />
    </>
  );
}

function TaskSheet({
  editing,
  his,
  ctx,
  onClose,
  onSave,
  onArchive,
}: {
  editing: Editing | null;
  his: string;
  ctx: Favours["hisCtx"];
  onClose: () => void;
  onSave: (id: string | null, draft: FavoursDraft) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<FavoursDraft>(blankTask);
  const [points, setPoints] = useState("10");
  const [rewardType, setRewardType] = useState<"points" | "tokens" | "none">("points");
  const [open, setOpen] = useState(false);
  const [ideas, setIdeas] = useState(false);
  const act = useAction();
  const pickIdea = (idea: Idea) => {
    set({
      title: idea.title.slice(0, REMINDER_TITLE_MAX),
      details: fitDetails(idea.description),
      auto: undefined,
      link: undefined,
      ...(idea.repeat === "daily" || idea.repeat === "once" ? { repeat: idea.repeat } : {}),
    });
    if (idea.points != null) setPoints(String(idea.points));
    setRewardType(idea.points === 0 ? "none" : idea.reward_currency ?? "points");
    setOpen(false);
    setIdeas(false);
  };
  useEffect(() => {
    if (editing) {
      setDraft(editing.draft);
      setPoints(String(editing.draft.points));
      setRewardType(editing.draft.points === 0 ? "none" : editing.draft.currency ?? "points");
      setOpen(!editing.id && !editing.draft.title);
    }
    act.clear();
  }, [editing]);
  const set = (patch: Partial<FavoursDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const chosen = linkedTask(draft.auto);
  const menu = tasksFor("husband");
  const groups = ["For him", "Daily", "Us"] as const;
  const timeChoice = QUICK_TIMES.includes(draft.time) ? draft.time : "custom";
  return (
    <Sheet
      open={!!editing}
      onClose={onClose}
      eyebrow="Good Boy Duties"
      title={editing?.id ? "Edit duty" : "New duty for " + his}
      maxHeight={0.9}
    >
      <Dropdown
        label={chosen ? "Task: " + chosen.title(ctx) : "Pick a task from the app"}
        icon={chosen?.icon ?? "ListChecks"}
        open={open}
        onToggle={() => setOpen((v) => !v)}
      >
        {groups.map((g) => (
          <View key={g}>
            <Text className="px-4 pt-2 text-caption uppercase tracking-[1.5px] text-tertiary">
              {g === "For him" ? "For you" : g}
            </Text>
            {menu
              .filter((t) => t.group === g)
              .map((t) => (
                <DropItem
                  key={t.key}
                  icon={t.icon}
                  text={t.title(ctx)}
                  sub={t.details.replace("you ", "he ").replace("your ", "his ")}
                  selected={draft.auto === t.key}
                  onPress={() => {
                    set({
                      title: t.title(ctx).slice(0, REMINDER_TITLE_MAX),
                      details: t.details,
                      auto: t.key,
                      link: t.link,
                    });
                    setOpen(false);
                  }}
                />
              ))}
          </View>
        ))}
      </Dropdown>
      <SmallButton
        icon="Lightbulb"
        label="Need ideas? Browse the kink library"
        onPress={() => setIdeas(true)}
      />
      <IdeaLibrary kind="his_task" open={ideas} onClose={() => setIdeas(false)} onPick={pickIdea} />
      <Field
        label={"What " + his + " has to do"}
        value={draft.title}
        onChange={(title) => set({ title })}
        placeholder="Pick a task above, or type your own"
        maxLength={REMINDER_TITLE_MAX}
      />
      {!!draft.auto && (
        <View className="flex-row items-center gap-2 rounded-2xl bg-success/10 px-3 py-2">
          <LucideIcon name="Sparkles" className="h-4 w-4 text-success" />
          <Text className="flex-1 text-caption leading-5 text-success">
            Turns green on its own when he does it in the app.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Make it a task he ticks himself"
            hitSlop={8}
            onPress={() => set({ auto: undefined })}
          >
            <LucideIcon name="X" className="h-4 w-4 text-success" />
          </Pressable>
        </View>
      )}
      <Field
        label="Details (optional)"
        value={draft.details}
        onChange={(details) => set({ details })}
        multiline
        maxLength={REMINDER_DETAILS_MAX}
        placeholder="How you want it done"
      />
      <Choice
        label="When"
        choices={[...QUICK_TIMES, "custom"]}
        value={timeChoice}
        onChange={(v) =>
          set({ time: v === "custom" ? (timeChoice === "custom" ? draft.time : "") : v })
        }
        display={(v) => (v === "custom" ? "Other time" : v ? timeLabel(v) : "Any time")}
      />
      {timeChoice === "custom" && (
        <Field
          label="Exact time (24-hour, e.g. 20:15)"
          value={draft.time}
          onChange={(time) => set({ time: time.replace(/[^\d:]/g, "").slice(0, 5) })}
          placeholder="20:15"
          maxLength={5}
        />
      )}
      <Choice
        label="Repeat"
        choices={REPEATS.map((x) => x.key)}
        value={draft.repeat}
        onChange={(v) => set({ repeat: v as Repeat })}
        display={(v) => repeatLabel(v as Repeat)}
      />
      <Choice
        label="Reward type"
        choices={["points", "tokens", "none"]}
        value={rewardType}
        display={(v) => v === "tokens" ? "Pet Tokens" : v === "none" ? "No reward" : "Points"}
        onChange={(v) => {
          if (v === "points" || v === "tokens" || v === "none") {
            if (rewardType === "none" && Number(points) === 0) setPoints("10");
            setRewardType(v);
          }
        }}
      />
      <Hint>Approval credits his selected balance once. Pet Tokens and Points are separate.</Hint>
      {rewardType !== "none" && (
        <Field
          label={rewardType === "tokens" ? "Pet Tokens he earns" : "Points he earns"}
          value={points}
          onChange={(v) => setPoints(v.replace(/\D/g, ""))}
          keyboard="numeric"
          maxLength={7}
        />
      )}
      <ErrorBox message={act.error} />
      <Action
        icon="Check"
        label={act.busy ? "Saving…" : editing?.id ? "Save task" : "Give it to " + his}
        disabled={act.busy || (rewardType !== "none" && points === "")}
        onPress={() =>
          act.run(() => onSave(editing?.id ?? null, { ...draft, points: rewardType === "none" ? 0 : Number(points), currency: rewardType === "tokens" ? "tokens" : "points" }))
        }
      />
      {!!editing?.id && (
        <View className="flex-row justify-center">
          <SmallButton
            icon="Archive"
            label="Remove"
            disabled={act.busy}
            onPress={() => act.run(() => onArchive(editing.id ?? ""))}
          />
        </View>
      )}
    </Sheet>
  );
}

function FavourSheet({
  open,
  row,
  initial,
  onClose,
  onSave,
  onArchive,
}: {
  open: boolean;
  row: HisFavour | null;
  /** Prefill for a new reward (from the library). */
  initial?: { title: string; details: string; cost: number };
  onClose: () => void;
  onSave: (id: string | null, f: { title: string; details: string; cost: number }) => Promise<void>;
  onArchive: (row: HisFavour) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [cost, setCost] = useState("25");
  const [ideas, setIdeas] = useState(false);
  const act = useAction();
  useEffect(() => {
    setTitle(row?.title ?? initial?.title ?? "");
    setDetails(row?.details ?? initial?.details ?? "");
    setCost(String(row?.cost ?? initial?.cost ?? 25));
    act.clear();
  }, [row, open, initial]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      eyebrow="His rewards"
      title={row ? "Edit reward" : "Offer him a reward"}
    >
      <SmallButton
        icon="Lightbulb"
        label="Need ideas? Browse the kink library"
        onPress={() => setIdeas(true)}
      />
      <IdeaLibrary
        kind="his_reward"
        open={ideas}
        onClose={() => setIdeas(false)}
        onPick={(idea) => {
          setTitle(idea.title.slice(0, REMINDER_TITLE_MAX));
          setDetails(fitDetails(idea.description));
          if (idea.points != null) setCost(String(idea.points));
          setIdeas(false);
        }}
      />
      <Field
        label="The reward"
        value={title}
        onChange={setTitle}
        maxLength={REMINDER_TITLE_MAX}
        placeholder="A slow massage, his pick tonight…"
      />
      <Field
        label="Details (optional)"
        value={details}
        onChange={setDetails}
        multiline
        maxLength={REMINDER_DETAILS_MAX}
        placeholder="Any terms, timing or limits"
      />
      <Choice
        label="Cost in points"
        choices={[...COST_CHOICES, "other"]}
        value={COST_CHOICES.includes(cost) ? cost : "other"}
        onChange={(v) => setCost(v === "other" ? (COST_CHOICES.includes(cost) ? "" : cost) : v)}
        display={(v) => (v === "other" ? "Other" : v + " pts")}
      />
      {!COST_CHOICES.includes(cost) && (
        <Field
          label="Points"
          value={cost}
          onChange={(v) => setCost(v.replace(/\D/g, "").slice(0, 4))}
          keyboard="numeric"
          placeholder="40"
          maxLength={4}
        />
      )}
      <ErrorBox message={act.error} />
      <Action
        icon="Check"
        label={act.busy ? "Saving…" : row ? "Save reward" : "Offer it"}
        disabled={act.busy}
        onPress={() =>
          act.run(() => onSave(row?.id ?? null, { title, details, cost: Number(cost) }))
        }
      />
      {!!row && (
        <View className="flex-row justify-center">
          <SmallButton
            icon="Archive"
            label="Take off the menu"
            disabled={act.busy}
            onPress={() => act.run(() => onArchive(row))}
          />
        </View>
      )}
    </Sheet>
  );
}
