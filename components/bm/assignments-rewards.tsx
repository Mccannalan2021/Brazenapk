import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  Action,
  BalanceDelta,
  Card,
  Eyebrow,
  Figure,
  Meta,
  plural,
  SmallButton,
  Text,
} from "./ui";
import { InitiateButton } from "./initiate";
import { PointsPill } from "./review";
import { PetitionLine, PetitionSheet, type PetitionTarget, PetitionVerdict } from "./demands";
import {
  ClaimSheet,
  type ClaimTarget,
  ClaimWords,
  claimLine,
  claimWhen,
} from "./reward-claims";
import { ProposalSection, ProposalSheet, ProposeSheet } from "./reward-proposals";
import {
  AssignmentListScreen,
  CardMeta,
  OwnerButtons,
  type Row,
  REWARD_FILTERS,
  isArchived,
  useAssignmentList,
} from "./assignments-shared";
import { assertResult, errorMessage, supabase } from "~/lib/bm/client";
import { parsePetStatus, useData } from "~/lib/bm/data";
import LucideIcon from "~/lib/icons/LucideIcon";
import { REWARD_STREAMS, type RewardStream } from "~/lib/bm/house";
import { statsFromServer } from "~/lib/bm/pet";
import { R, to } from "~/lib/bm/routes";
import {
  type Claim,
  hasDoneStep,
  isOpenClaim,
  nextStep,
} from "~/lib/bm/reward-claims";

/** Pet-care rewards are priced in her Pet Tokens; everything else in points. */
const unit = (r: { currency?: string | null }, n: number) =>
  r.currency === "tokens" ? n + (n === 1 ? " token" : " tokens") : n + " pts";

/**
 * The Rewards tab: her rewards (the ones he offers her). Claims follow the server's rules exactly
 * (contract A5): one Claim button only while the reward is active, unlocked, not pending, under
 * its limit and covered by her balance. A claim stays pending until it's finished: she marks it
 * done once she's had it, then he leaves his feedback and marks it complete (contract
 * reward-done; servers without that step keep "he marks it delivered").
 */
