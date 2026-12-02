import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  Action,
  Choice,
  ErrorBox,
  Field,
  Hint,
  Section,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import { ClaimWords } from "./reward-claims";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type Proposal,
  PROPOSAL_TEXT_MAX,
  PROPOSAL_TITLE_MAX,
  decideProposal,
  isOpenProposal,
  originalOf,
  proposalStep,
  proposeReward,
  respondProposal,
} from "~/lib/bm/reward-proposals";

const PRICES = ["10", "25", "50", "100"];
const priceOf = (cost: number, currency: string) =>
  cost + (currency === "tokens" ? (cost === 1 ? " Pet Token" : " Pet Tokens") : " pts");
const lower = (iso: string) =>
  formatWhen(iso).replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());
const SETS = ["proposals", "needs", "rewards", "rewardStatus", "balances", "ledger"] as const;

/** Who asked and who gives, in the titles the couple chose. */
function useNames(p: Pick<Proposal, "requested_by"> | null | undefined) {
  const bm = useBM();
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const askerIsHer = !!p?.requested_by && p.requested_by === wifeId;
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  return { askerIsHer, asker: askerIsHer ? her : his, giver: askerIsHer ? his : her };
}

/** A whole number from a price field, or NaN. */
const toPrice = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);

/**
 * "Request a new reward": the one who wants it names it, describes it, sets a price (she may pay
 * in Pet Tokens) and adds a note. It goes to the partner who'd give it; nothing is paid. Once
 * approved it becomes a normal reward on the requester's list, claimed like any other.
 */
export function ProposeSheet({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const wife = bm.relationship?.role === "wife";
  const giver = wife ? husbandTitle(bm.relationship) : wifeTitle(bm.relationship);
  const request = useRef(randomUUID());
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("25");
  const [currency, setCurrency] = useState<"points" | "tokens">("points");
  const [note, setNote] = useState("");
  // A fresh form (and request id) each time it opens.
  useEffect(() => {
    if (!open) return;
    request.current = randomUUID();
    setTitle("");
    setDescription("");
    setPrice("25");
    setCurrency("points");
    setNote("");
    a.clear();
  }, [open]);
  const custom = !PRICES.includes(price);
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Request a new reward" title="Something you’d love">
      <Hint>
        {"Dream it up and " +
          giver +
          " decides: approve it, change it or say not this time. Once approved it joins your rewards, ready to claim whenever you like."}
      </Hint>
      <Field
        label="What is it?"
        value={title}
        onChange={setTitle}
        maxLength={PROPOSAL_TITLE_MAX}
        placeholder={wife ? "A slow bath he runs for me" : "She picks my outfit tonight"}
      />
      <Field
        label="Details (optional)"
        value={description}
        onChange={setDescription}
        multiline
        maxLength={PROPOSAL_TEXT_MAX}
        placeholder="How you picture it…"
      />
      {wife && (
        <Choice
          label="Pay in"
          choices={["points", "tokens"]}
          value={currency}
          onChange={(v) => setCurrency(v as "points" | "tokens")}
          display={(v) => (v === "tokens" ? "Pet Tokens" : "Points")}
        />
      )}
      <Choice
        label="Price"
        choices={[...PRICES, "Other"]}
        value={custom ? "Other" : price}
        onChange={(v) => setPrice(v === "Other" ? "" : v)}
      />
      {custom && (
        <Field label="Your price" value={price} onChange={setPrice} keyboard="numeric" maxLength={7} />
      )}
      <Field
        label={"A note for " + giver + " (optional)"}
        value={note}
        onChange={setNote}
        multiline
        maxLength={PROPOSAL_TEXT_MAX}
        placeholder="Because I’ve been so good…"
      />
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Sending…" : "Send to " + giver + " for approval"}
        icon="Send"
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            await proposeReward({
              requestId: request.current,
              title,
              description,
              cost: toPrice(price),
              currency,
              note,
            });
            await invalidate("proposals", "needs");
            onDone("Sent. " + giver + " decides whether it becomes one of your rewards.");
          })
        }
      />
    </Sheet>
  );
}

/**
 * One request, for whoever is looking: the giver approves, changes (a counter-offer) or declines;
 * the requester accepts or turns down a change, or withdraws a pending request.
 */
