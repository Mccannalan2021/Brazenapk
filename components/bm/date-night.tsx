import React, { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import LucideIcon from "~/lib/icons/LucideIcon";
import { Button } from "~/components/ui/button";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Heading,
  Hint,
  Loading,
  Meta,
  Page,
  Segmented,
  SmallButton,
  Text,
  useAction,
} from "./ui";
import { SpontaneousView } from "./spontaneous";
import { type DateNightCtx, useReel } from "./date-night-parts";
import { useBM } from "~/lib/bm/provider";
import { useDesire } from "~/lib/bm/desire";
import { useIntimacy } from "~/lib/bm/intimacy";
import { useSectionEntries } from "~/lib/bm/library";
import { useHouse } from "~/lib/bm/house";
import { usePoll } from "~/lib/bm/poll";
import { useInvalidate } from "~/lib/bm/data";
import { buzz } from "~/lib/bm/haptics";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R } from "~/lib/bm/routes";
import {
  FIXED,
  PIECES,
  type Night,
  type Pick,
  type PieceKey,
  draw,
  nightOf,
  pieceInfo,
  poolFor,
  savePick,
  sayIn,
  setMenu,
  spontaneousOf,
  startOver,
} from "~/lib/bm/date-night";

/** Date night and Spontaneous, side by side. */
export function DateNightScreen() {
  const bm = useBM();
  const params = useLocalSearchParams<{ tab?: string }>();
  const desire = useDesire();
  const intimacy = useIntimacy();
  const library = useSectionEntries("positions");
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const role = bm.relationship?.role === "husband" ? "husband" : "wife";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);

  // Partner moves show up while the screen is open (the desire read isn't polled elsewhere).
  const poll = usePoll(30000, () => void desire.refreshIfStale());
  const refresh = useRef(desire.refreshIfStale);
  refresh.current = desire.refreshIfStale;
  useEffect(() => {
    void refresh.current();
    if (!poll) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      t = setTimeout(() => {
        void refresh.current();
        tick();
      }, poll());
    };
    tick();
    return () => clearTimeout(t);
  }, [poll]);

  const pools = useMemo(() => {
    const hardNos = [...(intimacy.mine?.hard_limits ?? []), ...(intimacy.theirs?.hard_limits ?? [])];
    const libraryPositions = library.data ?? [];
    return Object.fromEntries(
      PIECES.map((p) => [p.key, poolFor(p.key, desire.mine, desire.theirs, hardNos, libraryPositions)]),
    ) as Record<PieceKey, Pick[]>;
  }, [desire.mine, desire.theirs, intimacy.mine, intimacy.theirs, library.data]);

  // An unanswered scene from your partner opens on Spontaneous.
  const incoming = useMemo(
    () => spontaneousOf(desire.mine, desire.theirs, rid).received,
    [desire.mine, desire.theirs, rid],
  );
  const [tab, setTab] = useState<"night" | "spont" | null>(
    params.tab === "spontaneous" ? "spont" : null,
  );
  const shown = tab ?? (incoming && !incoming.reply ? "spont" : "night");

  const ready = desire.ready && intimacy.ready && (!!library.data || library.isError);
  if (!ready || !uid || !rid)
    return (
      <Page>
        <Heading eyebrow="Us · Together" title="Date night" />
        <Loading
          error={desire.error || intimacy.error}
          onRetry={async () => {
            await Promise.all([desire.reload(), intimacy.reload(), library.refetch()]);
          }}
        />
      </Page>
    );

  const partnerId = desire.partner ?? "";
  if (!partnerId || !desire.theirs)
    return (
      <Page>
        <Heading eyebrow="Us · Together" title="Date night" />
        <Hint>
          Date night needs both of you — it reads what you both love. Once your partner is linked,
          come back and spin.
        </Hint>
      </Page>
    );

  const ctx: DateNightCtx = {
    uid,
    rid,
    role,
    his,
    her,
    partnerName: role === "husband" ? her : his,
    partnerId,
    pools,
    desire,
    label: (k) =>
      pieceInfo(k)
        .label.replace(/^Her /, her + "’s ")
        .replace(/^His /, his + "’s "),
  };

  return (
    <Page>
      <Heading
        eyebrow="Us · Together"
        title={shown === "night" ? "Date night" : "Spontaneous"}
        subtitle={
          shown === "night"
            ? "Pick what’s in tonight, then one spin for each — built from what you both love. You each get one veto."
            : "Want it now? Build the whole scene and send it. " + ctx.partnerName + " gets it straight away."
        }
      />
      <Segmented
        value={shown}
        onChange={setTab}
        options={[
          { key: "night", label: "Date night" },
          { key: "spont", label: incoming && !incoming.reply ? "Spontaneous •" : "Spontaneous" },
        ]}
      />
      {shown === "night" ? <NightView ctx={ctx} /> : <SpontaneousView ctx={ctx} />}
    </Page>
  );
}

