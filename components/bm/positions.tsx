import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text as RNText,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";
import {
  Action,
  BackBar,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Figure,
  Glow,
  Heading,
  Hint,
  QuickTile,
  Sheet,
  Skeleton,
  SmallButton,
  Text,
  Toggle,
  formatDay,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { LibrarySheet, type LibraryView } from "./library-parts";
import { Textarea } from "~/components/ui/textarea";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { errorMessage } from "~/lib/bm/client";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type Category,
  type CategoryKey,
  type CustomDraft,
  LIMITS,
  type Position,
  type PositionDetail,
  type Role,
  STATUS_LABEL,
  type Status,
  type Unlock,
  circleOf,
  deleteCustom,
  deleteNote,
  loadDetail,
  saveCustom,
  saveNote,
  unlocksFrom,
  usePositions,
} from "~/lib/bm/positions";
import { R, to } from "~/lib/bm/routes";
import { currentPositionProposal, createPositionProposal, respondToPositionProposal, type PositionProposal } from "~/lib/bm/position-proposals";

type Filter = "all" | "unsorted" | "wishlist" | "tried" | "matches" | "no";
const FILTERS: Filter[] = ["all", "unsorted", "wishlist", "matches", "tried", "no"];
const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  unsorted: "To sort",
  wishlist: "Wishlist",
  matches: "Matches 💞",
  tried: "Tried",
  no: "Not for me",
};
const STATUS_ICON: Record<Status, IconName> = { wishlist: "Sparkles", tried: "Check", no: "Ban" };
const ALL = "all";
/** Category badges use icons (crisp everywhere); emoji stay in chips and headings. */
const CAT_ICON: Record<CategoryKey, IconName> = {
  restraint: "Link",
  impact: "Hand",
  power: "Crown",
  sensory: "Feather",
  furniture: "Armchair",
  service: "Heart",
  primal: "PawPrint",
  tease: "Hourglass",
};

function passes(p: Position, f: Filter) {
  const s = p.mine?.status ?? null;
  if (f === "no") return s === "no";
  if (s === "no") return false; // Ruled out stays out of sight unless asked for.
  if (f === "unsorted") return !s;
  if (f === "wishlist") return s === "wishlist";
  if (f === "tried") return s === "tried";
  if (f === "matches") return p.match === "both_wishlist";
  return true;
}