export function ProposalSheet({
  proposal,
  onClose,
  onDone,
}: {
  proposal: Proposal | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const names = useNames(proposal);
  const step = proposal ? proposalStep(proposal, bm.session?.user.id) : null;
  const [mode, setMode] = useState<"view" | "change">("view");
  const [note, setNote] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  useEffect(() => {
    setMode("view");
    setNote("");
    setTitle(proposal?.title ?? "");
    setDescription(proposal?.description ?? "");
    setPrice(String(proposal?.cost ?? ""));
    a.clear();
  }, [proposal?.id, proposal?.status]);
  if (!proposal) return null;
  const was = originalOf(proposal);
  const her = names.askerIsHer;
  const run = (task: () => Promise<unknown>, message: string) =>
    void a.run(async () => {
      await task();
      await invalidate(...SETS);
      onDone(message);
    });
  return (
    <Sheet
      open
      onClose={onClose}
      eyebrow={step === "decide" ? names.asker + " asks for" : "Reward request"}
      title={proposal.title}
    >
      <View className="flex-row flex-wrap items-center gap-2">
        <View className="flex-row items-center gap-1 rounded-full border border-tertiary/50 bg-tertiary/15 px-2.5 py-1">
          <LucideIcon name="Gem" className="h-3.5 w-3.5 text-tertiary" />
          <Text className="text-caption text-tertiary">{priceOf(proposal.cost, proposal.currency)}</Text>
        </View>
        <Text className="text-caption text-muted-foreground">
          {(proposal.status === "countered" ? "Changed " : "Asked ") + lower(proposal.updated_at)}
        </Text>
      </View>
      {!!proposal.description && <Hint>{proposal.description}</Hint>}
      {!!was && (
        <Text className="text-caption text-muted-foreground">
          {"First asked as “" + was.title + "” for " + priceOf(was.cost, proposal.currency)}
        </Text>
      )}
      <ClaimWords label={"In " + names.asker + "’s words"} text={proposal.note} />
      {proposal.status === "countered" && (
        <ClaimWords label={names.giver + "’s note"} text={proposal.decision_note} />
      )}

      {step === "decide" && mode === "view" && (
        <>
          <Field
            label={"A word for " + names.asker + "? (optional)"}
            value={note}
            onChange={setNote}
            multiline
            maxLength={PROPOSAL_TEXT_MAX}
            placeholder={her ? "Granted, my good girl…" : "Granted…"}
          />
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Approve — add it to " + (her ? "her" : "his") + " rewards"}
            icon="Check"
            disabled={a.busy}
            onPress={() =>
              run(
                () => decideProposal(proposal.id, "approve", note),
                "Approved. It’s on " + (her ? "her" : "his") + " rewards now, ready to claim.",
              )
            }
          />
          <View className="flex-row flex-wrap gap-2">
            <SmallButton icon="Pencil" label="Change it" disabled={a.busy} onPress={() => setMode("change")} />
            <SmallButton
              icon="X"
              label="Not this time"
              disabled={a.busy}
              onPress={() =>
                run(() => decideProposal(proposal.id, "decline", note), "Declined. Nothing was added.")
              }
            />
          </View>
        </>
      )}

      {step === "decide" && mode === "change" && (
        <>
          <Hint>{"Your changes go back to " + names.asker + " to accept or turn down."}</Hint>
          <Field label="Name" value={title} onChange={setTitle} maxLength={PROPOSAL_TITLE_MAX} />
          <Field
            label="Details"
            value={description}
            onChange={setDescription}
            multiline
            maxLength={PROPOSAL_TEXT_MAX}
          />
          <Field label="Price" value={price} onChange={setPrice} keyboard="numeric" maxLength={7} />
          <Field
            label={"Why the change? (optional)"}
            value={note}
            onChange={setNote}
            multiline
            maxLength={PROPOSAL_TEXT_MAX}
          />
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Sending…" : "Send the changes"}
            icon="Send"
            disabled={a.busy}
            onPress={() => {
              const cost = toPrice(price);
              if (!Number.isInteger(cost) || cost < 1) {
                void a.run(async () => {
                  throw new Error("Set a price of at least 1.");
                });
                return;
              }
              run(
                () =>
                  decideProposal(proposal.id, "modify", note, {
                    title: title !== proposal.title ? title : undefined,
                    description: description !== proposal.description ? description : undefined,
                    cost: cost !== proposal.cost ? cost : undefined,
                  }),
                "Changes sent. " + names.asker + " decides if it’s a deal.",
              );
            }}
          />
          <View className="flex-row">
            <SmallButton icon="Undo2" label="Never mind" disabled={a.busy} onPress={() => setMode("view")} />
          </View>
        </>
      )}

      {step === "answer" && (
        <>
          <Hint>{names.giver + " changed it. Accept and it joins your rewards at these terms."}</Hint>
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Accept the changes"}
            icon="Check"
            disabled={a.busy}
            onPress={() =>
              run(() => respondProposal(proposal.id, true), "Deal. It’s on your rewards now, ready to claim.")
            }
          />
          <Action
            secondary
            label="Turn it down"
            disabled={a.busy}
            onPress={() => run(() => respondProposal(proposal.id, false), "Turned down. Nothing was added.")}
          />
        </>
      )}

      {step === "withdraw" && (
        <>
          <Hint>{"Waiting for " + names.giver + " to decide."}</Hint>
          <ErrorBox message={a.error} />
          <SmallButton
            icon="Undo2"
            label="Withdraw it"
            disabled={a.busy}
            onPress={() => run(() => respondProposal(proposal.id, false), "Withdrawn.")}
          />
        </>
      )}

      {!step && (
        <Hint>
          {proposal.status === "approved"
            ? "Approved — it’s one of the rewards now."
            : proposal.status === "declined"
              ? names.giver + " said not this time."
              : proposal.status === "withdrawn"
                ? "Withdrawn."
                : "Waiting for " + (proposal.status === "countered" ? names.asker : names.giver) + "."}
        </Hint>
      )}
    </Sheet>
  );
}

/**
 * The requests one partner made (her requests on Rewards, his on His rewards): open ones with
 * whose move it is, the latest "not this time", and — for the requester — the button to ask.
 */
export function ProposalSection({
  proposals,
  requesterId,
  onOpen,
  onNew,
}: {
  proposals: Proposal[];
  requesterId: string | undefined;
  onOpen: (p: Proposal) => void;
  onNew: () => void;
}) {
  const bm = useBM();
  const me = bm.session?.user.id;
  const mine = !!me && me === requesterId;
  const theirs = proposals.filter((p) => !!requesterId && p.requested_by === requesterId);
  const open = theirs.filter(isOpenProposal).sort((x, y) => x.created_at.localeCompare(y.created_at));
  const names = useNames(theirs[0] ?? { requested_by: requesterId ?? null });
  // Their latest request was turned down in the last week: say so once.
  const lastNo = theirs.find(
    (p) => p.status === "declined" && Date.now() - new Date(p.updated_at).getTime() < 7 * 864e5,
  );
  if (!mine && !open.length) return null;
  return (
    <Section title={mine ? "Your requests" : names.asker + "’s requests"}>
      {open.map((p) => {
        const step = proposalStep(p, me);
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={"Open request: " + p.title}
            onPress={() => onOpen(p)}
            className={
              "flex-row items-center gap-3 rounded-2xl px-4 py-3 active:opacity-80 " +
              (step === "decide" || step === "answer" ? "bg-taskOpen" : "border border-tertiary/40 bg-card")
            }
          >
            <LucideIcon
              name={step === "decide" || step === "answer" ? "HandHeart" : "Hourglass"}
              className={
                "h-5 w-5 " +
                (step === "decide" || step === "answer" ? "text-taskOpen-foreground" : "text-tertiary")
              }
            />
            <View className="flex-1">
              <Text
                className={"text-h6 " + (step === "decide" || step === "answer" ? "text-taskOpen-foreground" : "")}
              >
                {p.title}
              </Text>
              <Text
                className={
                  "text-caption " +
                  (step === "decide" || step === "answer"
                    ? "text-taskOpen-foreground opacity-90"
                    : "text-muted-foreground")
                }
              >
                {priceOf(p.cost, p.currency) +
                  " · " +
                  (step === "decide"
                    ? "approve, change or decline"
                    : step === "answer"
                      ? names.giver + " changed it — your answer"
                      : p.status === "countered"
                        ? "changed — waiting for " + names.asker
                        : "waiting for " + names.giver)}
              </Text>
            </View>
            <LucideIcon
              name="ChevronRight"
              className={
                "h-4 w-4 " +
                (step === "decide" || step === "answer" ? "text-taskOpen-foreground" : "text-muted-foreground")
              }
            />
          </Pressable>
        );
      })}
      {!!lastNo && mine && (
        <Text className="text-caption italic leading-5 text-muted-foreground">
          {names.giver +
            " said not this time to “" +
            lastNo.title +
            "”" +
            (lastNo.decision_note ? ": “" + lastNo.decision_note + "”" : ".")}
        </Text>
      )}
      {mine && (
        <Action icon="Sparkles" label="Request a new reward" onPress={onNew} secondary={open.length > 0} />
      )}
    </Section>
  );
}
