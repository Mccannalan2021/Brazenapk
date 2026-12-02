import React, { useRef, useState } from "react";
import { Pressable, Text as RNText, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  Action,
  ErrorBox,
  Figure,
  Hint,
  Loading,
  Meta,
  SmallButton,
  Text,
  useAction,
} from "./ui";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import type { useDesire } from "~/lib/bm/desire";
import { husbandTitle } from "~/lib/bm/titles";
import {
  type Look,
  PET_EMOJI,
  SHOP,
  SLOTS,
  type ShopItem,
  type Slot,
  buyItem,
  petWallet,
  saveLook,
  shopItem,
} from "~/lib/bm/pet-shop";
import LucideIcon from "~/lib/icons/LucideIcon";

/** One emoji layer, absolutely placed inside the avatar box. */
function Layer({ emoji, size, top, left }: { emoji: string; size: number; top: number; left: number }) {
  return (
    <RNText
      importantForAccessibility="no"
      style={{
        position: "absolute",
        top,
        left: left - size * 0.65,
        width: size * 1.3,
        fontSize: size,
        lineHeight: size * 1.2,
        textAlign: "center",
      }}
    >
      {emoji}
    </RNText>
  );
}

/**
 * Her pet as a little dressed-up picture: an optional ride underneath, the pet on top, then hat,
 * eyewear, smoke/snack, outfit and whatever it's holding layered over it.
 */
export function PetAvatar({ kind, look, size }: { kind: string; look: Look; size: number }) {
  const ride = shopItem(look.ride);
  const pet = PET_EMOJI[kind] ?? "🐾";
  const petSize = ride ? size * 0.38 : size * 0.56;
  const cx = size / 2;
  const petTop = ride ? size * 0.17 : size * 0.22;
  const e = (slot: Slot) => shopItem(look[slot])?.emoji;
  return (
    <View style={{ width: size, height: size }}>
      {ride && <Layer emoji={ride.emoji} size={size * 0.58} top={size * 0.33} left={cx} />}
      {!!e("outfit") && (
        <Layer emoji={e("outfit")!} size={petSize * 0.5} top={petTop + petSize * 0.82} left={cx} />
      )}
      <Layer emoji={pet} size={petSize} top={petTop} left={cx} />
      {!!e("head") && (
        <Layer emoji={e("head")!} size={petSize * 0.52} top={petTop - petSize * 0.38} left={cx} />
      )}
      {!!e("face") && (
        <Layer emoji={e("face")!} size={petSize * 0.42} top={petTop + petSize * 0.2} left={cx} />
      )}
      {!!e("mouth") && (
        <Layer
          emoji={e("mouth")!}
          size={petSize * 0.36}
          top={petTop + petSize * 0.58}
          left={cx + petSize * 0.32}
        />
      )}
      {!!e("hand") && (
        <Layer
          emoji={e("hand")!}
          size={petSize * 0.42}
          top={petTop + petSize * 0.55}
          left={cx - petSize * 0.62}
        />
      )}
    </View>
  );
}

/** Words for screen readers, e.g. "wearing a Top hat and Sunglasses, riding a Dragon". */
export function describeLook(look: Look) {
  const worn = SLOTS.filter((s) => s.key !== "ride" && look[s.key]).map(
    (s) => shopItem(look[s.key])!.label,
  );
  const ride = shopItem(look.ride);
  return [worn.length ? "wearing " + worn.join(", ") : "", ride ? "riding a " + ride.label : ""]
    .filter(Boolean)
    .join(", ");
}

/**
 * The wardrobe: her Pet Tokens, the shop by slot, try-on, buy and wear. The Husband gets the same picture read-only.
 */
