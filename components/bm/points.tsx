import React, { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  Action,
  BalanceDelta,
  Card,
  Choice,
  ErrorBox,
  Hint,
  Eyebrow,
  Field,
  Figure,
  SmallButton,
  Text,
  formatWhen,
  useAction,
  Sheet,
  plural,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import {
  AdjustUnavailableError,
  adjustPoints,
  entryLabel,
  withRunningBalance,
  type LedgerRow,
} from "~/lib/bm/points";
import { useHouse } from "~/lib/bm/house";
import { wifeTitle } from "~/lib/bm/titles";
import { FeedList } from "./feed-parts";

/* ───────────────────────────── Points history ───────────────────────────── */

const LEDGER_ICON: Record<string, IconName> = {
  opening_balance: "Flag",
  habit_completed: "Sparkles",
  reward_claimed: "Gift",
  bonus: "Star",
  penance_deduction: "Gavel",
  correction: "Scale",
};
/** "Today 9:30 PM" / "Yesterday 8:05 AM" / "Mon 14 Oct, 9:30 PM". */
function stamp(iso: string) {
  const when = formatWhen(iso);
  if (/^(Today|Tomorrow|Yesterday) /.test(when)) return when;
  return (
    when +
    ", " +
    new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  );
}

/**
 * The Points Ledger, newest first, with a running balance after each entry. It is System log's
 * "Points" category: `top` is the log's heading and category chips. The ledger is
 * append-only: awards and redemptions come from approvals and claims; the Husband's bonuses and
 * corrections are new entries too. Nothing is ever edited or deleted.
 */
export function PointsLedger({ top }: { top: React.ReactNode }) {
  const bm = useBM();
  const d = useData("ledger", "balances", "tasks", "rewards");
  const { house } = useHouse();
  const pull = useAction();
  const [form, setForm] = useState<"bonus" | "correction" | null>(null);
  const [notice, setNotice] = useState("");
  const husband = bm.relationship?.role === "husband";
  const her = wifeTitle(bm.relationship);
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  // Her balance (bm_balances) is the sum of HER ledger lines, so the running total is too.
  const balance = d.balances?.wife?.points ?? 0;
  const rows = useMemo(
    () =>
      wifeId
        ? withRunningBalance((d.ledger as LedgerRow[]).filter((r) => r.user_id === wifeId))
        : [],
    [d.ledger, wifeId],
  );
  const lookups = useMemo(
    () => ({
      occurrences: new Map(d.occurrences.map((o) => [o.id, o.habit_id])),
      habits: new Map(d.habits.map((h) => [h.id, h.title])),
      claims: new Map(d.claims.map((c) => [c.id, c.reward_id])),
      rewards: new Map(d.rewards.map((r) => [r.id, r.title])),
    }),
    [d.occurrences, d.habits, d.claims, d.rewards],
  );
  function reasonFor(row: LedgerRow) {
    const habitId = row.occurrence_id ? lookups.occurrences.get(row.occurrence_id) : undefined;
    const habit = habitId ? lookups.habits.get(habitId) : undefined;
    const rewardId = row.claim_id ? lookups.claims.get(row.claim_id) : undefined;
    const reward = rewardId ? lookups.rewards.get(rewardId) : undefined;
    return (
      habit ||
      reward ||
      row.note?.trim() ||
      (row.reason === "habit_completed"
        ? "A Good Girl task"
        : row.reason === "reward_claimed"
          ? "A reward"
          : entryLabel(row))
    );
  }
  const heading = (
    <>
      {top}
      <Hint>
        {husband
          ? "Every point she’s earned and spent, line by line."
          : "Every point you’ve earned and spent, line by line."}
      </Hint>
    </>
  );
  return (
    <FeedList
      status={d}
      loadingHeader={heading}
      data={rows}
      keyExtractor={(x) => String(x.row.id)}
      onRefresh={() => void pull.run(() => bm.refresh())}
      refreshing={pull.busy}
      contentContainerClassName="pt-6 px-5 pb-12 w-full max-w-2xl self-center gap-2"
      header={
        <>
          {heading}
          <Card glow>
            <Eyebrow>{husband ? her + "’s balance" : "Your balance"}</Eyebrow>
            <View className="flex-row items-baseline gap-2">
              <Figure value={balance} size={40} className="text-secondary-foreground" />
              <Text className="text-h5 text-secondary-foreground">points</Text>
              <BalanceDelta value={balance} />
            </View>
            <Text className="text-caption leading-5 text-secondary-foreground">
              Nothing here is ever edited or erased — every change is a new line.
            </Text>
          </Card>
          {husband && (
            <View className="flex-row flex-wrap gap-2">
              <SmallButton
                icon="Star"
                label={"Bonus +" + house.economy.bonusPoints}
                accessibilityLabel={"Give " + her + " a bonus"}
                onPress={() => {
                  setNotice("");
                  setForm("bonus");
                }}
              />
              <SmallButton
                icon="Scale"
                label="Correction"
                accessibilityLabel="Correct the ledger"
                onPress={() => {
                  setNotice("");
                  setForm("correction");
                }}
              />
            </View>
          )}
          {!!notice && (
            <View className="flex-row items-center gap-2">
              <LucideIcon name="CircleCheck" className="h-4 w-4 text-success" />
              <Text className="flex-1 text-body text-success">{notice}</Text>
            </View>
          )}
          <ErrorBox message={d.error || bm.error || pull.error} />
        </>
      }
      empty="No points yet. Be good — it pays."
      renderItem={({ item: { row, balance } }) => (
        <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
          <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
            <LucideIcon
              name={LEDGER_ICON[row.kind || row.reason] ?? LEDGER_ICON[row.reason] ?? "Gem"}
              className="h-4 w-4 text-secondary-foreground"
            />
          </View>
          <View className="flex-1 gap-0.5">
            <Text className="text-h6" numberOfLines={2}>
              {reasonFor(row)}
            </Text>
            <Text className="text-caption text-muted-foreground" numberOfLines={1}>
              {entryLabel(row) + " · " + stamp(row.created_at)}
            </Text>
          </View>
          <View className="items-end gap-0.5">
            <Figure
              size={18}
              className={row.amount >= 0 ? "text-success" : "text-tertiary"}
              value={(row.amount >= 0 ? "+" : "−") + Math.abs(row.amount)}
            />
            <Text
              className="text-caption text-muted-foreground"
              accessibilityLabel={"Balance after: " + balance}
            >
              {"= " + balance}
            </Text>
          </View>
        </View>
      )}
    >
      {husband && (
        <Sheet
          open={!!form}
          onClose={() => setForm(null)}
          eyebrow="Points history"
          title={form === "bonus" ? "A bonus for " + her : "Correct the ledger"}
        >
          {!!form && (
            <AdjustForm
              key={form}
              kind={form}
              onDone={(message) => {
                setForm(null);
                setNotice(message);
              }}
            />
          )}
        </Sheet>
      )}
    </FeedList>
  );
}

/** Husband only. One stable key per opened form, so a double tap or retry never adds twice. */
function AdjustForm({
  kind,
  onDone,
}: {
  kind: "bonus" | "correction";
  onDone: (message: string) => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const { house } = useHouse();
  const a = useAction();
  const key = useRef(kind + ":" + randomUUID());
  const her = wifeTitle(bm.relationship);
  const [amount, setAmount] = useState(kind === "bonus" ? String(house.economy.bonusPoints) : "");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [note, setNote] = useState("");
  const [unavailable, setUnavailable] = useState("");
  async function submit() {
    const rid = bm.relationship?.relationship_id;
    if (!rid) throw new Error("Sign in to your relationship again.");
    const n = Number(amount.trim());
    if (!Number.isInteger(n) || n < 1 || n > 10000)
      throw new Error("Use a whole number of points from 1 to 10,000.");
    if (kind === "correction" && !note.trim())
      throw new Error("Say why — every correction needs a reason.");
    const signed = kind === "correction" && direction === "remove" ? -n : n;
    setUnavailable("");
    try {
      await adjustPoints({
        relationshipId: rid,
        kind,
        amount: signed,
        note: note.trim() || "Bonus",
        key: key.current,
      });
    } catch (e) {
      if (e instanceof AdjustUnavailableError) {
        setUnavailable(e.message);
        return;
      }
      throw e;
    }
    // The new line and her balance come straight from the server.
    await invalidate("ledger", "balances", "activity");
    onDone(
      kind === "bonus"
        ? "+" + plural(n, "point") + " for " + her + ". Good girl."
        : "Correction added: " + (signed > 0 ? "+" : "−") + plural(n, "point") + ".",
    );
  }
  return (
    <>
      <Hint>
        {kind === "bonus"
          ? "A little extra for being so good. It lands in " + her + "’s balance straight away."
          : "Fix a mistake with a new line that adds or takes away points. The original entry stays exactly as it was."}
      </Hint>
      {kind === "correction" && (
        <Choice
          label="Direction"
          choices={["add", "remove"]}
          display={(x) => (x === "add" ? "Add points" : "Take points away")}
          value={direction}
          onChange={(x) => setDirection(x as "add" | "remove")}
        />
      )}
      <Field
        label="Points"
        keyboard="numeric"
        value={amount}
        onChange={(v) => setAmount(v.replace(/[^0-9]/g, ""))}
        maxLength={5}
        placeholder="10"
      />
      <Field
        label={kind === "bonus" ? "Why she earned it (optional)" : "Reason (required)"}
        value={note}
        onChange={setNote}
        maxLength={300}
        multiline
        placeholder={
          kind === "bonus" ? "For being such a good girl today" : "e.g. Claimed twice by mistake"
        }
      />
      {!!unavailable && (
        <View className="flex-row items-start gap-2.5 rounded-2xl bg-muted p-3">
          <LucideIcon name="Hourglass" className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <Text className="flex-1 text-body leading-6 text-muted-foreground">{unavailable}</Text>
        </View>
      )}
      <ErrorBox message={a.error} />
      <Action
        label={
          a.busy
            ? "Adding…"
            : kind === "bonus"
              ? "Give " + her + " the bonus"
              : "Add the correction"
        }
        icon={kind === "bonus" ? "Star" : "Scale"}
        disabled={a.busy}
        onPress={() => void a.run(submit)}
      />
      <Text className="text-caption leading-5 text-muted-foreground">
        Every change is a new ledger entry. Nothing is ever edited or deleted.
      </Text>
    </>
  );
}
