import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Action, ErrorBox, Field, Hint, Sheet, Text, formatWhen, useAction } from "./ui";
import { Chip } from "./review";
import { useBM } from "~/lib/bm/provider";
import { useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type Claim,
  CLAIM_WORDS_MAX,
  completeClaim,
  decideClaim,
  markClaimDone,
  redeemClaim,
} from "~/lib/bm/reward-claims";

/** "today 9:30 PM" for the middle of a sentence. */
const lower = (iso: string) =>
  formatWhen(iso).replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());
const priceOf = (c: Pick<Claim, "cost" | "currency">) =>
  c.cost + (c.currency === "tokens" ? (c.cost === 1 ? " Pet Token" : " Pet Tokens") : " pts");

/** Who claimed a reward and who gives it, in the titles the couple chose. */
export function useClaimNames(claim: Pick<Claim, "claimed_by"> | null | undefined) {
  const bm = useBM();
  const me = bm.session?.user.id;
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const claimerIsHer = !!claim?.claimed_by && claim.claimed_by === wifeId;
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  return {
    mine: !!me && claim?.claimed_by === me,
    claimerIsHer,
    claimer: claimerIsHer ? her : his,
    giver: claimerIsHer ? his : her,
  };
}

/**
 * One line on an open claim for whoever is looking: when it was claimed or marked done, and what
 * it waits for. `partner` is the other one's title.
 */
export function claimLine(c: Claim, doneStep: boolean, mine: boolean, partner: string) {
  if (c.status === "requested")
    return mine
      ? "Asked " + lower(c.claimed_at) + " · waiting for " + partner + " to approve"
      : partner + " asked for it " + lower(c.claimed_at) + " · approve or decline";
  if (c.status === "done") {
    const at = lower(c.done_at ?? c.claimed_at);
    return mine
      ? "Marked done " + at + " · waiting for " + partner + "’s feedback"
      : partner + " marked it done " + at + " · your feedback";
  }
  if (c.timer_due_at)
    return mine ? "Mark it done once you’ve had it" : partner + " will mark it done";
  if (!doneStep) return "Pending · claimed " + lower(c.claimed_at);
  if (c.redeemed_at)
    return mine
      ? "Redeemed " + lower(c.redeemed_at) + " · mark it done once you’ve had it"
      : partner + " redeemed it " + lower(c.redeemed_at) + " · make it happen";
  return mine
    ? "Pending completion · redeem it when you’re ready"
    : "Pending completion · waiting for " + partner + "’s redemption instructions";
}

/** When it was claimed or marked done — for cards, whose own line already says what's next. */
export const claimWhen = (c: Claim) =>
  c.status === "requested"
    ? "Asked " + lower(c.claimed_at)
    : c.status === "done"
      ? "Marked done " + lower(c.done_at ?? c.claimed_at)
      : c.redeemed_at
        ? "Redeemed " + lower(c.redeemed_at)
        : "Claimed " + lower(c.decided_at ?? c.claimed_at);

/** The claimer's note or the giver's feedback, quoted. Nothing when there are no words. */
export function ClaimWords({ label, text, where }: { label: string; text: string; where?: string }) {
  if (!text) return null;
  return (
    <View className="gap-1 border-l-2 border-tertiary/60 pl-3">
      <Text className="text-caption tracking-[1.5px] uppercase text-tertiary">{label}</Text>
      <Text quote={where ?? true} className="text-body italic leading-6 text-foreground">
        {"“" + text + "”"}
      </Text>
    </View>
  );
}

/** Optional words on marking it done. */
const doneLines = (giver: string) => [
  "Worth every point.",
  "Loved every second.",
  "Thank you, " + giver + ".",
];
/** Starters for redemption instructions; a tap adds the line to the box. */
const redeemLines = ["Tonight, please.", "This weekend.", "Surprise me.", "Right now."];
/** The giver's quick feedback, by who claimed it. */
const feedbackLines = (claimerIsHer: boolean, claimer: string) =>
  claimerIsHer
    ? ["Good girl. You earned it.", "My pleasure. Always.", "Thank me properly later."]
    : ["You earned it, " + claimer + ".", "My pleasure. Always.", "Thank me properly later."];

export type ClaimTarget = { claim: Claim; title: string };

/**
 * The steps after a request, in one sheet (backend contract reward-done): the giver approves (the
 * points come off then) or declines it; while it's pending completion the claimer redeems it (sends
 * the giver how they want it, again to change it); the claimer marks it done, with an optional word, and it
 * goes to the giver; the giver leaves feedback (a quick line or their own words) and marks it
 * complete. Opened from Pending on Rewards and His rewards. The server decides who may do what,
 * and repeats change nothing.
 */