/** Toggle chips for which pieces are in tonight. */
function MenuChips({
  night,
  disabled,
  onToggle,
  label,
}: {
  night: Night;
  disabled: boolean;
  onToggle: (k: PieceKey) => void;
  label: (k: PieceKey) => string;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {PIECES.map((p) => {
        const on = night.on.includes(p.key);
        // The tasks are always in; a spun piece stays in (taking it out would be a free veto).
        const fixed = FIXED.includes(p.key) || (on && !!night.pieces[p.key]);
        return (
          <Button
            key={p.key}
            variant={on ? "default" : "outline"}
            disabled={disabled || fixed}
            onPress={() => onToggle(p.key)}
            className={"h-10 flex-row gap-1.5 rounded-full px-4" + (fixed && !disabled ? " opacity-80" : "")}
            accessibilityLabel={label(p.key) + (on ? ", in tonight" : ", not in tonight")}
            accessibilityState={{ selected: on, disabled: disabled || fixed }}
          >
            <LucideIcon
              name={p.icon}
              className={"h-4 w-4 " + (on ? "text-primary-foreground" : "text-foreground")}
            />
            <Text className={"text-h6" + (on ? " text-primary-foreground" : "")}>{label(p.key)}</Text>
          </Button>
        );
      })}
    </View>
  );
}