export function Wardrobe({
  desire,
  kind,
  look,
  petName,
}: {
  desire: ReturnType<typeof useDesire>;
  kind: string;
  look: Look;
  petName: string;
}) {
  const bm = useBM();
  const wife = bm.relationship?.role === "wife";
  const rid = bm.relationship?.relationship_id ?? "";
  const wifeId = bm.relationship?.members?.find((m) => m.role === "wife")?.user_id;
  const d = useData("records", "balances");
  const invalidate = useInvalidate();
  // The wardrobe is paid in Pet Tokens (contract B12).
  const tokens = d.balances?.wife?.petTokens ?? 0;
  const wallet = petWallet(d.notes, wifeId, tokens);
  const unit = (n: number) => n + (n === 1 ? " token" : " tokens");
  const [draft, setDraft] = useState<Look>(look);
  const [slot, setSlot] = useState<Slot>("head");
  const a = useAction();
  const buyRequests = useRef(new Map<string, string>());
  const dirty = SLOTS.some((s) => (draft[s.key] ?? "") !== (look[s.key] ?? ""));
  const items = SHOP.filter((i) => i.slot === slot);
  const his = husbandTitle(bm.relationship);

  const toggle = (it: ShopItem) =>
    setDraft((d) => ({ ...d, [it.slot]: d[it.slot] === it.key ? undefined : it.key }));
  const tryingUnowned = SLOTS.map((s) => shopItem(draft[s.key])).filter(
    (it): it is ShopItem => !!it && !wallet.owned.has(it.key),
  );

  // Coins, owned items and points only show once the server has answered.
  if (!d.ready) return <Loading error={d.error} onRetry={d.retry} rows={2} />;
  return (
    <View className="gap-4">
      <View className="items-center rounded-3xl bg-muted py-4">
        <View accessible accessibilityLabel={petName + " " + describeLook(draft)}>
          <PetAvatar kind={kind} look={draft} size={180} />
        </View>
        {!!tryingUnowned.length && (
          <Text className="mt-1 text-caption text-tertiary">
            {"Trying on " + tryingUnowned.map((i) => i.label).join(", ") + " — buy to keep"}
          </Text>
        )}
      </View>

      {wife && (
        <View className="flex-row items-center gap-3 rounded-2xl border border-tertiary/40 p-3">
          <LucideIcon name="PawPrint" className="h-5 w-5 text-tertiary" />
          <View className="flex-1">
            <Text className="text-caption text-muted-foreground">Pet Tokens</Text>
            <Text className="text-caption text-secondary-foreground">
              {"Earned from your locked reminders. They only buy things for " + petName + "."}
            </Text>
          </View>
          <Figure value={tokens} size={24} className="text-tertiary" />
        </View>
      )}

      <View className="flex-row flex-wrap gap-2">
        {SLOTS.map((s) => (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: slot === s.key }}
            onPress={() => setSlot(s.key)}
            className={
              "flex-row items-center gap-1.5 rounded-full border px-3 py-1.5 " +
              (slot === s.key ? "border-primary bg-primary" : "border-border bg-card")
            }
          >
            <LucideIcon
              name={s.icon}
              className={
                "h-3.5 w-3.5 " +
                (slot === s.key ? "text-primary-foreground" : "text-secondary-foreground")
              }
            />
            <Text
              className={
                "text-caption " + (slot === s.key ? "text-primary-foreground" : "text-foreground")
              }
            >
              {s.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View className="flex-row flex-wrap gap-2">
        {items.map((it) => {
          const owned = wallet.owned.has(it.key);
          const on = draft[it.slot] === it.key;
          return (
            <Pressable
              key={it.key}
              accessibilityRole="button"
              accessibilityLabel={
                it.label + (owned ? ", owned" : ", " + unit(it.cost)) + (on ? ", on" : "")
              }
              disabled={!wife}
              onPress={() => toggle(it)}
              className={
                "w-[31%] items-center gap-1 rounded-2xl border p-2 " +
                (on ? "border-primary bg-secondary" : "border-border bg-card")
              }
            >
              <RNText style={{ fontSize: 30, lineHeight: 38 }}>{it.emoji}</RNText>
              <Text className="text-center text-caption" numberOfLines={1}>
                {it.label}
              </Text>
              <Text
                className={"text-caption " + (owned ? "text-success" : "text-tertiary")}
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {owned ? (it.cost === 0 ? "Free" : "Owned") : unit(it.cost)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {wife ? (
        <>
          {tryingUnowned.map((it) => (
            <View key={it.key} className="flex-row items-center gap-3 rounded-2xl bg-muted p-3">
              <RNText style={{ fontSize: 24 }}>{it.emoji}</RNText>
              <View className="flex-1">
                <Text className="text-h6">{it.label}</Text>
                <Meta icon="PawPrint" text={unit(it.cost)} tone="gold" />
              </View>
              <SmallButton
                icon="ShoppingBag"
                label="Buy"
                disabled={a.busy || it.cost > wallet.coins}
                onPress={() =>
                  void a.run(async () => {
                    const me = bm.session?.user.id;
                    if (!me || !rid) throw new Error("Link with your partner first.");
                    let req = buyRequests.current.get(it.key);
                    if (!req) {
                      req = randomUUID();
                      buyRequests.current.set(it.key, req);
                    }
                    await buyItem(rid, me, req, it, wallet.coins);
                    await invalidate("records", "ledger", "balances", "tokens");
                    a.setMessage(it.label + " is " + petName + "’s now.");
                  })
                }
              />
            </View>
          ))}
          <ErrorBox message={a.error || desire.error} />
          {!!a.message && <Hint>{a.message}</Hint>}
          <Action
            label={a.busy ? "Saving…" : "Dress " + petName}
            icon="Sparkles"
            disabled={a.busy || !dirty || !!tryingUnowned.length}
            onPress={() =>
              void a.run(async () => {
                if (!desire.me || !rid) throw new Error("Link with your partner first.");
                await saveLook(draft);
                await invalidate("pet");
                a.setMessage(petName + " is dressed to kill. " + his + " can see it now.");
              })
            }
          />
          {!!tryingUnowned.length && (
            <Hint>Buy what it’s trying on, or tap it again to take it off, before you save.</Hint>
          )}
        </>
      ) : (
        <Hint>
          {"She dresses " +
            petName +
            " with Pet Tokens from her locked reminders. Every reminder you lock can end up on its back."}
        </Hint>
      )}
    </View>
  );
}