export function PositionsScreen() {
  const bm = useBM();
  const rec = useData("records");
  const { lib, error, loading, reload, put, mark } = usePositions();
  const [filter, setFilter] = useState<Filter>("all");
  const [cat, setCat] = useState<string>(ALL);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ id: string | null; draft: CustomDraft } | null>(null);
  const [shelf, setShelf] = useState<LibraryView | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Draws saved from this device show at once, before the shared notes catch up.
  const [proposal, setProposal] = useState<PositionProposal | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalMessage, setProposalMessage] = useState("");
  const listRef = useRef<FlatList<Position>>(null);
  // "?open=<id>" (from Pillow talk) opens that position's sheet.
  const params = useLocalSearchParams<{ open?: string }>();
  useEffect(() => {
    if (!params.open) return;
    setOpenId(params.open);
    router.setParams({ open: undefined });
  }, [params.open]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const rid = bm.relationship?.relationship_id ?? null;
  const uid = bm.session?.user.id ?? null;
  const myRole: Role = lib?.my_role ?? (bm.relationship?.role === "husband" ? "husband" : "wife");
  const partnerTitle =
    myRole === "husband" ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  const titleOf = (r: Role) =>
    r === "husband" ? husbandTitle(bm.relationship) : wifeTitle(bm.relationship);
  const cats = useMemo(() => {
    const m = new Map<string, Category>();
    lib?.categories.forEach((c) => m.set(c.key, c));
    return m;
  }, [lib]);

  const unlocks = useMemo(() => unlocksFrom(rec.notes), [rec.notes]);
  // The wheel waits for the unlocks too: a half-read list would offer drawn positions again.
  const circle = useMemo(
    () => (lib && rec.ready ? circleOf(lib, unlocks) : null),
    [lib, unlocks, rec.ready],
  );
  // The wife's own progress sets the shared discovery tier. Her "Not for me" choices
  // never count against her; only positions she voluntarily marks as tried earn progress.
  const wifeTried = lib
    ? lib.positions.filter((p) =>
        (myRole === "wife" ? p.mine?.status : p.partner?.status) === "tried",
      ).length
    : 0;
  const realmLevels = [
    { name: "Initiate", at: 0, reveal: 5, reward: "Choose a date-night theme" },
    { name: "Apprentice", at: 2, reveal: 10, reward: "Unlock a new shared challenge" },
    { name: "Enchanted", at: 5, reveal: 16, reward: "Choose a surprise reward" },
    { name: "Royal Favourite", at: 9, reveal: 23, reward: "Unlock a royal date-night card" },
    { name: "Princess", at: 14, reveal: 32, reward: "Choose a premium experience" },
    { name: "Empress", at: 20, reveal: 44, reward: "Unlock an extra discovery spin" },
    { name: "Queen of the Realm", at: 28, reveal: 100, reward: "The full position wheel is yours" },
  ];
  const realmLevel = realmLevels.reduce((best, level, index) =>
    wifeTried >= level.at ? index : best, 0,
  );
  const currentRealm = realmLevels[realmLevel];
  const nextRealm = realmLevels[realmLevel + 1];
  const realmProgress = nextRealm
    ? Math.min(1, (wifeTried - currentRealm.at) / Math.max(1, nextRealm.at - currentRealm.at))
    : 1;
  const order = useMemo(
    () => (lib && circle
      ? wheelOrder(circle.pool, lib.categories).slice(0, currentRealm.reveal)
      : []),
    [lib, circle, currentRealm.reveal],
  );

  const spin = useSpin(
    order,
    async (p) => {
      if (!rid || !uid) throw new Error("Join your partner before spinning the wheel.");
      const created = await createPositionProposal(p);
      setProposal(created);
      setProposalMessage("Both partners must respond before another position can be drawn.");
    },
    () => {
      void bm.refresh();
    },
  );

  const refreshProposal = useCallback(async () => {
    try {
      const current = await currentPositionProposal();
      setProposal(current);
    } catch {
      // The proposal panel stays hidden if this optional backend migration is not deployed yet.
    }
  }, []);
  useFocusEffect(useCallback(() => { void refreshProposal(); }, [refreshProposal]));
  useEffect(() => {
    const timer = setInterval(() => { void refreshProposal(); }, 8000);
    return () => clearInterval(timer);
  }, [refreshProposal]);
  const answerProposal = async (decision: "yes" | "no") => {
    if (!proposal || proposalBusy) return;
    setProposalBusy(true);
    setProposalMessage("");
    try {
      const result = await respondToPositionProposal(proposal.id, decision);
      setProposalMessage(result.message);
      if (result.status === "pending") {
        setProposal({ ...proposal, my_response: decision });
      } else {
        setProposal(null);
        await Promise.all([refreshProposal(), reload(), bm.refresh()]);
      }
    } catch (e) {
      setProposalMessage(errorMessage(e));
    } finally { setProposalBusy(false); }
  };
  const latestSpin = useRef(spin.spin);
  useEffect(() => {
    latestSpin.current = spin.spin;
  });
  const spinNow = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    void spin.spin();
  };
  const spinAgain = () => {
    setOpenId(null);
    setFresh(null);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    // Let the sheet slide away first so the spin is seen.
    setTimeout(() => void latestSpin.current(), 420);
  };

  // Only kinds with something unlocked are worth filtering by.
  const catChoices = useMemo(
    () => [
      ALL,
      ...(lib?.categories ?? [])
        .filter((k) => circle?.unlocked.some((p) => p.category === k.key))
        .map((k) => k.key as string),
    ],
    [lib, circle],
  );
  const activeCat = catChoices.includes(cat) ? cat : ALL;
  const shown = useMemo(() => {
    const when = (p: Position) => (p.custom ? "" : (unlocks.get(p.id)?.at ?? ""));
    // Newest draws first; the couple's own positions follow.
    return (circle?.unlocked ?? [])
      .filter((p) => passes(p, filter) && (activeCat === ALL || p.category === activeCat))
      .sort((a, b) => Number(a.custom) - Number(b.custom) || when(b).localeCompare(when(a)));
  }, [circle, unlocks, filter, activeCat]);
  const open = lib?.positions.find((p) => p.id === openId) ?? null;
  const unlockedCount = circle?.unlocked.length ?? 0;

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([reload(), bm.refresh()]);
    setRefreshing(false);
  };
  const startCustom = (p?: Position) =>
    setCustom({
      id: p?.id ?? null,
      draft: p
        ? {
            name: p.name,
            category: p.category,
            intensity: p.intensity,
            summary: p.summary,
            safety: p.safety,
            gear: p.gear,
          }
        : {
            name: "",
            category: (activeCat !== ALL ? activeCat : "restraint") as CategoryKey,
            intensity: 2,
            summary: "",
            safety: "",
            gear: [],
          },
    });

  const header = (
    <View className="gap-5 pb-2">
      <Heading
        eyebrow="Us · The Realm"
        title="The Circle"
        subtitle="Every shared milestone opens a bigger discovery pool. Only her own willing check-ins move the journey forward."
      />
      {!!lib && !!circle && (
        <View className="gap-3 rounded-[28px] border border-tertiary/35 bg-card px-4 py-4">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1 gap-1">
              <Eyebrow>WIFE'S ACHIEVEMENT PATH</Eyebrow>
              <Text className="text-h3 text-tertiary">{currentRealm.name}</Text>
              <Text className="text-caption text-muted-foreground">
                {wifeTried} voluntary discoveries · {realmLevel + 1} of {realmLevels.length} ranks
              </Text>
            </View>
            <View className="h-14 w-14 items-center justify-center rounded-full border-2 border-tertiary/60 bg-tertiary/10">
              <LucideIcon name="Crown" className="h-7 w-7 text-tertiary" />
            </View>
          </View>
          <View className="h-2.5 overflow-hidden rounded-full bg-muted">
            <View className="h-2.5 rounded-full bg-tertiary" style={{ width: `${realmProgress * 100}%` }} />
          </View>
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-caption text-muted-foreground">
              {nextRealm ? (nextRealm.at - wifeTried) + " more to reach " + nextRealm.name : "Highest rank achieved"}
            </Text>
            <Text className="text-caption text-tertiary">
              {Math.min(order.length, currentRealm.reveal)} positions in the wheel
            </Text>
          </View>
          <View className="rounded-2xl bg-tertiary/10 px-3 py-2.5">
            <Text className="text-caption text-tertiary">NEXT LEVEL REWARD</Text>
            <Text className="text-body">{nextRealm ? nextRealm.reward : currentRealm.reward}</Text>
          </View>
          <Text className="text-caption text-muted-foreground">
            Both partners can pass on any draw. "Not for me" never removes progress or lowers her rank.
          </Text>
        </View>
      )}
      {!lib && loading ? (
        <Skeleton rows={2} lines={3} />
      ) : !lib || !circle ? (
        <View className="gap-3">
          <ErrorBox message={error || "The circle couldn’t be loaded."} />
          <Action label="Try again" icon="RefreshCw" secondary onPress={() => void reload()} />
        </View>
      ) : (
        <>
          <View className="items-center gap-4 rounded-[32px] border border-primary/25 bg-card/60 px-4 pb-5 pt-4">
            <SpinWheel
              order={order}
              categories={lib.categories}
              rotation={spin.rotation}
              landed={spin.landed}
              spinning={spin.spinning}
              retry={!!spin.retry}
            />
            <View className="w-full gap-2">
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="text-h6">
                  {circle.drawn + " of " + circle.builtIns + " unlocked"}
                </Text>
                <Text className="text-caption text-muted-foreground">
                  {circle.pool.length ? circle.pool.length + " still hidden" : "All drawn"}
                </Text>
              </View>
              <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <View
                  className="h-2 rounded-full bg-tertiary"
                  style={{
                    width: `${circle.builtIns ? Math.round((100 * circle.drawn) / circle.builtIns) : 100}%`,
                  }}
                />
              </View>
            </View>
            {circle.pool.length > 0 ? (
              <View className="w-full">
                <Action
                  label={spin.spinning ? "Spinning…" : spin.retry ? "Try again" : "Spin the wheel"}
                  icon={spin.retry ? "RefreshCw" : "Dices"}
                  disabled={spin.spinning || !!proposal}
                  onPress={spinNow}
                />
              </View>
            ) : (
              <Text className="text-body text-muted-foreground text-center leading-6">
                You’ve drawn every one. Add your own to keep the circle growing.
              </Text>
            )}
            {!!proposal && (
              <View className="w-full gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
                <Eyebrow>ONE POSITION AWAITING TWO YESSES</Eyebrow>
                <Text className="text-h5">{proposal.position_name}</Text>
                <Text className="text-caption text-muted-foreground">
                  {proposal.my_response === "yes"
                    ? "Your yes is saved. The next draw stays locked until your partner responds."
                    : "Choose independently. A yes only unlocks the idea for discussion, not consent to do it."}
                </Text>
                {!proposal.my_response ? (
                  <View className="flex-row gap-2">
                    <View className="flex-1">
                      <Action label="Interested in trying" icon="Heart" disabled={proposalBusy} onPress={() => void answerProposal("yes")} />
                    </View>
                    <View className="flex-1">
                      <Action label="Not now" icon="X" secondary disabled={proposalBusy} onPress={() => void answerProposal("no")} />
                    </View>
                  </View>
                ) : null}
                <Text className="text-caption text-muted-foreground">{proposalMessage || "No next draw until both partners answer."}</Text>
              </View>
            )}
            <ErrorBox message={spin.error} />
          </View>
          {/* Library-backed shelves (contract B8): toys, Dom scenes and the dice. */}
          <View className="flex-row gap-1">
            <QuickTile
              icon="Package"
              label="Toys & gear"
              onPress={() =>
                setShelf({ kind: "shelf", section: "toys_gear", title: "Toys & Gear" })
              }
            />
            <QuickTile
              icon="Crown"
              label="Scene ideas"
              onPress={() =>
                setShelf({ kind: "shelf", section: "dom_scenes", title: "Scene ideas" })
              }
            />
            <QuickTile
              icon="Dices"
              label="Roll the dice"
              onPress={() => setShelf({ kind: "dice" })}
            />
            <QuickTile
              icon="MessagesSquare"
              label="Pillow talk"
              onPress={() => router.push(R.circleChat)}
            />
          </View>
          <ErrorBox message={error} />
          {unlockedCount > 0 && (
            <>
              <View className="flex-row gap-2">
                <Stat
                  label="Wishlist"
                  value={circle.counts.wishlist}
                  active={filter === "wishlist"}
                  onPress={() => setFilter("wishlist")}
                />
                <Stat
                  label="Matches"
                  value={circle.counts.matches}
                  active={filter === "matches"}
                  onPress={() => setFilter("matches")}
                  hot
                />
                <Stat
                  label="Tried"
                  value={circle.counts.tried}
                  active={filter === "tried"}
                  onPress={() => setFilter("tried")}
                />
                <Stat
                  label="To sort"
                  value={circle.counts.unsorted}
                  active={filter === "unsorted"}
                  onPress={() => setFilter("unsorted")}
                />
              </View>
              <View className="-mt-2 flex-row items-center gap-1.5">
                <LucideIcon name="Lock" className="h-3.5 w-3.5 text-muted-foreground" />
                <Text className="flex-1 text-caption text-muted-foreground">
                  {partnerTitle + " only sees what you’re both into — never what you rule out."}
                </Text>
              </View>
              <Choice
                row
                label="Category"
                choices={catChoices}
                value={activeCat}
                onChange={setCat}
                display={(k) =>
                  k === ALL
                    ? "Every kind"
                    : (cats.get(k)?.emoji ?? "") + " " + (cats.get(k)?.label ?? k)
                }
              />
              <Choice
                row
                label="Show"
                choices={FILTERS}
                value={filter}
                onChange={(v) => setFilter(v as Filter)}
                display={(v) => FILTER_LABEL[v as Filter]}
              />
            </>
          )}
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-caption text-muted-foreground flex-1">
              {unlockedCount
                ? plural(shown.length, "position") +
                  (filter === "no" ? " · only you can see these" : "")
                : "What you draw lands here"}
            </Text>
            <SmallButton icon="Plus" label="Add your own" onPress={() => startCustom()} />
          </View>
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        ref={listRef}
        data={lib ? shown : []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <PositionRow
            p={item}
            cat={cats.get(item.category)}
            partnerTitle={partnerTitle}
            isNew={!item.custom && isNew(unlocks.get(item.id))}
            onPress={() => setOpenId(item.id)}
          />
        )}
        ItemSeparatorComponent={() => <View className="h-2.5" />}
        ListEmptyComponent={
          lib ? (
            <EmptyHint filter={filter} partnerTitle={partnerTitle} none={!unlockedCount} />
          ) : null
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pt-3 px-5 pb-12 w-full max-w-2xl self-center"
      />

      {!!lib && (
        <DetailSheet
          key={openId ?? "none"}
          position={open}
          cat={open ? cats.get(open.category) : undefined}
          inks={lib.inks}
          partnerTitle={partnerTitle}
          titleOf={titleOf}
          unlock={open ? unlocks.get(open.id) : undefined}
          myId={uid}
          fresh={!!open && fresh === open.id}
          onSpinAgain={circle?.pool.length ? spinAgain : undefined}
          onClose={() => {
            setOpenId(null);
            setFresh(null);
          }}
          mark={mark}
          put={put}
          onEdit={(p) => {
            setOpenId(null);
            setTimeout(() => startCustom(p), 350);
          }}
          onDeleted={() => {
            setOpenId(null);
            void reload();
          }}
        />
      )}
      <LibrarySheet view={shelf} onClose={() => setShelf(null)} />
      {!!lib && (
        <CustomSheet
          state={custom}
          categories={lib.categories}
          onChange={(draft) => setCustom((c) => (c ? { ...c, draft } : c))}
          onClose={() => setCustom(null)}
          onSaved={() => {
            setCustom(null);
            void reload();
          }}
        />
      )}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------------------------
// The wheel: every slice is one hidden position, coloured by kind. A spin draws one at random,
// saves the unlock while the wheel turns, and reveals it once the pointer lands.
// ---------------------------------------------------------------------------------------------
const NATIVE_DRIVER = Platform.OS !== "web";
const SPIN_MS = 3800;
const TURNS = 5;
const STUDS = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

function isNew(u: Unlock | undefined) {
  return !!u && Date.now() - new Date(u.at).getTime() < DAY_MS;
}

/** Hidden positions in wheel order: grouped by kind (catalog order), then by rank. */
function wheelOrder(pool: Position[], categories: Category[]) {
  const rank = new Map<string, number>(categories.map((k, i) => [k.key, i]));
  return [...pool].sort(
    (a, b) =>
      (rank.get(a.category) ?? 99) - (rank.get(b.category) ?? 99) ||
      (a.rank ?? 999) - (b.rank ?? 999) ||
      a.name.localeCompare(b.name),
  );
}

/** Clockwise turn from `current` that brings wheel angle `theta` under the pointer at 12 o'clock. */
function turnTo(current: number, theta: number) {
  const want = ((-theta % 360) + 360) % 360;
  const now = ((current % 360) + 360) % 360;
  return (want - now + 360) % 360;
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (v) => {
        if (alive) setReduce(v);
      },
      () => undefined,
    );
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

/** One spin at a time. A failed save keeps the same draw, so Try again can't change the result. */
function useSpin(
  order: Position[],
  save: (p: Position) => Promise<void>,
  onDrawn: (p: Position) => void,
) {
  const rotation = useRef(new Animated.Value(0)).current;
  const angle = useRef(0);
  const lock = useRef(false);
  const [spinning, setSpinning] = useState(false);
  const [retry, setRetry] = useState<Position | null>(null);
  const [error, setError] = useState("");
  const [landed, setLanded] = useState(0);
  const reduce = useReduceMotion();

  const spin = async () => {
    const p = retry ?? order[Math.floor(Math.random() * order.length)];
    if (lock.current || !p) return;
    lock.current = true;
    setSpinning(true);
    setError("");
    const saving = save(p).then(
      () => null,
      (e: unknown) => e ?? new Error("That draw didn’t save."),
    );
    let turning = Promise.resolve();
    const i = order.findIndex((x) => x.id === p.id);
    if (!retry && i >= 0) {
      const slice = 360 / order.length;
      const target =
        angle.current +
        turnTo(angle.current, (i + 0.2 + Math.random() * 0.6) * slice) +
        (reduce ? 0 : 360 * TURNS);
      angle.current = target;
      turning = new Promise<void>((done) =>
        Animated.timing(rotation, {
          toValue: target,
          duration: reduce ? 400 : SPIN_MS,
          easing: Easing.bezier(0.12, 0.72, 0.14, 1),
          useNativeDriver: NATIVE_DRIVER,
        }).start(() => done()),
      );
    }
    const [, failed] = await Promise.all([turning, saving]);
    if (failed) {
      setRetry(p);
      setError(errorMessage(failed) + " Nothing’s unlocked yet — Try again keeps the same draw.");
    } else {
      setRetry(null);
      setLanded((n) => n + 1);
      if (!reduce) await new Promise((done) => setTimeout(done, 450));
      onDrawn(p);
    }
    setSpinning(false);
    lock.current = false;
  };
  return { rotation, spinning, retry, error, landed, spin };
}

/** Point at `deg` degrees clockwise from 12 o'clock on a circle of radius `r` around (c, c). */
function at(c: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: c + r * Math.sin(a), y: c - r * Math.cos(a) };
}
/** Pie slice between two angles; a full turn is a disc. */
function slicePath(c: number, r: number, d0: number, d1: number) {
  if (d1 - d0 >= 359.99)
    return `M ${c - r} ${c} A ${r} ${r} 0 1 1 ${c + r} ${c} A ${r} ${r} 0 1 1 ${c - r} ${c} Z`;
  const p0 = at(c, r, d0);
  const p1 = at(c, r, d1);
  return `M ${c} ${c} L ${p0.x} ${p0.y} A ${r} ${r} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${p1.x} ${p1.y} Z`;
}

type Band = {
  key: string;
  label: string;
  color: string;
  icon: IconName;
  from: number;
  to: number;
  count: number;
};

function SpinWheel({
  order,
  categories,
  rotation,
  landed,
  spinning,
  retry,
}: {
  order: Position[];
  categories: Category[];
  rotation: Animated.Value;
  landed: number;
  spinning: boolean;
  retry: boolean;
}) {
  const { theme } = useTheme();
  const col = theme.colors;
  const { width } = useWindowDimensions();
  const size = Math.round(Math.max(260, Math.min(width - 72, 380)));
  const c = size / 2;
  const rim = c - 4;
  const R = rim - 12;
  const hub = Math.round(R * 0.32);
  const n = order.length;
  const slice = n ? 360 / n : 360;

  const bands = useMemo(() => {
    const out: Band[] = [];
    let i = 0;
    for (const k of categories) {
      const count = order.filter((p) => p.category === k.key).length;
      if (!count) continue;
      out.push({
        key: k.key,
        label: k.label,
        color: k.color,
        icon: CAT_ICON[k.key] ?? "Circle",
        from: i * slice,
        to: (i + count) * slice,
        count,
      });
      i += count;
    }
    // Anything in a kind the catalog no longer lists still gets its slices.
    if (i < n)
      out.push({
        key: "other",
        label: "Other",
        color: col.primary,
        icon: "Circle",
        from: i * slice,
        to: 360,
        count: n - i,
      });
    return out;
  }, [order, categories, slice, n, col.primary]);
  // Every other slice is shaded so each hidden position reads as its own slot.
  const stripes = useMemo(() => {
    let d = "";
    for (let i = 1; i < n; i += 2) d += slicePath(c, R, i * slice, (i + 1) * slice) + " ";
    return d;
  }, [n, c, R, slice]);
  const seams =
    bands.length > 1
      ? bands
          .map((b) => {
            const p0 = at(c, hub, b.from);
            const p1 = at(c, R, b.from);
            return `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`;
          })
          .join(" ")
      : "";

  const turn = useMemo(
    () => rotation.interpolate({ inputRange: [0, 360], outputRange: ["0deg", "360deg"] }),
    [rotation],
  );
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(appear, {
      toValue: 1,
      friction: 7,
      tension: 40,
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  }, [appear]);
  // The pointer gives a little jump when the wheel lands.
  const bump = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!landed) return;
    Animated.sequence([
      Animated.timing(bump, { toValue: 1.35, duration: 130, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(bump, {
        toValue: 1,
        friction: 4,
        tension: 120,
        useNativeDriver: NATIVE_DRIVER,
      }),
    ]).start();
  }, [landed, bump]);

  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        opacity: appear,
        transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }],
      }}
    >
      <Animated.View
        accessibilityRole="image"
        accessibilityLabel={
          n
            ? "The wheel: " +
              plural(n, "hidden position") +
              ". " +
              bands.map((b) => b.count + " " + b.label).join(", ")
            : "The wheel: every position is unlocked"
        }
        style={[
          wheelStyles.fill,
          wheelStyles.passThrough,
          { width: size, height: size, transform: [{ rotate: turn }] },
        ]}
      >
        <Svg width={size} height={size}>
          <Defs>
            <RadialGradient id="bmWheelShade" cx="50%" cy="50%" r="50%">
              <Stop offset="0.5" stopColor="#000000" stopOpacity={0} />
              <Stop offset="1" stopColor="#000000" stopOpacity={0.32} />
            </RadialGradient>
          </Defs>
          <Circle cx={c} cy={c} r={rim} fill={col.card} stroke={col.tertiary} strokeWidth={2} />
          {n === 0 ? (
            <Circle cx={c} cy={c} r={R} fill={col.secondary} />
          ) : (
            bands.map((b) => <Path key={b.key} d={slicePath(c, R, b.from, b.to)} fill={b.color} />)
          )}
          {!!stripes && <Path d={stripes} fill="#000000" opacity={0.14} />}
          <Circle cx={c} cy={c} r={R} fill="url(#bmWheelShade)" />
          {!!seams && (
            <Path d={seams} stroke={col.background} strokeWidth={3} strokeLinecap="round" />
          )}
          <Circle
            cx={c}
            cy={c}
            r={R}
            fill="none"
            stroke={col.tertiary}
            strokeWidth={1.5}
            opacity={0.8}
          />
          {Array.from({ length: STUDS }, (_, k) => {
            const p = at(c, (rim + R) / 2, (k * 360) / STUDS);
            return (
              <Circle
                key={k}
                cx={p.x}
                cy={p.y}
                r={2.3}
                fill={col.tertiary}
                opacity={k % 2 ? 0.45 : 1}
              />
            );
          })}
          <Circle cx={c} cy={c} r={hub + 7} fill={col.background} opacity={0.75} />
        </Svg>
        {bands.map((b) => {
          if (b.to - b.from < 24) return null;
          const mid = (b.from + b.to) / 2;
          const p = at(c, R * 0.68, mid);
          return (
            <View
              key={b.key}
              style={[
                wheelStyles.label,
                { left: p.x - 22, top: p.y - 26, transform: [{ rotate: mid + "deg" }] },
              ]}
            >
              <LucideIcon name={b.icon} size={20} color="#FFFFFF" />
              <RNText style={wheelStyles.count}>{b.count}</RNText>
            </View>
          );
        })}
      </Animated.View>

      {/* The pointer and the hub stay still while the wheel turns beneath them. */}
      <Animated.View
        style={[
          wheelStyles.pointer,
          wheelStyles.passThrough,
          { left: c - 16, transform: [{ scale: bump }] },
        ]}
      >
        <Svg width={32} height={38}>
          <Path
            d="M 4 3 L 28 3 L 16 34 Z"
            fill={col.tertiary}
            stroke={col.background}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Circle cx={16} cy={10} r={3.5} fill={col.background} />
        </Svg>
      </Animated.View>
      {/* The hub only shows the state; "Spin the wheel" below the wheel is the one control. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="items-center justify-center border-2 border-tertiary bg-card"
        style={[
          wheelStyles.fill,
          { left: c - hub, top: c - hub, width: hub * 2, height: hub * 2, borderRadius: hub },
        ]}
      >
        {!n ? (
          <>
            <LucideIcon name="Check" className="h-6 w-6 text-tertiary" />
            <Text className="text-caption text-muted-foreground" style={wheelStyles.small}>
              All drawn
            </Text>
          </>
        ) : spinning ? (
          <LucideIcon name="Sparkles" className="h-7 w-7 text-tertiary" />
        ) : (
          <>
            <Text className="text-h3 text-foreground">{retry ? "Retry" : "Spin"}</Text>
            <Text className="text-caption text-muted-foreground" style={wheelStyles.small}>
              {retry ? "same draw" : n + " hidden"}
            </Text>
          </>
        )}
      </View>
    </Animated.View>
  );
}

const wheelStyles = StyleSheet.create({
  fill: { position: "absolute", left: 0, top: 0 },
  passThrough: { pointerEvents: "none" },
  label: {
    position: "absolute",
    width: 44,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  count: { color: "#FFFFFF", fontSize: 12, lineHeight: 15, fontWeight: "700" },
  pointer: { position: "absolute", top: 0, width: 32, height: 38 },
  small: { fontSize: 11 },
  tag: { fontSize: 10 },
});

function Stat({
  label,
  value,
  active,
  onPress,
  hot = false,
}: {
  label: string;
  value: number;
  active: boolean;
  onPress: () => void;
  hot?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label + ": " + value}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className={
        "flex-1 items-center gap-0.5 rounded-2xl border py-3 active:opacity-80 " +
        (active
          ? "border-primary bg-primary/15"
          : hot
            ? "border-primary/40 bg-secondary"
            : "border-border bg-card")
      }
    >
      <Figure value={value} size={22} className={hot ? "text-primary" : "text-foreground"} />
      <Text className="text-caption text-muted-foreground" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------
// List rows
// ---------------------------------------------------------------------------------------------
function Heat({ n, size = "h-3.5 w-3.5" }: { n: number; size?: string }) {
  return (
    <View className="flex-row gap-0.5" accessibilityLabel={"Intensity " + n + " of 5"}>
      {[1, 2, 3, 4, 5].map((i) => (
        <LucideIcon
          key={i}
          name="Flame"
          className={size + (i <= n ? " text-primary" : " text-muted")}
        />
      ))}
    </View>
  );
}

function PositionRow({
  p,
  cat,
  partnerTitle,
  isNew = false,
  onPress,
}: {
  p: Position;
  cat?: Category;
  partnerTitle: string;
  /** Drawn in the last day. */
  isNew?: boolean;
  onPress: () => void;
}) {
  const s = p.mine?.status;
  const partnerLine =
    p.match === "both_wishlist"
      ? "💞 You both want this"
      : p.match === "both_tried"
        ? "✅ Tried together"
        : p.partner?.status === "wishlist"
          ? "✨ " + partnerTitle + " is curious"
          : "";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.name}
      onPress={onPress}
      className={
        "flex-row items-center gap-3 rounded-2xl border bg-card p-3.5 active:bg-muted web:hover:bg-muted " +
        (p.match === "both_wishlist" ? "border-primary/60" : "border-border")
      }
    >
      <View
        className="h-12 w-12 items-center justify-center rounded-2xl"
        style={{
          backgroundColor: (cat?.color ?? "#888888") + "2E",
          borderColor: cat?.color,
          borderWidth: 1,
        }}
      >
        <LucideIcon
          name={cat ? (CAT_ICON[cat.key] ?? "Circle") : "Circle"}
          size={22}
          color={cat?.color ?? "#888888"}
        />
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text className="text-h5 flex-shrink" numberOfLines={1}>
            {p.name}
          </Text>
          {p.custom && (
            <View className="rounded-full bg-tertiary/20 px-2 py-0.5">
              <Text className="text-tertiary" style={{ fontSize: 10 }}>
                OURS
              </Text>
            </View>
          )}
          {isNew && (
            <View className="rounded-full bg-primary/25 px-2 py-0.5">
              <Text className="text-foreground" style={wheelStyles.tag}>
                NEW
              </Text>
            </View>
          )}
        </View>
        <View className="flex-row items-center gap-2">
          <Heat n={p.intensity} size="h-3 w-3" />
          {!!partnerLine && (
            <Text className="text-caption text-secondary-foreground flex-shrink" numberOfLines={1}>
              {partnerLine}
            </Text>
          )}
        </View>
      </View>
      <View className="items-end gap-1">
        {s ? (
          <View
            className={
              "flex-row items-center gap-1 rounded-full px-2.5 py-1 " +
              (s === "wishlist" ? "bg-tertiary/20" : s === "tried" ? "bg-success/20" : "bg-muted")
            }
          >
            <LucideIcon
              name={STATUS_ICON[s]}
              className={
                "h-3 w-3 " +
                (s === "wishlist"
                  ? "text-tertiary"
                  : s === "tried"
                    ? "text-success"
                    : "text-muted-foreground")
              }
            />
            <Text className="text-caption">
              {s === "tried" && p.mine?.rating ? "★ " + p.mine.rating : STATUS_LABEL[s]}
            </Text>
          </View>
        ) : (
          <Text className="text-caption text-muted-foreground">Sort it</Text>
        )}
        {p.note_count > 0 && (
          <View className="flex-row items-center gap-1">
            <LucideIcon name="MessageCircle" className="h-3 w-3 text-muted-foreground" />
            <Text className="text-caption text-muted-foreground">{p.note_count}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function EmptyHint({
  filter,
  partnerTitle,
  none,
}: {
  filter: Filter;
  partnerTitle: string;
  /** Nothing drawn (or added) yet. */
  none: boolean;
}) {
  const text: Record<Filter, string> = {
    all: "Nothing unlocked in this kind yet. Spin for more.",
    unsorted: "Everything you’ve unlocked is sorted. Spin for something new.",
    wishlist:
      "Your wishlist is empty. Open a position and tap ✨ Wishlist on anything that makes you blush.",
    matches:
      "No matches yet. When you and " + partnerTitle + " both wishlist something, it lands here.",
    tried: "Nothing tried yet. Pick a match and make a night of it.",
    no: "You haven’t ruled anything out. Anything you do stays private to you.",
  };
  return (
    <View className="items-center gap-2 rounded-2xl border border-dashed border-border p-6">
      {none && <LucideIcon name="LockKeyhole" className="h-6 w-6 text-tertiary" />}
      <Hint>
        {none
          ? "Nothing’s unlocked yet. Give the wheel a spin — whatever it lands on is yours to keep."
          : text[filter]}
      </Hint>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Detail sheet: marks, partner, notes
// ---------------------------------------------------------------------------------------------
function DetailSheet({
  position,
  cat,
  inks,
  partnerTitle,
  titleOf,
  unlock,
  myId,
  fresh,
  onSpinAgain,
  onClose,
  mark,
  put,
  onEdit,
  onDeleted,
}: {
  position: Position | null;
  cat?: Category;
  inks: Record<Role, string>;
  partnerTitle: string;
  titleOf: (r: Role) => string;
  /** Who drew it and when (built-in positions). */
  unlock?: Unlock;
  myId: string | null;
  /** Just landed on the wheel: show the reveal banner. */
  fresh: boolean;
  /** Present while the wheel still has hidden positions. */
  onSpinAgain?: () => void;
  onClose: () => void;
  mark: ReturnType<typeof usePositions>["mark"];
  put: (p: Position) => void;
  onEdit: (p: Position) => void;
  onDeleted: () => void;
}) {
  const [detail, setDetail] = useState<PositionDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [note, setNote] = useState("");
  const [priv, setPriv] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const act = useAction();
  const status = useAction();
  const id = position?.id ?? null;

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const d = await loadDetail(id);
      setDetail(d);
      setLoadError("");
      put(d);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn’t load notes.");
    }
  }, [id, put]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!position)
    return (
      <Sheet open={false} onClose={onClose} title="">
        {null}
      </Sheet>
    );
  const p = position;
  const s = p.mine?.status ?? null;

  const choose = (next: Status) =>
    void status.run(async () => {
      await mark(
        p,
        s === next ? null : next,
        next === "tried" ? (p.mine?.rating ?? null) : null,
        null,
      );
    });
  const rate = (n: number) =>
    void status.run(async () => {
      await mark(p, "tried", p.mine?.rating === n ? null : n, p.mine?.tried_on ?? null);
    });
  const submit = () =>
    void act.run(async () => {
      await saveNote(editing, p.id, note, priv);
      setNote("");
      setPriv(false);
      setEditing(null);
      await refresh();
    });
  const remove = (noteId: string) =>
    void act.run(async () => {
      await deleteNote(noteId);
      if (editing === noteId) {
        setEditing(null);
        setNote("");
      }
      await refresh();
    });
  const removeCustom = () =>
    void act.run(async () => {
      await deleteCustom(p.id);
      onDeleted();
    });

  const partnerLine =
    s === "no"
      ? "🔒 Only you can see this. " + partnerTitle + " never will."
      : p.match === "both_wishlist"
        ? "💞 It’s a match — you both want to try this."
        : p.match === "both_tried"
          ? "✅ You’ve both marked this tried" +
            (p.partner?.rating ? " · " + partnerTitle + " gave it ★ " + p.partner.rating : "") +
            "."
          : p.partner?.status === "wishlist"
            ? "✨ " + partnerTitle + " has this on their wishlist."
            : p.partner?.status === "tried"
              ? "✅ " +
                partnerTitle +
                " marked this tried" +
                (p.partner.rating ? " · ★ " + p.partner.rating : "") +
                "."
              : partnerTitle + " hasn’t shared a feeling on this one yet.";

  return (
    <Sheet
      open
      onClose={onClose}
      eyebrow={(fresh ? "You drew · " : "") + (cat?.emoji ?? "") + "  " + (cat?.label ?? "")}
      title={p.name}
      maxHeight={0.9}
    >
      {fresh && (
        <View className="flex-row items-center gap-3 rounded-2xl border border-tertiary/40 bg-tertiary/10 p-3.5">
          <LucideIcon name="Sparkles" className="h-5 w-5 text-tertiary" />
          <View className="flex-1 gap-0.5">
            <Text className="text-h6 text-tertiary">Fresh from the wheel</Text>
            <Text className="text-caption text-muted-foreground">
              Unlocked for you both, for good.
            </Text>
          </View>
          {!!onSpinAgain && <SmallButton icon="Dices" label="Spin again" onPress={onSpinAgain} />}
        </View>
      )}
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-2">
          <Text className="text-caption text-muted-foreground uppercase tracking-[1.5px]">
            Intensity
          </Text>
          <Heat n={p.intensity} />
        </View>
        {p.custom ? (
          <Text className="text-caption text-tertiary">One of yours</Text>
        ) : unlock ? (
          <Text className="flex-shrink text-right text-caption text-muted-foreground">
            {(!unlock.by
              ? "Drawn"
              : unlock.by === myId
                ? "Drawn by you"
                : "Drawn by " + partnerTitle) +
              " · " +
              formatWhen(unlock.at)}
          </Text>
        ) : null}
      </View>
      {!!p.summary && <Text className="text-body leading-6">{p.summary}</Text>}
      {!!p.safety && (
        <View className="flex-row gap-3 rounded-2xl border border-tertiary/30 bg-tertiary/10 p-3.5">
          <LucideIcon name="ShieldCheck" className="h-5 w-5 text-tertiary" />
          <Text className="flex-1 text-body leading-6">{p.safety}</Text>
        </View>
      )}
      {p.gear.length > 0 && (
        <View className="gap-2">
          <Eyebrow>What you’ll need</Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            {p.gear.map((g) => (
              <View key={g} className="rounded-full border border-border bg-card px-3 py-1.5">
                <Text className="text-caption">{g}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      <View className="gap-2.5">
        <Eyebrow>Your call</Eyebrow>
        <View className="flex-row gap-2">
          {(["wishlist", "tried", "no"] as Status[]).map((k) => {
            const on = s === k;
            return (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={STATUS_LABEL[k] + (on ? ", selected. Tap to clear" : "")}
                disabled={status.busy}
                onPress={() => choose(k)}
                className={
                  "flex-1 items-center gap-1 rounded-2xl border py-3 active:opacity-80 " +
                  (on
                    ? k === "wishlist"
                      ? "border-tertiary bg-tertiary/20"
                      : k === "tried"
                        ? "border-success bg-success/20"
                        : "border-muted-foreground bg-muted"
                    : "border-border bg-card")
                }
              >
                <LucideIcon
                  name={STATUS_ICON[k]}
                  className={
                    "h-5 w-5 " +
                    (on
                      ? k === "wishlist"
                        ? "text-tertiary"
                        : k === "tried"
                          ? "text-success"
                          : "text-foreground"
                      : "text-muted-foreground")
                  }
                />
                <Text className="text-h6">{STATUS_LABEL[k]}</Text>
              </Pressable>
            );
          })}
        </View>
        {s === "tried" && (
          <View className="flex-row items-center justify-between rounded-2xl bg-card px-4 py-3">
            <View className="flex-row gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable
                  key={n}
                  accessibilityRole="button"
                  accessibilityLabel={"Rate " + n + " of 5"}
                  hitSlop={6}
                  onPress={() => rate(n)}
                >
                  <LucideIcon
                    name="Star"
                    className={
                      "h-7 w-7 " + ((p.mine?.rating ?? 0) >= n ? "text-tertiary" : "text-muted")
                    }
                  />
                </Pressable>
              ))}
            </View>
            {!!p.mine?.tried_on && (
              <Text className="text-caption text-muted-foreground">
                {formatDay(p.mine.tried_on)}
              </Text>
            )}
          </View>
        )}
        <ErrorBox message={status.error} />
        <Text className="text-body text-secondary-foreground leading-6">{partnerLine}</Text>
      </View>

      <View className="gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <Eyebrow>{"Notes" + (detail?.notes.length ? " · " + detail.notes.length : "")}</Eyebrow>
          <SmallButton
            icon="MessagesSquare"
            label="Talk it over"
            onPress={() => {
              onClose();
              router.push(to(R.circleChat, { position: p.id }));
            }}
          />
        </View>
        {!detail && !loadError && <Skeleton rows={1} lines={1} />}
        <ErrorBox message={loadError} />
        {detail?.notes.length === 0 && (
          <Hint>No notes yet. Plans, fantasies, how it went — leave one.</Hint>
        )}
        {detail?.notes.map((n) => (
          <View
            key={n.id}
            className="gap-1.5 rounded-2xl bg-card p-3.5"
            style={{ borderLeftWidth: 4, borderLeftColor: inks[n.author_role] }}
          >
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-row items-center gap-1.5">
                <Text className="text-h6" style={{ color: inks[n.author_role] }}>
                  {n.mine ? "You" : titleOf(n.author_role)}
                </Text>
                {n.is_private && (
                  <View className="flex-row items-center gap-1">
                    <LucideIcon name="Lock" className="h-3 w-3 text-muted-foreground" />
                    <Text className="text-caption text-muted-foreground">only you</Text>
                  </View>
                )}
              </View>
              <Text className="text-caption text-muted-foreground">{formatWhen(n.created_at)}</Text>
            </View>
            <Text className="text-body leading-6">{n.body}</Text>
            {n.mine && (
              <View className="flex-row gap-4 pt-1">
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    setEditing(n.id);
                    setNote(n.body);
                    setPriv(n.is_private);
                  }}
                >
                  <Text className="text-caption text-secondary-foreground">Edit</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  disabled={act.busy}
                  onPress={() => remove(n.id)}
                >
                  <Text className="text-caption text-destructive">Delete</Text>
                </Pressable>
              </View>
            )}
          </View>
        ))}
        <View className="gap-3 rounded-2xl border border-border bg-card/60 p-3.5">
          <Textarea
            accessibilityLabel={editing ? "Edit your note" : "Add a note"}
            value={note}
            onChangeText={setNote}
            maxLength={LIMITS.note}
            placeholder={editing ? "Edit your note…" : "Ideas, limits, how it went…"}
            className="rounded-xl bg-background"
          />
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-row items-center gap-2 flex-1">
              <Toggle
                value={priv}
                onPress={() => setPriv((v) => !v)}
                label="Private note, only me"
              />
              <Text className="text-caption text-muted-foreground flex-shrink">
                {priv ? "Only you will see it" : "Shared with " + partnerTitle}
              </Text>
            </View>
            <SmallButton
              icon={editing ? "Check" : "Send"}
              label={editing ? "Save" : "Post"}
              disabled={act.busy || !note.trim()}
              onPress={submit}
            />
          </View>
          {!!editing && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setEditing(null);
                setNote("");
                setPriv(false);
              }}
            >
              <Text className="text-caption text-muted-foreground">Cancel editing</Text>
            </Pressable>
          )}
          <ErrorBox message={act.error} />
        </View>
      </View>

      {p.created_by_me && (
        <View className="gap-2">
          <View className="flex-row gap-2">
            <SmallButton icon="Pencil" label="Edit position" onPress={() => onEdit(p)} />
            <SmallButton
              icon="Trash2"
              label={confirmDelete ? "Tap again to delete" : "Delete"}
              disabled={act.busy}
              onPress={() => (confirmDelete ? removeCustom() : setConfirmDelete(true))}
            />
          </View>
          {confirmDelete && (
            <Hint>
              {"Deleting removes both your marks and every note on it, for " +
                partnerTitle +
                " too."}
            </Hint>
          )}
        </View>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// Add / edit a custom position
// ---------------------------------------------------------------------------------------------
function CustomSheet({
  state,
  categories,
  onChange,
  onClose,
  onSaved,
}: {
  state: { id: string | null; draft: CustomDraft } | null;
  categories: Category[];
  onChange: (d: CustomDraft) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const a = useAction();
  const [gearText, setGearText] = useState("");
  const openKey = state ? (state.id ?? "new") : null;
  useEffect(() => {
    if (state) setGearText(state.draft.gear.join(", "));
    // Only when the sheet opens for a different position.
  }, [openKey]);
  if (!state)
    return (
      <Sheet open={false} onClose={onClose} title="">
        {null}
      </Sheet>
    );
  const d = state.draft;
  const label = (k: string) => {
    const c = categories.find((x) => x.key === k);
    return c ? c.emoji + " " + c.label : k;
  };
  const save = () =>
    void a.run(async () => {
      await saveCustom(state.id, {
        ...d,
        gear: gearText
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean)
          .slice(0, LIMITS.gear),
      });
      onSaved();
    });
  return (
    <Sheet
      open
      onClose={onClose}
      eyebrow="Just for you two"
      title={state.id ? "Edit your position" : "Add your own"}
      maxHeight={0.9}
    >
      <Field
        label="Name"
        value={d.name}
        onChange={(name) => onChange({ ...d, name })}
        maxLength={LIMITS.name}
        placeholder="Our hotel special"
      />
      <Choice
        label="Kind"
        choices={categories.map((c) => c.key)}
        value={d.category}
        onChange={(v) => onChange({ ...d, category: v as CategoryKey })}
        display={label}
      />
      <Choice
        label="Intensity"
        choices={["1", "2", "3", "4", "5"]}
        value={String(d.intensity)}
        onChange={(v) => onChange({ ...d, intensity: Number(v) })}
        display={(v) => "🔥".repeat(Number(v))}
      />
      <Field
        label="How it goes"
        value={d.summary}
        onChange={(summary) => onChange({ ...d, summary })}
        multiline
        maxLength={LIMITS.summary}
        placeholder="Who goes where, and what happens…"
      />
      <Field
        label="Safety notes"
        value={d.safety}
        onChange={(safety) => onChange({ ...d, safety })}
        multiline
        maxLength={LIMITS.safety}
        placeholder="Check-ins, signals, what to watch for"
      />
      <Field
        label="Gear (comma separated)"
        value={gearText}
        onChange={setGearText}
        maxLength={400}
        placeholder="Cuffs, blindfold, pillow"
      />
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Saving…" : state.id ? "Save changes" : "Add to our circle"}
        icon="Plus"
        disabled={a.busy || !d.name.trim()}
        onPress={save}
      />
    </Sheet>
  );
}

/** Entry card for Us › Together: a glowing teaser with live counts that opens the wheel. */
export function CircleCard() {
  const { lib, reload } = usePositions();
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const rec = useData("records");
  const circle = useMemo(
    () => (lib && rec.ready ? circleOf(lib, unlocksFrom(rec.notes)) : null),
    [lib, rec.ready, rec.notes],
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        "Open The Circle and spin the wheel" +
        (circle ? ". " + circle.drawn + " of " + circle.builtIns + " positions unlocked" : "")
      }
      onPress={() => router.push(R.positions)}
      className="overflow-hidden rounded-3xl border border-primary/40 bg-secondary p-5 active:opacity-90"
    >
      <View className="absolute -right-10 -top-10 h-40 w-40 rounded-full border-[10px] border-primary/20" />
      <View className="absolute -right-2 top-6 h-24 w-24 rounded-full border-4 border-tertiary/25" />
      <View className="gap-2">
        <Eyebrow>
          {circle
            ? "The Circle · " + circle.drawn + " of " + circle.builtIns + " unlocked"
            : "The Circle"}
        </Eyebrow>
        <Text className="text-h2">Spin the wheel</Text>
        <Hint>
          Draw a position at random. Once it’s drawn, it’s unlocked for you both — for good.
        </Hint>
        <View className="mt-1 flex-row items-center gap-3">
          <View className="flex-1 flex-row flex-wrap items-center gap-x-4 gap-y-1">
            {circle ? (
              <>
                <Text className="text-h6 text-primary">
                  {plural(circle.counts.matches, "match", "matches") + " 💞"}
                </Text>
                <Text className="text-h6 text-tertiary">
                  {circle.counts.wishlist + " wishlisted"}
                </Text>
                <Text className="text-h6 text-muted-foreground">
                  {circle.pool.length ? circle.pool.length + " still hidden" : "All drawn"}
                </Text>
              </>
            ) : (
              <Text className="text-h6 text-secondary-foreground">Open the wheel</Text>
            )}
          </View>
          <LucideIcon name="ChevronRight" className="h-5 w-5 text-secondary-foreground" />
        </View>
      </View>
    </Pressable>
  );
}
