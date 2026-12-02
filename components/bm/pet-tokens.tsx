import React, { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  Action,
  BalanceDelta,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Figure,
  Hint,
  Loading,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";

/** Why tokens moved (bm_pet_token_ledger.reason). */
const REASON: Record<string, { label: string; icon: IconName }> = {
  reminder: { label: "Locked reminder done", icon: "ListChecks" },
  paw_coins: { label: "Paw coins carried over", icon: "Coins" },
  pet_purchase: { label: "Wardrobe", icon: "Shirt" },
  pet_reward: { label: "Pet-care reward", icon: "Gift" },
  adjustment: { label: "His adjustment", icon: "Scale" },
};
const FIRST = 6;

/**
 * Her Pet Tokens (switched couples, contract B12): the balance, where they came from and went,
 * and his lever to give or take some with a reason. Tokens are earned only from her locked
 * reminders and spent only on pet things; points never touch them.
 */
export function PetTokens({ petName }: { petName: string }) {
  const bm = useBM();
  const d = useData("balances", "tokens");
  const wife = bm.relationship?.role === "wife";
  const wifeId = bm.relationship?.members?.find((m) => m.role === "wife")?.user_id;
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const balance = d.balances?.wife?.petTokens ?? 0;
  const [open, setOpen] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [all, setAll] = useState(false);
  if (!d.ready) return <Loading error={d.error} onRetry={d.retry} rows={1} />;
  const rows = d.tokens
    .filter((t) => !wifeId || !t.user_id || t.user_id === wifeId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const earned = rows.filter((t) => t.amount > 0).reduce((n, t) => n + t.amount, 0);
  const spent = rows.filter((t) => t.amount < 0).reduce((n, t) => n - t.amount, 0);
  return (
    <View className="gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Pet Tokens: " + balance + ". " + (open ? "Hide" : "Show") + " history"}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        className="flex-row items-center justify-between gap-3 rounded-3xl border border-border bg-secondary px-5 py-3 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <View className="gap-0.5">
          <Eyebrow>Pet Tokens</Eyebrow>
          <View className="flex-row items-baseline gap-2">
            <Figure value={balance} size={30} className="text-secondary-foreground" />
            <Text className="text-h6 text-secondary-foreground">
              {balance === 1 ? "token" : "tokens"}
            </Text>
            <BalanceDelta value={balance} />
          </View>
        </View>
        <View className="items-end gap-0.5">
          <Text className="text-caption text-muted-foreground">{earned + " earned"}</Text>
          <Text className="text-caption text-muted-foreground">{spent + " spent"}</Text>
          <LucideIcon
            name={open ? "ChevronUp" : "ChevronDown"}
            className="h-4 w-4 text-muted-foreground"
          />
        </View>
      </Pressable>
      {open && (
        <View className="gap-3">
          <Hint>
            {wife
              ? "Every locked reminder you tick pays its tokens. They only buy treats and outfits for " +
                petName +
                "."
              : her +
                " earns them from the reminders you lock, and spends them only on " +
                petName +
                "."}
          </Hint>
          {rows.length ? (
            <View className="overflow-hidden rounded-2xl border border-border bg-card">
              {(all ? rows : rows.slice(0, FIRST)).map((t, i) => {
                const r = REASON[t.reason] ?? { label: "Pet Tokens", icon: "PawPrint" };
                return (
                  <View
                    key={t.id}
                    className={
                      "flex-row items-center gap-3 px-4 py-3" + (i ? " border-t border-border" : "")
                    }
                  >
                    <LucideIcon name={r.icon} className="h-4 w-4 text-secondary-foreground" />
                    <View className="flex-1 gap-0.5">
                      <Text className="text-h6" numberOfLines={1}>
                        {t.reason === "adjustment" ? his + "’s adjustment" : r.label}
                      </Text>
                      <Text className="text-caption text-muted-foreground" numberOfLines={2}>
                        {(t.note ? t.note + " · " : "") + formatWhen(t.created_at)}
                      </Text>
                    </View>
                    <Text
                      className={"text-h6 " + (t.amount > 0 ? "text-success" : "text-tertiary")}
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {(t.amount > 0 ? "+" : "−") + Math.abs(t.amount)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <Hint>
              {wife
                ? "No tokens yet. Ask " + his + " to lock a reminder, then tick it."
                : "No tokens yet. Lock one of her reminders and she’ll start earning."}
            </Hint>
          )}
          {rows.length > FIRST && (
            <View className="flex-row">
              <SmallButton
                icon={all ? "ChevronUp" : "ChevronDown"}
                label={all ? "Show less" : "Show all " + rows.length}
                onPress={() => setAll((v) => !v)}
              />
            </View>
          )}
          {!wife &&
            (adjusting ? (
              <AdjustTokens her={her} onDone={() => setAdjusting(false)} />
            ) : (
              <View className="flex-row">
                <SmallButton
                  icon="Scale"
                  label="Adjust her tokens"
                  onPress={() => setAdjusting(true)}
                />
              </View>
            ))}
        </View>
      )}
    </View>
  );
}

/** His lever: give or take Pet Tokens, always with a reason she sees (bm_tokens_adjust). */
function AdjustTokens({ her, onDone }: { her: string; onDone: () => void }) {
  const invalidate = useInvalidate();
  const [give, setGive] = useState(true);
  const [amount, setAmount] = useState("10");
  const [note, setNote] = useState("");
  const request = useRef<string | null>(null);
  const a = useAction();
  const n = Math.trunc(Number(amount));
  const reset = () => {
    request.current = null;
  };
  return (
    <View className="gap-3 rounded-2xl border border-tertiary/40 p-3">
      <Choice
        label="Give or take"
        choices={["Give", "Take"]}
        value={give ? "Give" : "Take"}
        onChange={(v) => {
          setGive(v === "Give");
          reset();
        }}
      />
      <Field
        label="How many tokens"
        value={amount}
        onChange={(v) => {
          setAmount(v.replace(/[^0-9]/g, ""));
          reset();
        }}
        keyboard="numeric"
        maxLength={5}
      />
      <Field
        label={"Why — " + her + " sees this"}
        value={note}
        onChange={(v) => {
          setNote(v);
          reset();
        }}
        maxLength={300}
        placeholder={give ? "For being such a good girl today" : "For sulking at bedtime"}
      />
      <ErrorBox message={a.error} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Action
            label={
              a.busy
                ? "Saving…"
                : (give ? "Give " : "Take ") + plural(Number.isFinite(n) ? n : 0, "token")
            }
            disabled={a.busy || !(n > 0) || !note.trim()}
            onPress={() =>
              void a.run(async () => {
                request.current ??= randomUUID();
                const r = await supabase.rpc("bm_tokens_adjust", {
                  amount: give ? n : -n,
                  note: note.trim(),
                  idempotency_key: request.current,
                });
                if (r.error)
                  throw new Error(
                    /not enough/i.test(r.error.message)
                      ? "She doesn’t have that many tokens to take."
                      : r.error.message,
                  );
                request.current = null;
                await invalidate("balances", "tokens", "pet");
                onDone();
              })
            }
          />
        </View>
        <Action label="Cancel" secondary onPress={onDone} />
      </View>
    </View>
  );
}