function NightView({ ctx }: { ctx: DateNightCtx }) {
  const { uid, rid, role, his, her, partnerName, partnerId, pools, desire, label } = ctx;
  const { house } = useHouse();
  const invalidate = useInvalidate();
  const night: Night = useMemo(
    () => nightOf(desire.mine, desire.theirs, rid),
    [desire.mine, desire.theirs, rid],
  );
  const { spinning, reel, roll } = useReel();
  const a = useAction();
  const menuA = useAction();
  const startA = useAction();
  const [confirmStart, setConfirmStart] = useState(false);

  const anyoneIn = night.meIn || night.partnerIn;
  const locked = night.meIn && night.partnerIn;
  const shown = night.on.map(pieceInfo);
  const spinnable = shown.filter((p) => pools[p.key].length);
  const allSpun = spinnable.every((p) => !!night.pieces[p.key]);
  const left = spinnable.filter((p) => !night.pieces[p.key]).length;
  const myTaskPiece: PieceKey = role === "husband" ? "herTask" : "hisTask";

  function spin(piece: PieceKey, veto: boolean) {
    void a.run(async () => {
      const pick = draw(pools[piece], night.pieces[piece]?.t);
      if (!pick) throw new Error("Nothing to spin here yet.");
      await roll(piece, pools[piece], async () => {
        await savePick({ uid, rid, night, piece, pick, veto });
        await desire.reload();
      });
    });
  }

  function toggle(k: PieceKey) {
    void menuA.run(async () => {
      const next = night.on.includes(k) ? night.on.filter((x) => x !== k) : [...night.on, k];
      await setMenu(uid, rid, night, next);
      await desire.reload();
    });
  }

  return (
    <>
      {locked ? (
        <Card glow>
          <View className="flex-row items-center gap-2">
            <LucideIcon name="PartyPopper" className="h-5 w-5 text-tertiary" />
            <Eyebrow>Locked in</Eyebrow>
          </View>
          <Text className="text-h4">It’s a date. Dim the lights.</Text>
          <Hint>
            Your tasks are on your lists: {her}’s on Tasks, {his}’s on His rewards.
          </Hint>
        </Card>
      ) : (
        <View className="gap-3">
          <Eyebrow>What’s in tonight</Eyebrow>
          <MenuChips night={night} disabled={anyoneIn || menuA.busy || !!spinning} onToggle={toggle} label={label} />
          <ErrorBox message={menuA.error} />
          <View className="flex-row flex-wrap gap-2">
            <Meta
              icon="Ban"
              tone={night.myVeto ? undefined : "gold"}
              text={night.myVeto ? "Your veto: used" : "Your veto: ready"}
            />
            <Meta
              icon="Ban"
              text={partnerName + (night.partnerVeto ? "’s veto: used" : "’s veto: ready")}
            />
            {anyoneIn && <Meta icon="Lock" text="Vetoes closed — someone’s in" />}
          </View>
        </View>
      )}

      {shown.map((p) => {
        const got = night.pieces[p.key];
        const empty = !pools[p.key].length;
        const isSpinning = spinning === p.key;
        const canVeto = !!got && !night.myVeto && !anyoneIn && !spinning && pools[p.key].length > 1;
        return (
          <Card key={p.key}>
            <View className="flex-row items-center gap-3">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
                <LucideIcon name={p.icon} className="h-5 w-5 text-secondary-foreground" />
              </View>
              <Text className="flex-1 text-h6 uppercase tracking-[1.5px] text-tertiary">{label(p.key)}</Text>
              {p.key === "movie" && <Meta icon="Info" text="Demo list" />}
            </View>
            {isSpinning ? (
              <Text className="text-h4 text-muted-foreground" numberOfLines={1}>
                {reel || "…"}
              </Text>
            ) : got ? (
              <View className="gap-1.5">
                <Text className="text-h4">{got.t}</Text>
                {!!got.d && <Text className="text-body leading-6 text-muted-foreground">{got.d}</Text>}
                <View className="flex-row flex-wrap gap-2 pt-1">
                  {!!got.w && <Meta icon="Heart" tone="gold" text={got.w} />}
                  <Meta
                    icon={got.v ? "Ban" : "Dices"}
                    text={(got.by === "me" ? "You " : partnerName + " ") + (got.v ? "vetoed and re-spun" : "spun it")}
                  />
                </View>
              </View>
            ) : empty ? (
              <View className="gap-3">
                <Hint>{p.empty}</Hint>
                <View className="flex-row flex-wrap gap-2">
                  {p.key === "position" ? (
                    <SmallButton icon="BookOpen" label="BDSM library" onPress={() => router.push(R.library)} />
                  ) : (
                    <SmallButton icon="Flame" label="What I crave" onPress={() => router.push(R.desire)} />
                  )}
                </View>
              </View>
            ) : (
              <Hint>Face down. One spin decides it.</Hint>
            )}
            {!got && !empty && !isSpinning && (
              <View className="flex-row">
                <SmallButton
                  icon="Dices"
                  label="Spin"
                  accessibilityLabel={"Spin " + label(p.key)}
                  disabled={!!spinning || a.busy}
                  onPress={() => spin(p.key, false)}
                />
              </View>
            )}
            {canVeto && (
              <View className="flex-row">
                <SmallButton
                  icon="Ban"
                  label="Use my veto"
                  accessibilityLabel={"Use my veto on " + label(p.key)}
                  disabled={a.busy}
                  onPress={() => spin(p.key, true)}
                />
              </View>
            )}
          </Card>
        );
      })}

      <ErrorBox message={a.error} />

      {!locked && (
        <Card glow>
          <Eyebrow>Ready?</Eyebrow>
          <Text className="text-body leading-6">
            {night.meIn
              ? "You’re in. Waiting on " + partnerName + "."
              : night.partnerIn
                ? partnerName + " is in. Your turn."
                : allSpun
                  ? "Everything’s spun. Saying you’re in adds your task to " + partnerName + "’s list."
                  : left + (left === 1 ? " piece" : " pieces") + " still face down."}
          </Text>
          {!night.meIn && (
            <Action
              label={a.busy ? "Locking you in…" : "I’m in"}
              icon="Heart"
              disabled={!allSpun || !night.pieces[myTaskPiece] || a.busy || !!spinning}
              onPress={() =>
                void a.run(async () => {
                  await sayIn({ uid, rid, role, partnerId, night, points: house.economy.basePoints });
                  await desire.reload();
                  invalidate("tasks");
                  buzz("success");
                })
              }
            />
          )}
        </Card>
      )}

      {!!night.id && (
        <View className="items-center gap-2">
          <SmallButton
            icon="RotateCcw"
            label={confirmStart ? "Tap again to start over" : "Plan a new date night"}
            disabled={startA.busy || !!spinning}
            onPress={() => {
              if (!confirmStart) return setConfirmStart(true);
              setConfirmStart(false);
              void startA.run(async () => {
                await startOver(uid, rid);
                await desire.reload();
              });
            }}
          />
          <ErrorBox message={startA.error} />
        </View>
      )}
    </>
  );
}