export function RewardsScreen() {
  const list = useAssignmentList("reward");
  const { bm, house, removed, filter, a, husband, his, her, petName, many } = list;
  // The Tasks page (contract B4) — the server says what each card may show.
  const d = useData("rewards", "balances", "rewardStatus", "petitions", "proposals");
  // Requests for a new reward (hers to him): the form, and the one open in its sheet.
  const [proposing, setProposing] = useState(false);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const proposal = d.proposals.find((p) => p.id === proposalId) ?? null;
  const claims = d.claims as Claim[];
  const doneStep = hasDoneStep(claims);
  const me = bm.session?.user.id;
  const [sheet, setSheet] = useState<ClaimTarget | null>(null);
  const serverCard = (id: string) => d.rewardStatus.find((x) => x.rewardId === id);
  const petitionFor = (id: string) =>
    d.petitions.find((p) => p.kind === "reward" && p.reward_id === id);
  const [asking, setAsking] = useState<PetitionTarget | null>(null);
  const claimRequests = useRef(new Map<string, string>());
  const [claiming, setClaiming] = useState<string | null>(null);
  // Shown on the reward card she just claimed (pet-care claims show the pet's mood change).
  const [claimNote, setClaimNote] = useState<{ id: string; text: string } | null>(null);
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  // Her balance is the ledger sum from the server (bm_balances), on both phones.
  const points = d.balances?.wife?.points ?? 0;
  const tokens = d.balances?.wife?.petTokens ?? 0;
  const balanceFor = (r: Row) => (r.currency === "tokens" ? tokens : points);
  // Rewards he offers her (the ones she offers him live on His rewards).
  const hersOnly = d.rewards.filter((r) => !r.assigned_to || r.assigned_to === wifeId);
  const herRewardIds = new Set(hersOnly.map((r) => r.id));
  const claimsOf = (id: string) => claims.filter((c) => c.reward_id === id);
  let rows: Row[] = hersOnly
    .filter((r) => !removed.has(r.id))
    .map((r) => {
      const its = claimsOf(r.id);
      // A reward with a claim that isn't finished yet can't be claimed again.
      const pending = its.some(isOpenClaim);
      const counted = its.filter((c) => c.status !== "declined").length;
      const soldOut = r.availability_limit !== null && counted >= r.availability_limit;
      const available = r.active && !!r.assigned_to && !r.locked && !pending && !soldOut;
      return {
        ...r,
        status: !r.active
          ? "Inactive"
          : pending
            ? "Pending"
            : available
              ? "Available"
              : r.locked
                ? "Locked"
                : soldOut
                  ? "All claimed"
                  : "Awaiting partner",
        available,
        pending,
        locked: r.locked,
        currency: r.currency,
        stream: r.currency === "tokens" || house.rewards[r.id]?.stream === "pet" ? "pet" : "life",
      };
    });
  if (!husband) rows = rows.filter((r) => r.assigned_to === bm.session?.user.id);
  // `?item=<claim id>`: just that claim's reward card, with its next step on it.
  const linkedClaim = list.item ? claims.find((c) => c.id === list.item) : undefined;
  const linkedPetition = list.item ? d.petitions.find((p) => p.id === list.item) : undefined;
  // `?item=<request id>` (Needs you): open that request's sheet over the full list.
  const linkedProposal = list.item ? d.proposals.find((p) => p.id === list.item) : undefined;
  useEffect(() => {
    if (linkedProposal) setProposalId(linkedProposal.id);
  }, [linkedProposal?.id]);
  const focused = linkedProposal ? null : list.focus(
    rows,
    (r) =>
      // A reward's own id (from the Diary) opens its card too.
      r.id === list.item ||
      (!!linkedClaim && r.id === linkedClaim.reward_id) ||
      (!!linkedPetition && r.id === linkedPetition.reward_id),
    () => (!!linkedClaim && isOpenClaim(linkedClaim)) || linkedPetition?.status === "pending",
  );
  const affordable = (r: Row) => !!serverCard(r.id)?.claimable;
  // Whatever needs the viewer's action comes first.
  function rank(r: Row) {
    if (husband) return r.pending ? 0 : r.active ? 1 : 2;
    return affordable(r) ? 0 : r.available ? 1 : r.pending ? 2 : 3;
  }
  const streamOrder = (r: Row) => (r.stream === "pet" ? 1 : 0);
  rows =
    focused?.rows ??
    list.shown(
      rows,
      (r) =>
        r.status === filter ||
        (filter === "Claimed" && claimsOf(r.id).length > 0) ||
        (filter === "Available" && !!r.available),
      rank,
      (x, y) => streamOrder(x) - streamOrder(y),
    );
  /** One tap: claims with a stable request id, so a double tap or retry never charges twice. */
  async function claim(r: Row) {
    let request = claimRequests.current.get(r.id);
    if (!request) {
      request = randomUUID();
      claimRequests.current.set(r.id, request);
    }
    setClaiming(r.id);
    setClaimNote(null);
    try {
      // The server's pet before and after (contract B12), never device sums.
      // Best effort: a failed read only drops the pet line, never the claim or its message.
      const serverPet = async () => {
        try {
          const st = parsePetStatus(assertResult(await supabase.rpc("bm_pet_status")));
          return st ? statsFromServer(st) : null;
        } catch {
          return null;
        }
      };
      const before = r.stream === "pet" ? await serverPet() : null;
      const claimed = assertResult(
        await supabase.rpc("bm_reward_claim", { reward_id: r.id, request_id: request }),
      );
      claimRequests.current.delete(r.id);
      // The returned row says whether the server has the "mark it done" step.
      let text =
        !!claimed && typeof claimed === "object" && "done_at" in claimed
          ? "Claimed — it’s yours. Once you’ve had it, mark it done here and " +
            his +
            " gets his say."
          : "Claimed. Go to " + his + " and collect what’s yours.";
      if (r.stream === "pet" && claimed && before) {
        const after = await serverPet();
        if (after)
          text =
            (petName || "Your pet") +
            ": " +
            before.stateLabel +
            " → " +
            after.stateLabel +
            " · +" +
            claimed.cost +
            " XP. " +
            (after.fullness > before.fullness
              ? "Purring at you already."
              : "Spoiled, as it should be.");
      }
      setClaimNote({ id: r.id, text });
      // Straight to the instructions prompt (servers with the redeem step): how she wants it goes
      // to his Inbox and Pending right away.
      if (claimed && typeof claimed === "object" && "redeemed_at" in claimed)
        setSheet({ claim: claimed as Claim, title: r.title });
      // The balance, the pending list and the history come from the server again.
      await list.invalidate(
        "rewards",
        "balances",
        "ledger",
        "needs",
        "activity",
        "rewardStatus",
        "tokens",
      );
    } catch (e) {
      // The server checks the balance inside the same step that deducts it.
      if (/pending delivery/i.test(errorMessage(e)))
        throw new Error(
          doneStep
            ? "“" + r.title + "” is still open — finish that one first."
            : "“" + r.title + "” is already waiting for " + his + " to deliver it.",
        );
      if (/not enough/i.test(errorMessage(e)))
        throw new Error("Not enough for “" + r.title + "” yet. Nothing was deducted.");
      if (/locked/i.test(errorMessage(e)))
        throw new Error(his + " has locked “" + r.title + "” for now.");
      throw e;
    } finally {
      setClaiming(null);
    }
  }
  // Servers without the done step: he marks her claim delivered. Locks per claim on the first
  // tap; the backend ignores repeats of an already delivered claim.
  const [delivering, setDelivering] = useState<Set<string>>(new Set());
  function deliver(claimId: string) {
    if (delivering.has(claimId)) return;
    setDelivering((s) => new Set(s).add(claimId));
    void a.run(async () => {
      try {
        assertResult(await supabase.rpc("bm_reward_deliver", { claim_id: claimId }));
        await list.invalidate("rewards", "needs", "activity", "rewardStatus");
        a.setMessage("Delivered. It’s off the pending list for you both.");
      } finally {
        setDelivering((s) => {
          const next = new Set(s);
          next.delete(claimId);
          return next;
        });
      }
    });
  }
  // Pending Rewards: her claims that aren't finished yet, on both phones (server state).
  const pendingClaims = claims
    .filter((c) => isOpenClaim(c) && herRewardIds.has(c.reward_id))
    .sort((x, y) => x.claimed_at.localeCompare(y.claimed_at));
  /** The viewer's next step on one claim: her "Mark it done", his feedback (or delivery). */
  function stepButton(c: Claim, title: string) {
    const step = nextStep(c, doneStep, me);
    if (step === "approve" || step === "redeem" || step === "mark_done" || step === "feedback") {
      const label =
        step === "approve"
          ? "Approve or decline"
          : step === "redeem" || step === "mark_done"
            ? "Mark it done"
              : "Give feedback";
      return (
        <SmallButton
          icon={
            step === "approve"
              ? "HandHeart"
              : step === "redeem" || step === "mark_done"
                ? "Check"
                  : "MessageSquareHeart"
          }
          label={label}
          accessibilityLabel={label + ": " + title}
          disabled={a.busy}
          onPress={() => {
            a.clear();
            setSheet({ claim: c, title });
          }}
        />
      );
    }
    if (step === "deliver")
      return (
        <SmallButton
          icon="Check"
          label={delivering.has(c.id) ? "Marking…" : "Mark delivered"}
          accessibilityLabel={"Mark delivered: " + title}
          disabled={a.busy || delivering.has(c.id)}
          onPress={() => deliver(c.id)}
        />
      );
    return null;
  }
  /** Where an open claim stands, in a sentence for the card. */
  function pendingText(c: Claim | undefined) {
    if (c?.status === "requested")
      return husband
        ? "Asked for — " + her + " is waiting for your yes."
        : "Asked for — waiting for " + his + " to approve it. Nothing’s paid yet.";
    if (c?.status === "done")
      return husband
        ? "Marked done — leave your feedback and it’s complete."
        : "Marked done — waiting for " + his + "’s feedback.";
    if (doneStep && c?.redeemed_at)
      return husband
        ? "Redeemed — " + her + " sent how she wants it. Make it happen."
        : "Redeemed — " + his + " has your instructions. Mark it done once you’ve had it.";
    if (doneStep)
      return husband
        ? "Pending completion — waiting for " + her + "’s redemption instructions."
        : "Pending completion — it’s yours. Redeem it when you’re ready.";
    return husband
      ? "Pending — " + her + " is waiting for you to deliver it."
      : "Pending — waiting for " + his + " to deliver it.";
  }
  const streamInfo = (s: RewardStream) => {
    const info = REWARD_STREAMS.find((x) => x.key === s)!;
    if (s !== "pet") return { title: info.label, caption: info.blurb };
    return {
      title: info.label,
      caption: petName
        ? "Food, treats and care for " + petName + ". Every claim feeds " + petName + "."
        : husband
          ? "Food and treats that feed her pet."
          : "Food and treats that feed your pet.",
    };
  };
  function renderCard(r: Row) {
    const where = many + " › " + r.title;
    const have = balanceFor(r);
    const card = serverCard(r.id);
    const short = card ? card.state === "saving_up" : r.available && have < (r.cost || 0);
    const pillStatus = isArchived(r) ? "Inactive" : short ? "Saving up" : r.status;
    const open = claimsOf(r.id)
      .filter(isOpenClaim)
      .sort((x, y) => y.claimed_at.localeCompare(x.claimed_at));
    // While her claim waits on him the card is dead for her: greyed, no button, no action.
    const dead = !husband && open.length > 0 && !open.some((c) => nextStep(c, doneStep, me));
    const enjoyed = claimsOf(r.id).filter((c) => c.status === "fulfilled");
    // His latest "not this time", until she asks again.
    const latest = [...claimsOf(r.id)].sort((x, y) => y.claimed_at.localeCompare(x.claimed_at))[0];
    const declined = latest?.status === "declined" ? latest : undefined;
    const lastWord = enjoyed
      .filter((c) => !!c.feedback)
      .sort((x, y) => (y.fulfilled_at ?? "").localeCompare(x.fulfilled_at ?? ""))[0];
    const petition = petitionFor(r.id);
    return (
      <View className={dead ? "opacity-50" : undefined} pointerEvents={dead ? "none" : "auto"}>
      <Card>
        <View className="flex-row items-start justify-between gap-3">
          <Text quote={where} className="flex-1 text-h4">
            {r.title}
          </Text>
          <PointsPill text={unit(r, r.cost ?? 0)} />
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
        <CardMeta r={r} pill={pillStatus}>
          {!!r.availability_limit && <Meta icon="Hash" text={"Limit " + r.availability_limit} />}
        </CardMeta>
        <>
          {short && (
            <View className="gap-1.5">
              <View className="h-1.5 overflow-hidden rounded-full bg-muted">
                <View
                  className="h-full rounded-full bg-tertiary"
                  style={{ width: `${Math.round((have / (r.cost || 1)) * 100)}%` }}
                />
              </View>
              <Text className="text-caption text-muted-foreground">
                {"Not enough yet — " + unit(r, (r.cost || 0) - have) + " more to go. "}
                {husband ? her + " will have to be very good." : "Keep being good for " + his + "."}
              </Text>
            </View>
          )}
          {r.active && !r.available && (
            <Text className="text-caption text-muted-foreground">
              {r.pending
                ? pendingText(open[0])
                : r.locked
                  ? husband
                    ? "Locked — " + her + " can’t claim it until you unlock it."
                    : "Locked — " + his + " has it on hold for now."
                  : r.status === "All claimed"
                    ? "All claimed — no more left."
                    : "Unlocks once your partner joins."}
            </Text>
          )}
          {claimNote?.id === r.id && (
            <View className="flex-row items-start gap-2 rounded-2xl border border-tertiary/40 bg-tertiary/10 p-3">
              <LucideIcon
                name={r.stream === "pet" ? "PawPrint" : "Gift"}
                className="mt-0.5 h-4 w-4 text-tertiary"
              />
              <Text className="flex-1 text-caption leading-5 text-foreground">
                {claimNote.text}
              </Text>
            </View>
          )}
          {/* Finished claims leave the card; System log keeps the history. */}
          {enjoyed.length > 0 && (
            <Text className="text-caption text-muted-foreground">
              {"Enjoyed " + plural(enjoyed.length, "time") + " so far"}
            </Text>
          )}
          {!!declined && (
            <Text quote={where} className="text-caption italic leading-5 text-muted-foreground">
              {(husband ? "You said not this time" : his + " said not this time") +
                (declined.decision_note ? ": “" + declined.decision_note + "”" : ".")}
            </Text>
          )}
          {!!lastWord?.feedback && (
            <Text
              quote={where}
              className="text-caption italic leading-5 text-muted-foreground"
              numberOfLines={2}
            >
              {(husband ? "Your last word" : his + "’s last word") +
                ": “" +
                lastWord.feedback +
                "”"}
            </Text>
          )}
          {open.slice(0, 3).map((c) => {
            const mine = c.claimed_by === me;
            return (
              <View key={c.id} className="gap-2 border-t border-border pt-3">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-caption text-muted-foreground">{claimWhen(c)}</Text>
                  {stepButton(c, r.title)}
                </View>
                {c.status === "done" && (
                  <ClaimWords
                    label={mine ? "Your note" : "In " + her + "’s words"}
                    text={c.done_note ?? ""}
                    where={where}
                  />
                )}
                {c.status === "claimed" && (
                  <ClaimWords
                    label={mine ? "Your instructions" : "How " + her + " wants it"}
                    text={c.redeem_note ?? ""}
                    where={where}
                  />
                )}
              </View>
            );
          })}
        </>
        {!!petition && <PetitionLine petition={petition} />}
        {!!petition && husband && petition.status === "pending" && (
          <PetitionVerdict petition={petition} title={r.title} />
        )}
        {husband ? (
          <>
            <OwnerButtons
              list={list}
              r={r}
              onRemove={() =>
                list.remove(r, (id) => {
                  if (claims.some((c) => c.reward_id === id && isOpenClaim(c)))
                    throw new Error("Finish the pending claim for “" + r.title + "” first.");
                })
              }
            />
            {r.active && (
              <View className="flex-row">
                <SmallButton
                  icon={r.locked ? "LockOpen" : "Lock"}
                  label={r.locked ? "Unlock it" : "Lock it"}
                  accessibilityLabel={(r.locked ? "Unlock: " : "Lock: ") + r.title}
                  disabled={a.busy}
                  onPress={() =>
                    void a.run(async () => {
                      assertResult(
                        await supabase
                          .from("bm_rewards")
                          .update({ locked: !r.locked })
                          .eq("id", r.id)
                          .select("id")
                          .single(),
                      );
                      await list.invalidate("rewards", "rewardStatus");
                    })
                  }
                />
              </View>
            )}
          </>
        ) : affordable(r) ? (
          <>
            <Action
              label={
                claiming === r.id ? "Claiming…" : card?.button || "Claim · " + unit(r, r.cost ?? 0)
              }
              icon="Gift"
              disabled={a.busy}
              onPress={() => void a.run(() => claim(r))}
            />
          </>
        ) : short && !petition ? (
          <View className="flex-row">
            <SmallButton
              icon="HandHeart"
              label={"Ask " + his + " for it"}
              onPress={() => setAsking({ kind: "reward", id: r.id, title: r.title })}
            />
          </View>
        ) : null}
      </Card>
      </View>
    );
  }
  return (
    <AssignmentListScreen
      list={list}
      status={{ ready: d.ready && list.houseLoaded, error: d.error, retry: d.retry }}
      rows={rows}
      focus={focused?.state}
      subtitle={
        husband
          ? "What her points buy, and what she’s waiting on from you."
          : "What your points buy. Spend them on something wicked."
      }
      header={
        <>
          {/* Her balance; how it was earned is in System log → Points. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Points: " + points + ". Open System log"}
            onPress={() => router.push(to(R.systemLog, { category: "points" }))}
            className="flex-row items-center justify-between gap-3 rounded-3xl border border-border bg-secondary px-5 py-4 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <View className="gap-0.5">
              <Eyebrow>{husband ? "What " + her + "’s earned" : "Your little fortune"}</Eyebrow>
              <View className="flex-row items-baseline gap-2">
                <Figure value={points} size={32} className="text-secondary-foreground" />
                <Text className="text-h6 text-secondary-foreground">points</Text>
                <BalanceDelta value={points} />
              </View>
            </View>
            <View className="flex-row items-center gap-1">
              <Text className="text-caption text-secondary-foreground">System log</Text>
              <LucideIcon name="ChevronRight" className="h-4 w-4 text-secondary-foreground" />
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(to(R.favours, { tab: "favours" }))}
            className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <LucideIcon name="Gem" className="h-5 w-5 text-tertiary" />
            <View className="flex-1 gap-0.5">
              <Text className="text-h6">
                {husband ? "His rewards · from " + her : "His rewards · for " + his}
              </Text>
              <Text className="text-caption text-muted-foreground">
                {husband
                  ? "You earn points from the tasks " +
                    her +
                    " sets you and spend them on what she offers."
                  : his + " earns points from the tasks you set and spends them on what you offer."}
              </Text>
            </View>
            <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
          </Pressable>
          <ProposalSection
            proposals={d.proposals}
            requesterId={wifeId}
            onOpen={(p) => setProposalId(p.id)}
            onNew={() => setProposing(true)}
          />
          {pendingClaims.length > 0 && (
            <View className="gap-2">
              <View className="gap-0.5">
                <Text accessibilityRole="header" className="text-h4">
                  Pending Rewards
                </Text>
                <Text className="text-caption leading-5 text-muted-foreground">
                  {husband
                    ? doneStep
                      ? "Claimed by " +
                        her +
                        " and paid for. She redeems each with her instructions; once she marks one done, leave your feedback and mark it complete."
                      : "Claimed by " + her + " and paid for. Yours to deliver."
                    : doneStep
                      ? "Claimed and paid for. Redeem one to tell " + his + " how you want it, then mark it done."
                      : "Claimed and paid for. Waiting for " + his + " to deliver."}
                </Text>
              </View>
              {pendingClaims.map((c) => {
                const title = d.rewards.find((x) => x.id === c.reward_id)?.title ?? "Reward";
                const mine = c.claimed_by === me;
                const button = stepButton(c, title);
                return (
                  <View
                    key={c.id}
                    className="gap-2 rounded-2xl border border-tertiary/40 bg-card px-4 py-3"
                  >
                    <View className="flex-row items-center justify-between gap-3">
                      <Text className="flex-1 text-h6" numberOfLines={2}>
                        {title}
                      </Text>
                      <Text className="text-h6 text-tertiary">{unit(c, c.cost)}</Text>
                    </View>
                    <Text className="text-caption text-muted-foreground">
                      {claimLine(c, doneStep, mine, mine ? his : her)}
                    </Text>
                    {c.status === "claimed" && (
                      <ClaimWords
                        label={mine ? "Your instructions" : "How " + her + " wants it"}
                        text={c.redeem_note ?? ""}
                        where={"Rewards › " + title}
                      />
                    )}
                    {!!button && <View className="flex-row">{button}</View>}
                    {/* Pending completion and hers: one tap tells him she's having it now. */}
                    {mine && c.status === "claimed" && (
                      <InitiateButton type="claim" itemId={c.id} title={title} />
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </>
      }
      filters={REWARD_FILTERS}
      emptyTitle={husband ? "Nothing to tempt " + her + " yet." : "Nothing to earn yet."}
      after={
        <>
          <PetitionSheet
            target={asking}
            onClose={() => setAsking(null)}
            onDone={(message) => {
              setAsking(null);
              a.setMessage(message);
            }}
          />
          <ProposeSheet
            open={proposing}
            onClose={() => setProposing(false)}
            onDone={(message) => {
              setProposing(false);
              a.setMessage(message);
            }}
          />
          <ProposalSheet
            proposal={proposal}
            onClose={() => {
              setProposalId(null);
              if (linkedProposal) list.clearItem();
            }}
            onDone={(message) => {
              setProposalId(null);
              if (linkedProposal) list.clearItem();
              a.setMessage(message);
            }}
          />
          <ClaimSheet
            target={sheet}
            onClose={() => setSheet(null)}
            onDone={(message) => {
              setSheet(null);
              a.setMessage(message);
            }}
          />
        </>
      }
      renderItem={(r, index) => {
        const heading =
          index === 0 || rows[index - 1].stream !== r.stream
            ? streamInfo(r.stream ?? "life")
            : null;
        if (!heading) return renderCard(r);
        return (
          <View className="gap-3">
            <View className={"gap-0.5" + (index ? " mt-2" : "")}>
              <View className="flex-row items-center gap-2">
                <LucideIcon
                  name={r.stream === "pet" ? "PawPrint" : "Gem"}
                  className="h-4 w-4 text-tertiary"
                />
                <Text accessibilityRole="header" className="text-h4">
                  {heading.title}
                </Text>
              </View>
              <Text className="text-caption leading-5 text-muted-foreground">
                {heading.caption}
              </Text>
            </View>
            {renderCard(r)}
          </View>
        );
      }}
    />
  );
}