export function ClaimSheet({
  target,
  onClose,
  onDone,
}: {
  target: ClaimTarget | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const claim = target?.claim;
  const names = useClaimNames(claim);
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  // The claimer's pending claim opens on Redeem until it's redeemed, then on Mark it done; a link
  // switches between the two.
  const [swap, setSwap] = useState<"redeem" | "done" | null>(null);
  const mode = !claim
    ? null
    : claim.status === "requested" && !names.mine
      ? "decide"
      : claim.status === "claimed" && names.mine
        ? (swap ?? (claim.redeemed_at || claim.timer_due_at ? "done" : "redeem"))
        : claim.status === "done" && !names.mine
          ? "feedback"
          : "waiting";
  const [answer, setAnswer] = useState("");
  const lines =
    mode === "feedback" ? feedbackLines(names.claimerIsHer, names.claimer) : doneLines(names.giver);
  const [pick, setPick] = useState<string | null>(null);
  const [own, setOwn] = useState(false);
  const [words, setWords] = useState("");
  const [how, setHow] = useState("");
  // Fresh for each claim: feedback starts on its first line (visible, so one tap sends it).
  useEffect(() => {
    setSwap(null);
    setHow(claim?.redeem_note ?? "");
  }, [claim?.id]);
  useEffect(() => {
    setPick(mode === "feedback" ? lines[0] : null);
    setOwn(false);
    setWords("");
    setAnswer("");
    a.clear();
  }, [claim?.id, mode]);

  function decide(approve: boolean) {
    if (!claim || a.busy) return;
    void a.run(async () => {
      await decideClaim(claim.id, approve, answer);
      await invalidate("rewards", "needs", "activity", "rewardStatus", "balances", "ledger");
      onDone(
        approve
          ? "Approved — it’s " + (names.claimerIsHer ? "hers" : "his") + " now, and the points are paid."
          : "Declined. " + names.claimer + " keeps " + (names.claimerIsHer ? "her" : "his") + " points.",
      );
    });
  }

  function redeem() {
    const rid = bm.relationship?.relationship_id;
    if (!claim || !rid || a.busy) return;
    void a.run(async () => {
      const how_ = await redeemClaim(rid, claim, target?.title ?? "Reward", how);
      await invalidate("rewards", "needs", "activity", "rewardStatus", "notifications");
      onDone(
        how_ === "alert"
          ? "Sent to " + names.giver + "’s Inbox. Mark it done once you’ve had it."
          : "Sent — " + names.giver + " has your instructions. Mark it done once you’ve had it.",
      );
    });
  }

  function send() {
    if (!claim || a.busy) return;
    const text = own ? words.trim() : (pick ?? "");
    void a.run(async () => {
      if (mode === "feedback") {
        if (!text) throw new Error("Write your feedback, or pick a line above.");
        await completeClaim(claim.id, text);
      } else await markClaimDone(claim.id, text);
      // The lists, the queue and the history come from the server again before the sheet closes.
      await invalidate("rewards", "needs", "activity", "rewardStatus", "balances", "ledger", "tokens");
      onDone(
        mode === "feedback"
          ? "Complete. Your words are on their way to " + names.claimer + "."
          : "Marked done — it’s with " + names.giver + " for feedback.",
      );
    });
  }

  return (
    <Sheet
      open={!!target}
      onClose={onClose}
      eyebrow={
        mode === "decide"
          ? "Asked for"
          : mode === "feedback"
            ? "Your feedback"
            : mode === "done"
              ? "Mark it done"
              : mode === "redeem"
                ? "How do you want it?"
                : "Reward"
      }
      title={target?.title ?? "Reward"}
    >
      {!!claim && mode === "decide" && (
        <>
          <Text className="text-caption text-muted-foreground">
            {names.claimer + " asked for it " + lower(claim.claimed_at) + " · " + priceOf(claim)}
          </Text>
          <ClaimWords
            label={"In " + names.claimer + "’s words"}
            text={claim.request_note ?? ""}
          />
          <Hint>
            {"Approve it and " +
              priceOf(claim) +
              " come off " +
              (names.claimerIsHer ? "her" : "his") +
              " balance — then it’s yours to give. Decline and nothing is taken."}
          </Hint>
          <Field
            label={"A word for " + names.claimer + "? (optional)"}
            value={answer}
            onChange={setAnswer}
            multiline
            maxLength={CLAIM_WORDS_MAX}
            placeholder={names.claimerIsHer ? "Granted, because you begged so nicely…" : "Granted…"}
          />
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Approve · " + priceOf(claim)}
            icon="Check"
            disabled={a.busy}
            onPress={() => decide(true)}
          />
          <Action secondary label="Not this time" disabled={a.busy} onPress={() => decide(false)} />
        </>
      )}
      {!!claim && mode === "redeem" && (
        <>
          <Text className="text-caption text-muted-foreground">
            {"Claimed " +
              lower(claim.decided_at ?? claim.claimed_at) +
              " · " +
              priceOf(claim) +
              (claim.timer_refunded_at ? " refunded" : " paid · pending completion")}
          </Text>
          <Hint>
            {"Tell " +
              names.giver +
              " exactly how you want it — when, where, how. It shows up on " +
              (names.claimerIsHer ? "his" : "her") +
              " screen right away, and stays pending until you mark it done once you’ve had it."}
          </Hint>
          <View className="flex-row flex-wrap gap-2">
            {redeemLines.map((line) => (
              <Chip
                key={line}
                label={line}
                selected={how.includes(line)}
                onPress={() =>
                  setHow((h) =>
                    h.includes(line)
                      ? h.replace(line, "").replace(/\s{2,}/g, " ").trim()
                      : (h.trim() + " " + line).trim(),
                  )
                }
              />
            ))}
          </View>
          <Field
            label="Your redemption instructions"
            value={how}
            onChange={setHow}
            multiline
            maxLength={CLAIM_WORDS_MAX}
            placeholder={
              names.claimerIsHer
                ? "Tonight at nine. Bedroom, candles lit, and you take your time…"
                : "Tonight. You, that dress, and no excuses…"
            }
          />
          <ErrorBox message={a.error} />
          <Action
            label={
              a.busy
                ? "Sending…"
                : (claim.redeemed_at ? "Send new instructions to " : "Send to ") +
                  names.giver
            }
            icon="Send"
            disabled={a.busy || !how.trim()}
            onPress={redeem}
          />
          <Action
            secondary
            label="Already had it? Mark it done"
            disabled={a.busy}
            onPress={() => {
              a.clear();
              setSwap("done");
            }}
          />
        </>
      )}
      {!!claim && mode === "waiting" && (
        <Hint>
          {claim.status === "requested"
            ? "Asked. It’s waiting for " + names.giver + " to approve it."
            : claim.status === "done"
            ? "Marked done. It’s waiting for " + names.giver + "’s feedback."
            : claim.status === "fulfilled"
              ? "All done — " + names.giver + " has already marked it complete."
              : claim.redeemed_at
                ? names.claimer +
                  " redeemed it " +
                  lower(claim.redeemed_at) +
                  ". Make it happen — " +
                  (names.claimerIsHer ? "she" : "he") +
                  " marks it done afterwards."
                : "Pending completion. " +
                  names.claimer +
                  " sends you " +
                  (names.claimerIsHer ? "her" : "his") +
                  " redemption instructions when " +
                  (names.claimerIsHer ? "she’s" : "he’s") +
                  " ready."}
        </Hint>
      )}
      {!!claim && mode === "waiting" && claim.status === "claimed" && (
        <ClaimWords
          label={"How " + names.claimer + " wants it"}
          text={claim.redeem_note ?? ""}
        />
      )}
      {!!claim && (mode === "done" || mode === "feedback") && (
        <>
          <Text className="text-caption text-muted-foreground">
            {mode === "feedback"
              ? names.claimer + " marked it done " + lower(claim.done_at ?? claim.claimed_at)
              : "Claimed " + lower(claim.decided_at ?? claim.claimed_at) + " · " + priceOf(claim) + (claim.timer_refunded_at ? " refunded" : " paid")}
          </Text>
          {mode === "feedback" ? (
            <ClaimWords label={"In " + names.claimer + "’s words"} text={claim.done_note ?? ""} />
          ) : (
            <>
              <ClaimWords label="Your instructions" text={claim.redeem_note ?? ""} />
            <Hint>
              {"Had it? Mark it done and it goes to " +
                names.giver +
                " for " +
                (names.claimerIsHer ? "his" : "her") +
                " feedback. Nothing more comes off your balance."}
            </Hint>
            </>
          )}
          <View className="gap-2">
            <Text className="text-h6">
              {mode === "feedback"
                ? "Your words for " + names.claimer
                : "A word for " + names.giver + "? (optional)"}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {lines.map((line) => (
                <Chip
                  key={line}
                  label={line}
                  selected={!own && pick === line}
                  onPress={() => {
                    setOwn(false);
                    // Feedback always has a line chosen; a note can be left off.
                    setPick(pick === line && mode === "done" && !own ? null : line);
                  }}
                />
              ))}
              <Chip label="My own words" selected={own} onPress={() => setOwn(!own)} />
            </View>
          </View>
          {own && (
            <Field
              label={mode === "feedback" ? "Your feedback" : "Your note"}
              value={words}
              onChange={setWords}
              multiline
              maxLength={CLAIM_WORDS_MAX}
              placeholder={
                mode === "feedback"
                  ? names.claimerIsHer
                    ? "Good girl, because…"
                    : "You earned it, because…"
                  : "It was…"
              }
            />
          )}
          <ErrorBox message={a.error} />
          <Action
            label={
              mode === "feedback"
                ? a.busy
                  ? "Completing…"
                  : "Mark complete"
                : a.busy
                  ? "Sending…"
                  : "Mark it done · send to " + names.giver
            }
            icon={mode === "feedback" ? "CircleCheck" : "Send"}
            disabled={a.busy}
            onPress={send}
          />
          {mode === "feedback" && (
            <Hint>
              {"Your words go to " + names.claimer + ", and it leaves Pending for you both."}
            </Hint>
          )}
          {mode === "done" && (
            <Action
              secondary
              label={claim.redeemed_at ? "Change my instructions" : "Not yet — redeem it first"}
              disabled={a.busy}
              onPress={() => {
                a.clear();
                setSwap("redeem");
              }}
            />
          )}
        </>
      )}
    </Sheet>
  );
}

