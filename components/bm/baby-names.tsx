import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Input } from "~/components/ui/input";
import {
  Action,
  Choice,
  ErrorBox,
  Hint,
  Loading,
  MenuGroup,
  Section,
  Segmented,
  Sheet,
  SmallButton,
  Text,
  plural,
  useAction,
} from "./ui";
import {
  Bow,
  Celebration,
  DuelSheet,
  NameWord,
  type Party,
  RIBBON,
  RibbonBurst,
  RibbonTag,
  RoundButton,
  useReducedMotion,
} from "./baby-names-parts";
import { NamePageSheet } from "./baby-name-page";
import LucideIcon from "~/lib/icons/LucideIcon";
import { errorMessage } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { buzz } from "~/lib/bm/haptics";
import { type DuelSource, useBabyNameDuel } from "~/lib/bm/baby-name-duels";
import {
  type BabyName,
  type Board,
  type Gender,
  NAME_MAX,
  type Vote,
  addName,
  crownName,
  isNewMatch,
  nameSize,
  parseName,
  suggestNames,
  useBabyNames,
  useBabyNamesCache,
  useBabyNamesLive,
  voteName,
} from "~/lib/bm/baby-names";
import {
  CLASSIC_NAMES,
  type EnrichedBabyName,
  babyNameKey,
  enrichBabyName,
  isEnglishStarterName,
  lookupCuratedName,
  nameSearchKey,
  rankedNameIdeas,
} from "~/lib/bm/baby-names-catalog";

type Pane = "heart" | "catalog" | "discover" | "mine";
type PendingVote = Record<string, { vote: Vote | null; seq: number }>;
type UndoVote = { name: BabyName; seq: number };
type NameChoice = Pick<BabyName, "name" | "gender">;
type UnlistedName = Pick<BabyName, "name" | "gender" | "origin" | "meaning"> & {
  id: null;
  added_by: null;
  mine: null;
};
type DeckName = (BabyName | UnlistedName) & { rank?: number };
const NATIVE = Platform.OS !== "web";
const SWIPE = 110;
/** Wait for one sheet to slide away before another opens (iOS can't present over a closing one). */
const AFTER_SHEET = 380;

/**
 * Family planning → Baby names: heart or pass names one card at a time, the catalog of names you
 * both hearted, and the names you added. Votes and crowns stay private. A personal duel reveals
 * only the hearted names its player deliberately brings into that session.
 */
export function BabyNamesTab({ focus, onFocused }: { focus?: string; onFocused?: () => void }) {
  const bm = useBM();
  const rel = bm.relationship;
  const partner = rel?.role === "wife" ? husbandTitle(rel) : wifeTitle(rel);
  const live = useBabyNamesLive();
  const board = useBabyNames(true, live);
  const cache = useBabyNamesCache();
  const [pane, setPane] = useState<Pane>("discover");
  const [nameQuery, setNameQuery] = useState("");
  const [nameGender, setNameGender] = useState<"all" | Gender>("all");
  const [adding, setAdding] = useState(false);
  const [addPrefill, setAddPrefill] = useState<NameChoice | null>(null);
  const openAdd = (choice?: NameChoice) => {
    setAddPrefill(choice ?? null);
    setAdding(true);
  };
  const [page, setPage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [duelId, setDuelId] = useState<string | null>(null);
  const [duelOpen, setDuelOpen] = useState(false);
  const [dismissedDuelId, setDismissedDuelId] = useState<string | null>(null);
  const liveDuel = useBabyNameDuel(duelId);

  /* ── Celebrations: one at a time, the rest wait their turn. ── */
  const [party, setParty] = useState<Party | null>(null);
  const partyNow = useRef<Party | null>(null);
  const waiting = useRef<Party[]>([]);
  const show = (p: Party | null) => {
    partyNow.current = p;
    setParty(p);
  };
  const celebrate = useCallback((p: Party) => {
    // A live update and your own vote or crown can report the same moment: celebrate it once.
    const same = (q: Party | null) =>
      !!q && q.kind === p.kind && babyNameKey(q.name) === babyNameKey(p.name);
    if (same(partyNow.current) || waiting.current.some(same)) return;
    if (partyNow.current) waiting.current.push(p);
    else show(p);
  }, []);
  const nextParty = () => show(waiting.current.shift() ?? null);

  /* ── Votes on their way to the server show at once and save in order. ── */
  const [pending, setPending] = useState<PendingVote>({});
  const seq = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [undo, setUndo] = useState<UndoVote[]>([]);
  const [top, setTop] = useState<string | null>(null);
  const data = board.data;
  const names = useMemo(
    () =>
      (data?.names ?? []).map((name) => {
        const change = pending[babyNameKey(name)];
        return enrichBabyName(change ? { ...name, mine: change.vote } : name);
      }),
    [data, pending],
  );
  const matchingNames = useMemo(() => {
    const q = nameSearchKey(nameQuery);
    return names.filter((n) => {
      if (nameGender !== "all" && n.gender !== nameGender) return false;
      return !q || [n.name, n.origin, n.meaning].some((v) => nameSearchKey(v).includes(q));
    });
  }, [names, nameQuery, nameGender]);
  const duelLaunch = useAction();
  const shortlist = names.filter((name) => name.match && !name.match.decided_at);
  const personalHearts = (data?.names ?? []).filter((name) => name.mine === "heart").map(enrichBabyName);
  useEffect(() => {
    const activeId = liveDuel.active?.id;
    if (activeId && activeId !== dismissedDuelId) {
      if (activeId !== duelId) setDuelId(activeId);
      setDuelOpen(true);
    }
  }, [liveDuel.active?.id, dismissedDuelId, duelId]);

  function launchDuel(source: DuelSource, gender: Gender, candidates: EnrichedBabyName[]) {
    if (liveDuel.active) {
      setDismissedDuelId(null);
      setDuelId(liveDuel.active.id);
      setDuelOpen(true);
      return;
    }
    void duelLaunch.run(async () => {
      const session = await liveDuel.start(source, gender, candidates.map((name) => name.id));
      setDismissedDuelId(null);
      setDuelId(session.id);
      setDuelOpen(true);
    });
  }
  const deck = useMemo(() => {
    const open = matchingNames.filter(
      (n) => n.mine === null && (!n.built_in || isEnglishStarterName(n) || n.id === top),
    );
    const i = top ? open.findIndex((n) => n.id === top) : -1;
    return i > 0 ? [open[i], ...open.slice(0, i), ...open.slice(i + 1)] : open;
  }, [matchingNames, top]);
  // The card on top stays put while the board re-reads underneath it.
  const topId = deck[0]?.id ?? null;
  useEffect(() => {
    if (topId && topId !== top) setTop(topId);
  }, [topId, top]);

  /* ── Matches and decisions made by the partner while you're here. ── */
  const seen = useRef<{ matches: Set<string>; decided: Set<string> } | null>(null);
  useEffect(() => {
    if (!data) return;
    const matched = data.names.filter((n) => !!n.match);
    const decided = (["girl", "boy"] as const).flatMap((g) => {
      const d = data.decided[g];
      return d ? [{ ...d, gender: g }] : [];
    });
    if (!seen.current) {
      seen.current = {
        matches: new Set(matched.map(babyNameKey)),
        decided: new Set(decided.map(babyNameKey)),
      };
      return;
    }
    const s = seen.current;
    const fresh = matched.filter((n) => !s.matches.has(babyNameKey(n)));
    // A paused match can match again later, so forget names that aren't matches any more.
    s.matches = new Set(matched.map(babyNameKey));
    const crowned = decided.filter((d) => !s.decided.has(babyNameKey(d)));
    s.decided = new Set(decided.map(babyNameKey));
    if (fresh.length) celebrate({ kind: "match", name: fresh[0], more: fresh.length - 1 });
    crowned.forEach((d) => celebrate({ kind: "decided", name: d }));
  }, [data, celebrate]);

  /* ── Opening a name from the Inbox or the Diary (?name=<id>). ── */
  const handledFocus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focus) {
      handledFocus.current = undefined;
      return;
    }
    if (!data || handledFocus.current === focus) return;
    handledFocus.current = focus;
    const n = data.names.find((x) => x.id === focus);
    setNameQuery("");
    setNameGender("all");
    if (!n || n.match) {
      setPane("catalog");
    } else if (n && n.mine === null) {
      setPane("heart");
      setTop(n.id);
    } else {
      setPane("mine");
    }
    if (n) setPage(n.id);
    onFocused?.();
  }, [focus, data, onFocused]);

  const settle = (key: string, s: number) =>
    setPending((p) => {
      if (p[key]?.seq !== s) return p;
      const rest = { ...p };
      delete rest[key];
      return rest;
    });
  const queue = (task: () => Promise<void>, failed: () => void) => {
    chain.current = chain.current.then(async () => {
      try {
        await task();
      } catch (e) {
        failed();
        setError(errorMessage(e));
      }
    });
  };
  /** Heart, pass, or `null` to take your vote back. */
  function vote(n: BabyName, v: Vote | null, fromDeck: boolean, undoing?: UndoVote) {
    setError("");
    setNotice("");
    if (v) buzz("tap");
    const s = ++seq.current;
    const key = babyNameKey(n);
    setPending((p) => ({ ...p, [key]: { vote: v, seq: s } }));
    if (fromDeck) setUndo((u) => [...u.slice(-29), { name: n, seq: s }]);
    if (v === null) setTop(n.id);
    const hadMatch = !!n.match;
    queue(
      async () => {
        await cache.hold();
        const r = await voteName(n.id, v);
        // A poll that started while this vote was saving mustn't bring the old answer back.
        await cache.hold();
        if (r.just_matched) {
          seen.current?.matches.add(babyNameKey(r.name));
          celebrate({ kind: "match", name: r.name });
        }
        cache.place(r.name);
        settle(key, s);
        if (r.just_matched || hadMatch !== !!r.name.match) void cache.reload();
        if (!fromDeck || n.id === page) {
          void cache.reloadCard(n.id);
          if (page && page !== n.id) void cache.reloadCard(page);
        }
      },
      () => {
        settle(key, s);
        if (fromDeck) {
          setUndo((u) => u.filter((x) => x.seq !== s));
          setTop(n.id);
        }
        if (undoing) {
          setUndo((u) => [...u, undoing].sort((a, b) => a.seq - b.seq).slice(-30));
        }
      },
    );
  }
  function undoLast() {
    const last = undo[undo.length - 1];
    if (!last) return;
    const n = names.find((x) => babyNameKey(x) === babyNameKey(last.name)) ?? last.name;
    setUndo((u) => u.filter((x) => x.seq !== last.seq));
    vote(n, null, false, last);
  }
  /** A hearted built-in idea becomes your own name, so the partner gets to vote on it too. */
  const sharing = useAction();
  function share(n: BabyName) {
    void sharing.run(async () => {
      const r = await addName(n.name, n.gender);
      buzz("tap");
      if (r.just_matched) {
        seen.current?.matches.add(babyNameKey(r.name));
        celebrate({ kind: "match", name: r.name });
      } else setNotice(r.name.name + " is in " + partner + "’s deck now.");
      await cache.reload();
    });
  }
  const ideas = useAction();
  function toggleIdeas(g: Gender) {
    if (!data) return;
    const was = data.suggestions;
    const next = g === "girl" ? { ...was, girls: !was.girls } : { ...was, boys: !was.boys };
    void ideas.run(async () => {
      cache.setSuggestions(next);
      try {
        await suggestNames(g === "girl" ? { girls: next.girls } : { boys: next.boys });
      } catch (e) {
        cache.setSuggestions(was);
        throw e;
      }
      buzz("tap");
      await cache.reload();
    });
  }
  const openPage = (id: string) => setTimeout(() => setPage(id), AFTER_SHEET);
  const onCrowned = (r: { name: BabyName; just_decided: boolean }) => {
    cache.place(r.name);
    void cache.reload();
    if (!r.just_decided) return;
    seen.current?.decided.add(babyNameKey(r.name));
    celebrate({ kind: "decided", name: r.name });
  };

  if (!data)
    return (
      <Loading
        rows={2}
        error={board.error ? errorMessage(board.error) : ""}
        onRetry={async () => {
          await board.refetch();
        }}
      />
    );
  return (
    <View className="gap-4">
      <Segmented
        value={pane}
        onChange={(p) => {
          setPane(p);
          setNotice("");
        }}
        options={[
          { key: "discover", label: "Discover" },
          { key: "heart", label: "Heart names" },
          { key: "catalog", label: "Our catalog" },
          { key: "mine", label: "Added by me" },
        ]}
      />
      <ErrorBox message={error || sharing.error || duelLaunch.error} />
      {liveDuel.active && liveDuel.active.id === dismissedDuelId ? (
        <View className="flex-row flex-wrap items-center justify-between gap-3 rounded-2xl border border-tertiary/40 bg-card px-4 py-3">
          <View className="flex-1 gap-1">
            <Text className="text-h6">Your live duel is waiting</Text>
            <Text className="text-caption text-muted-foreground">Both phones are on the same round.</Text>
          </View>
          <SmallButton
            icon="Crown"
            label="Rejoin the ring"
            onPress={() => {
              setDismissedDuelId(null);
              const id = liveDuel.active?.id;
              if (id) {
                setDuelId(id);
                setDuelOpen(true);
              }
            }}
          />
        </View>
      ) : null}
      {!liveDuel.active && liveDuel.session?.id === dismissedDuelId ? (
        <View className="flex-row flex-wrap items-center justify-between gap-3 rounded-2xl border border-tertiary/40 bg-card px-4 py-3">
          <View className="flex-1 gap-1">
            <Text className="text-h6">
              {liveDuel.session.status === "completed"
                ? "The winner is " + (liveDuel.session.champion?.name ?? "your final name")
                : "That duel ended early"}
            </Text>
            <Text className="text-caption text-muted-foreground">Your name lists are still untouched.</Text>
          </View>
          <SmallButton
            icon="Crown"
            label="See the result"
            onPress={() => {
              setDismissedDuelId(null);
              setDuelOpen(true);
            }}
          />
        </View>
      ) : null}
      {!!notice && (
        <View className="flex-row items-center gap-2 rounded-2xl bg-muted px-4 py-3">
          <LucideIcon name="Check" className="h-4 w-4 text-success" />
          <Text accessibilityLiveRegion="polite" className="flex-1 text-body leading-6">
            {notice}
          </Text>
        </View>
      )}
      {pane === "heart" && (
        <>
          <NameFilters
            query={nameQuery}
            gender={nameGender}
            count={deck.length}
            onQuery={setNameQuery}
            onGender={setNameGender}
          />
          <Deck
            deck={deck}
            hasNames={names.length > 0}
            partner={partner}
            canUndo={undo.length > 0}
            onVote={(n, v) => vote(n, v, true)}
            onUndo={undoLast}
            onOpen={setPage}
          />
          <DuelLaunchers
            source="personal"
            names={personalHearts}
            active={!!liveDuel.active}
            busy={duelLaunch.busy}
            onStart={launchDuel}
          />
          <Action icon="Plus" label="Add a name" onPress={() => openAdd()} />
          <IdeasCard
            suggestions={data.suggestions}
            busy={ideas.busy}
            error={ideas.error}
            onToggle={toggleIdeas}
          />
        </>
      )}
      {pane === "catalog" && (
        <>
          <NameFilters
            query={nameQuery}
            gender={nameGender}
            count={matchingNames.filter((n) => !!n.match).length}
            onQuery={setNameQuery}
            onGender={setNameGender}
          />
          <Catalog
            names={matchingNames}
            decided={data.decided}
            hasMatches={names.some((n) => !!n.match)}
            partner={partner}
            onOpen={setPage}
            onHeartNames={() => setPane("discover")}
          />
          <DuelLaunchers
            source="shared"
            names={shortlist}
            active={!!liveDuel.active}
            busy={duelLaunch.busy}
            onStart={launchDuel}
          />
        </>
      )}
      {pane === "discover" && (
        <DiscoveryPane
          query={nameQuery}
          gender={nameGender}
          onQuery={setNameQuery}
          onGender={setNameGender}
          names={names}
          pending={pending}
          partner={partner}
          canUndo={undo.length > 0}
          onUndo={undoLast}
          onVote={(n, v) => vote(n, v, true)}
          onOpen={setPage}
          onAdd={openAdd}
        />
      )}
      {pane === "mine" && (
        <MyNames
          names={names}
          partner={partner}
          busy={sharing.busy}
          onOpen={setPage}
          onAdd={() => openAdd()}
          onHeart={(n) => vote(n, "heart", false)}
          onShare={share}
        />
      )}
      <AddNameSheet
        open={adding}
        prefill={addPrefill}
        partner={partner}
        onClose={() => setAdding(false)}
        onAdded={(r) => {
          void cache.reload();
          if (!r.just_matched) return;
          seen.current?.matches.add(babyNameKey(r.name));
          setAdding(false);
          setTimeout(() => celebrate({ kind: "match", name: r.name }), AFTER_SHEET);
        }}
      />
      <NamePageSheet
        id={page}
        partner={partner}
        onClose={() => setPage(null)}
        onVote={(n, v) => {
          vote(n, v, false);
          // Taking a heart back on a match takes it out of the catalog: close the page.
          if (v === null && n.match) setPage(null);
        }}
        onCrowned={onCrowned}
        onRemoved={(n) => {
          setPage(null);
          setNotice(n.name + " is gone from both of your lists.");
          void cache.reload();
        }}
      />
      {duelId ? (
        <DuelSheet
          open={duelOpen}
          session={liveDuel.session ?? null}
          loading={liveDuel.sessionLoading}
          partner={partner}
          onChoose={liveDuel.choose}
          onRestart={(session) => {
            void duelLaunch.run(async () => {
              const next = await liveDuel.start(session.source_type, session.gender, session.candidate_ids);
              setDismissedDuelId(null);
              setDuelId(next.id);
              setDuelOpen(true);
            });
          }}
          remoteError={
            duelLaunch.error || (liveDuel.sessionError ? errorMessage(liveDuel.sessionError) : "")
          }
          onAbandon={liveDuel.abandon}
          onClose={() => {
            setDismissedDuelId(duelId);
            setDuelOpen(false);
          }}
          onCrown={async (name) => {
            const r = await crownName(name.id, true);
            buzz(r.just_decided ? "success" : "tap");
            setDismissedDuelId(duelId);
            setDuelOpen(false);
            if (r.just_decided) setTimeout(() => onCrowned(r), AFTER_SHEET);
            else {
              onCrowned(r);
              setNotice(r.name.name + " is your private crown.");
            }
          }}
        />
      ) : null}
      <Celebration
        party={party}
        onClose={nextParty}
        onOpen={(id) => {
          nextParty();
          setPane("catalog");
          openPage(id);
        }}
      />
    </View>
  );
}

function DuelLaunchers({
  source,
  names,
  active,
  busy,
  onStart,
}: {
  source: DuelSource;
  names: EnrichedBabyName[];
  active: boolean;
  busy: boolean;
  onStart: (source: DuelSource, gender: Gender, candidates: EnrichedBabyName[]) => void;
}) {
  if (active || !(["girl", "boy"] as const).some((gender) => names.filter((name) => name.gender === gender).length >= 2))
    return null;
  return (
    <View className="gap-3 rounded-2xl border border-tertiary/35 bg-card px-4 py-4">
      <View className="gap-1">
        <Text className="text-h5">
          {source === "personal" ? "Your picks, head to head" : "Put your matches in the ring"}
        </Text>
        <Text className="text-body leading-6 text-muted-foreground">
          {source === "personal"
            ? "Choose from names you hearted. Your partner sees only the picks you bring into this duel."
            : "Your shared matches face off until one name wears the crown."}
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {(["girl", "boy"] as const).map((gender) => {
          const candidates = names.filter((name) => name.gender === gender);
          if (candidates.length < 2) return null;
          return (
            <SmallButton
              key={gender}
              icon="Crown"
              disabled={busy}
              label={
                (gender === "girl" ? "Girl names · " : "Boy names · ") +
                plural(candidates.length, "name")
              }
              onPress={() => onStart(source, gender, candidates)}
            />
          );
        })}
      </View>
      {busy ? <Text className="text-caption text-muted-foreground">Getting the ring ready…</Text> : null}
    </View>
  );
}

/* ───────────────────────────── The deck ───────────────────────────── */

function NameFilters({
  query,
  gender,
  count,
  placeholder = "Search names, origin or meaning",
  onQuery,
  onGender,
}: {
  query: string;
  gender: "all" | Gender;
  count?: number;
  placeholder?: string;
  onQuery: (value: string) => void;
  onGender: (value: "all" | Gender) => void;
}) {
  return (
    <View className="gap-2 rounded-2xl border border-border bg-card p-3">
      <View className="flex-row items-center gap-2">
        <Input
          value={query}
          onChangeText={onQuery}
          placeholder={placeholder}
          accessibilityLabel="Search baby names"
          returnKeyType="search"
          autoCorrect={false}
          maxLength={80}
          className="h-11 flex-1 rounded-xl border-border bg-background"
        />
        {!!query && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            className="h-11 w-11 items-center justify-center rounded-xl border border-border web:focus-visible:ring-2 web:focus-visible:ring-ring"
            onPress={() => onQuery("")}
          >
            <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
          </Pressable>
        )}
      </View>
      <Choice
        row
        label="Name type"
        choices={["all", "girl", "boy"]}
        value={gender}
        onChange={(v) => onGender(v as "all" | Gender)}
        display={(v) => (v === "all" ? "All" : v === "girl" ? "Girls" : "Boys")}
      />
      {count !== undefined && (
        <Text className="text-caption text-muted-foreground">{plural(count, "name")} in this view</Text>
      )}
    </View>
  );
}

function DiscoveryPane({
  query,
  gender,
  onQuery,
  onGender,
  names,
  pending,
  partner,
  canUndo,
  onUndo,
  onVote,
  onOpen,
  onAdd,
}: {
  query: string;
  gender: "all" | Gender;
  onQuery: (value: string) => void;
  onGender: (value: "all" | Gender) => void;
  names: BabyName[];
  pending: PendingVote;
  partner: string;
  canUndo: boolean;
  onUndo: () => void;
  onVote: (name: BabyName, vote: Vote | null) => void;
  onOpen: (id: string) => void;
  onAdd: (choice?: NameChoice) => void;
}) {
  const [origin, setOrigin] = useState("");
  const [originSearch, setOriginSearch] = useState("");
  const [originOpen, setOriginOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const search = nameSearchKey(query);
  const localByName = useMemo(() => new Map(names.map((name) => [babyNameKey(name), name])), [names]);
  const candidates = useMemo(() => rankedNameIdeas(gender), [gender]);
  const options = useMemo(() => {
    const q = nameSearchKey(originSearch);
    const counts = new Map<string, number>();
    for (const name of candidates) {
      if (name.origin && nameSearchKey(name.origin).includes(q)) {
        counts.set(name.origin, (counts.get(name.origin) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 30);
  }, [candidates, originSearch]);
  const results = useMemo(() => {
    const relevance = (name: (typeof candidates)[number]) => {
      if (name.searchName === search) return 0;
      if (name.searchName.startsWith(search)) return 1;
      return name.searchName.includes(search) ? 2 : 3;
    };
    return candidates
      .filter(
        (name) =>
          (!origin || name.origin === origin) &&
          (!search || name.searchName.includes(search) || nameSearchKey(name.origin).includes(search)),
      )
      .sort((a, b) => relevance(a) - relevance(b) || a.rank - b.rank);
  }, [candidates, origin, search]);
  const pageSize = 30;
  const page = results.slice(offset, offset + pageSize).map((idea): DeckName => {
    const key = babyNameKey(idea);
    const saved = localByName.get(key) ?? parseName({ ...idea, built_in: true });
    if (!saved) return { ...idea, id: null, added_by: null, mine: null };
    return {
      ...saved,
      origin: idea.origin || saved.origin,
      meaning: idea.meaning || saved.meaning,
      rank: idea.rank,
      mine: pending[key] ? pending[key].vote : saved.mine,
    };
  });
  const hasMore = offset + pageSize < results.length;
  const seenExact = search
    ? page.filter(
        (name): name is BabyName => !!name.id && name.mine !== null && nameSearchKey(name.name) === search,
      )
    : [];
  const setSearch = (value: string) => {
    setOffset(0);
    setSkipped(new Set());
    onQuery(value);
  };
  const selectOrigin = (value: string) => {
    setOffset(0);
    setSkipped(new Set());
    setOrigin(value);
    setOriginSearch("");
    setOriginOpen(false);
  };

  return (
    <View className="gap-3">
      <NameFilters
        query={query}
        gender={gender}
        placeholder="Search a name or origin"
        onQuery={setSearch}
        onGender={(value) => {
          selectOrigin("");
          onGender(value);
        }}
      />
      <View className="flex-row flex-wrap gap-2">
        <SmallButton
          icon="Globe"
          label={origin || "Filter by origin"}
          accessibilityLabel={origin ? "Change origin filter, " + origin : "Filter by origin"}
          onPress={() => setOriginOpen(true)}
        />
        <SmallButton icon="Plus" label="Add a name" onPress={() => onAdd()} />
      </View>
      <Text className="text-caption text-muted-foreground">
        10,000 names ranked by U.S. birth records, 1976–2025
      </Text>
      {!search && !origin ? (
        <View className="flex-row flex-wrap items-center gap-x-1.5">
          <Text className="text-caption text-muted-foreground">Try</Text>
          {CLASSIC_NAMES[gender].map((name) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={"Find " + name}
              onPress={() => setSearch(name)}
              className="min-h-10 justify-center rounded-full px-2 active:bg-muted web:hover:bg-muted web:focus-visible:ring-2 web:focus-visible:ring-ring"
            >
              <Text className="text-h6 text-primary">{name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {page.length ? (
        <>
          <Deck
            deck={page.filter((name) => name.mine === null && (name.id || !skipped.has(babyNameKey(name))))}
            hasNames
            partner={partner}
            canUndo={canUndo}
            onVote={onVote}
            onUndo={onUndo}
            onOpen={onOpen}
            onAddUnlisted={onAdd}
            onSkip={(name) => setSkipped((previous) => new Set([...previous, babyNameKey(name)]))}
            emptyTitle="You’ve seen this page"
            emptyMessage={
              hasMore
                ? "Your choices are private. Move on for another page, or undo your last vote."
                : "Your choices are private. Try another filter, or undo your last vote."
            }
          />
          {seenExact.length ? (
            <MenuGroup>
              {seenExact.map((name) => (
                <NameRow
                  key={name.id}
                  n={name}
                  onOpen={() => onOpen(name.id)}
                  trailing={
                    <Pill
                      gender={name.gender}
                      label={name.match ? "Match" : name.mine === "heart" ? "Hearted" : "Passed"}
                    />
                  }
                />
              ))}
            </MenuGroup>
          ) : null}
        </>
      ) : (
        <View className="gap-2 rounded-2xl border border-border bg-card p-5">
          <Text className="text-h5">No names found</Text>
          <Hint>Try another spelling or filter. You can also add a name of your own.</Hint>
        </View>
      )}
      {offset > 0 || hasMore ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <SmallButton
            icon="ChevronLeft"
            label="Previous"
            disabled={offset === 0}
            onPress={() => setOffset(Math.max(0, offset - pageSize))}
          />
          <Text className="text-caption text-muted-foreground">Page {offset / pageSize + 1}</Text>
          <SmallButton
            icon="ChevronRight"
            label="Next"
            disabled={!hasMore}
            onPress={() => setOffset(offset + pageSize)}
          />
        </View>
      ) : null}
      <Text className="text-caption text-muted-foreground">
        Rankings use U.S. Social Security baby name records. Origins and histories draw on
        Onomaverse Names Datasets (CC BY 4.0) and Nordic Names.
      </Text>
      <Sheet
        open={originOpen}
        onClose={() => setOriginOpen(false)}
        eyebrow="Name roots"
        title="Choose an origin"
      >
        <Input
          value={originSearch}
          onChangeText={setOriginSearch}
          placeholder="Search origins"
          accessibilityLabel="Search name origins"
          className="h-11 rounded-xl border-border bg-background"
        />
        {origin ? (
          <SmallButton
            icon="X"
            label="Clear origin filter"
            onPress={() => selectOrigin("")}
          />
        ) : null}
        {options.length ? (
          <MenuGroup>
            {options.map(([label, count]) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label + ", " + plural(count, "name")}
                onPress={() => selectOrigin(label)}
                className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
              >
                <Text className="flex-1 text-h6">{label}</Text>
                <Text className="text-caption text-muted-foreground">{count}</Text>
              </Pressable>
            ))}
          </MenuGroup>
        ) : (
          <Hint>No matching origins. Try a shorter search.</Hint>
        )}
      </Sheet>
    </View>
  );
}

function Deck({
  deck,
  hasNames,
  partner,
  canUndo,
  onVote,
  onUndo,
  onOpen,
  onAddUnlisted,
  onSkip,
  emptyTitle,
  emptyMessage,
}: {
  deck: DeckName[];
  hasNames: boolean;
  partner: string;
  canUndo: boolean;
  onVote: (n: BabyName, v: Vote) => void;
  onUndo: () => void;
  onOpen: (id: string) => void;
  onAddUnlisted?: (name: NameChoice) => void;
  onSkip?: (name: NameChoice) => void;
  emptyTitle?: string;
  emptyMessage?: string;
}) {
  const top = deck[0];
  const next = deck[1];
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width < 380 || height < 740;
  const cardHeight = (compact ? 248 : 272) + Math.max(0, fontScale - 1) * 100;
  const reduce = useReducedMotion();
  const pan = useRef(new Animated.Value(0)).current;
  const flying = useRef(false);
  const fly = useRef<(dir: 1 | -1) => void>(() => undefined);
  fly.current = (dir) => {
    if (!top?.id || flying.current) return;
    flying.current = true;
    const n = top;
    const vote = dir === 1 ? "heart" : "pass";
    if (reduce) {
      onVote(n, vote);
      return;
    }
    Animated.timing(pan, {
      toValue: dir * (width + 160),
      duration: 240,
      easing: Easing.in(Easing.quad),
      useNativeDriver: NATIVE,
    }).start(({ finished }) => {
      if (finished) onVote(n, vote);
    });
  };
  // A new card on top starts in the middle.
  useLayoutEffect(() => {
    pan.setValue(0);
    flying.current = false;
  }, [top?.id, pan]);
  const responder = useMemo(() => {
    const snapBack = () => {
      if (reduce) pan.setValue(0);
      else Animated.spring(pan, { toValue: 0, friction: 6, useNativeDriver: NATIVE }).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        !flying.current && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        !flying.current && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
      // Keep the card even if the page wants to scroll.
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => pan.setValue(g.dx),
      onPanResponderRelease: (_e, g) => {
        if (g.dx > SWIPE || g.vx > 0.75) fly.current(1);
        else if (g.dx < -SWIPE || g.vx < -0.75) fly.current(-1);
        else snapBack();
      },
      onPanResponderTerminate: snapBack,
    });
  }, [pan, reduce]);
  if (!top)
    return (
      <View className="gap-4">
        <View className="mt-8 items-center gap-3 rounded-[28px] border border-border bg-card px-6 pb-7 pt-10">
          <View className="absolute inset-x-0 -top-7 flex-row items-center justify-center gap-1">
            <Bow gender="girl" size={76} />
            <Bow gender="boy" size={76} />
          </View>
          <Text accessibilityRole="header" className="text-center text-h3">
            {emptyTitle ?? (hasNames ? "You’re all caught up" : "Start your list")}
          </Text>
          <Text className="text-center text-body leading-6 text-muted-foreground">
            {emptyMessage ?? (hasNames
              ? "New names from " +
                partner +
                " land here first. Add one you love, or mix in some ideas below."
              : "Add a name you love — it’s hearted for you. " +
                partner +
                " hearts or passes in secret, and if you both heart it, it’s a match.")}
          </Text>
        </View>
        {canUndo && (
          <View className="items-center">
            <SmallButton icon="Undo2" label="Undo my last vote" onPress={onUndo} />
          </View>
        )}
      </View>
    );
  if (!top.id) {
    return (
      <View className="gap-3">
        <View className="mt-4" style={{ height: cardHeight }}>
          <Face n={top} partner={partner} compact={compact} />
        </View>
        <Hint>Add this name to heart it and share it with {partner}.</Hint>
        <View className="flex-row flex-wrap gap-2">
          <SmallButton icon="ChevronRight" label="Skip" onPress={() => onSkip?.(top)} />
          <SmallButton icon="Plus" label={"Add " + top.name} onPress={() => onAddUnlisted?.(top)} />
        </View>
      </View>
    );
  }
  const id = top.id;
  const rotate = pan.interpolate({
    inputRange: [-320, 0, 320],
    outputRange: ["-12deg", "0deg", "12deg"],
  });
  const heartIn = pan.interpolate({
    inputRange: [20, SWIPE],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const passIn = pan.interpolate({
    inputRange: [-SWIPE, -20],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const behind = pan.interpolate({
    inputRange: [-220, 0, 220],
    outputRange: [1, 0.94, 1],
    extrapolate: "clamp",
  });
  return (
    <View className="gap-4">
      <View className="mt-4" style={{ height: cardHeight }}>
        {!!next && (
          <Animated.View
            aria-hidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.card,
              styles.behind,
              { transform: [{ translateY: 16 }, { scale: behind }] },
            ]}
          >
            <Face n={next} partner={partner} compact={compact} />
          </Animated.View>
        )}
        <Animated.View
          {...responder.panHandlers}
          accessibilityHint="Swipe right to heart it, left to pass"
          style={[styles.card, { transform: [{ translateX: pan }, { rotate }] }]}
        >
          <View className="flex-1 web:touch-pan-y web:cursor-grab web:select-none">
            <Face n={top} partner={partner} compact={compact} onOpen={() => onOpen(id)} />
          </View>
          <Animated.View aria-hidden style={[styles.stamp, styles.stampLeft, { opacity: heartIn }]}>
            <View className="-rotate-12 flex-row items-center gap-1.5 rounded-full border-2 border-primary bg-background/90 px-3 py-1.5">
              <LucideIcon name="Heart" className="h-4 w-4 text-primary" />
              <Text className="text-h5 text-primary">Heart</Text>
            </View>
          </Animated.View>
          <Animated.View aria-hidden style={[styles.stamp, styles.stampRight, { opacity: passIn }]}>
            <View className="rotate-12 flex-row items-center gap-1.5 rounded-full border-2 border-muted-foreground bg-background/90 px-3 py-1.5">
              <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
              <Text className="text-h5 text-muted-foreground">Pass</Text>
            </View>
          </Animated.View>
        </Animated.View>
      </View>
      <View className="flex-row items-end justify-center gap-5 pt-1">
        <RoundButton
          icon="X"
          label={"Pass on " + top.name}
          caption="Pass"
          size={50}
          onPress={() => fly.current(-1)}
        />
        <RoundButton
          icon="Undo2"
          label="Undo my last vote"
          caption="Undo"
          size={44}
          tone="quiet"
          disabled={!canUndo}
          onPress={onUndo}
        />
        <RoundButton
          icon="Heart"
          label={"Heart " + top.name}
          caption="Heart"
          size={56}
          tone="primary"
          onPress={() => fly.current(1)}
        />
      </View>
      <Text className="text-center text-caption leading-5 text-muted-foreground">
        {plural(deck.length, "name") + " to go. Your hearts and passes stay private."}
      </Text>
    </View>
  );
}

/** One name card: the bow tied on top, the name set big, where it came from underneath. */
function Face({
  n,
  partner,
  compact,
  onOpen,
}: {
  n: DeckName;
  partner: string;
  compact: boolean;
  onOpen?: () => void;
}) {
  const r = RIBBON[n.gender];
  const source =
    n.rank
      ? "U.S. rank #" + n.rank.toLocaleString("en-US")
      : n.added_by === "partner"
      ? partner + " added this"
      : n.added_by === "me"
        ? "You added this"
        : "One of our ideas, just for you";
  return (
    <View className="flex-1">
      <View className={"flex-1 overflow-hidden rounded-[28px] border-2 bg-card " + r.edge}>
        {/* The ribbon tied around the top, under the bow. */}
        <View className={"absolute inset-x-0 top-0 h-2.5 " + r.fill} />
        <View className="flex-1 items-center justify-center gap-1.5 px-4 pt-8">
          <RibbonTag gender={n.gender} label={n.gender === "girl" ? "Girl’s name" : "Boy’s name"} />
          <NameWord
            name={n.name}
            gender={n.gender}
            size={nameSize(n.name, compact ? 44 : 52)}
            lines={2}
          />
          {!!n.origin && (
            <Text numberOfLines={1} className="text-center text-caption text-tertiary">
              {n.origin}
            </Text>
          )}
          {!!n.meaning && (
            <Text
              numberOfLines={2}
              className="text-center text-body leading-6 text-muted-foreground"
            >
              {n.meaning}
            </Text>
          )}
        </View>
        <View className="min-h-12 flex-row items-center justify-between gap-2 border-t border-border px-3">
          <Text numberOfLines={1} className="flex-1 text-caption text-muted-foreground">
            {source}
          </Text>
          {onOpen ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Details for " + n.name}
              onPress={onOpen}
              className="min-h-11 flex-row items-center gap-1 rounded-xl px-2 active:bg-muted web:hover:bg-muted web:focus-visible:ring-2 web:focus-visible:ring-ring"
            >
              <Text className="text-h6 text-foreground">Details</Text>
              <LucideIcon name="ChevronRight" className="h-4 w-4 text-tertiary" />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View className="pointer-events-none absolute inset-x-0 -top-6 items-center">
        <Bow gender={n.gender} size={compact ? 72 : 84} />
      </View>
    </View>
  );
}

/** Built-in starter names: off until you ask, separately for girls and boys. */
function IdeasCard({
  suggestions,
  busy,
  error,
  onToggle,
}: {
  suggestions: Board["suggestions"];
  busy: boolean;
  error: string;
  onToggle: (g: Gender) => void;
}) {
  return (
    <View className="gap-3 rounded-2xl border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name="Lightbulb" className="h-4 w-4 text-tertiary" />
        <Text className="flex-1 text-h5">Need a little inspiration?</Text>
      </View>
      <Text className="text-body leading-6 text-muted-foreground">
        Mix our handpicked English-language ideas into your deck. They’re just for you.
        Share the ones you heart.
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {(["girl", "boy"] as const).map((g) => {
          const on = g === "girl" ? suggestions.girls : suggestions.boys;
          const r = RIBBON[g];
          const label = g === "girl" ? "Girl ideas" : "Boy ideas";
          return (
            <Pressable
              key={g}
              accessibilityRole="switch"
              accessibilityLabel={label}
              accessibilityState={{ checked: on, disabled: busy }}
              disabled={busy}
              onPress={() => onToggle(g)}
              className={
                "h-10 flex-row items-center gap-1.5 rounded-full border-2 px-4 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                (on ? r.fill + " " + r.border : "bg-background/40 " + r.edge) +
                (busy ? " opacity-60" : "")
              }
            >
              <LucideIcon
                name={on ? "Check" : "Plus"}
                className={"h-4 w-4 " + (on ? r.fg : r.text)}
              />
              <Text className={"text-h6 " + (on ? r.fg : "text-foreground")}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorBox message={error} />
    </View>
  );
}

/* ───────────────────────────── Our catalog ───────────────────────────── */

function Catalog({
  names,
  decided,
  hasMatches,
  partner,
  onOpen,
  onHeartNames,
}: {
  names: BabyName[];
  decided: Board["decided"];
  hasMatches: boolean;
  partner: string;
  onOpen: (id: string) => void;
  onHeartNames: () => void;
}) {
  const [limit, setLimit] = useState(24);
  const matches = names
    .filter((n) => !!n.match)
    .sort((a, b) => (b.match!.first_matched_at > a.match!.first_matched_at ? 1 : -1));
  const crowned = (["girl", "boy"] as const)
    .map((g) => matches.find((n) => n.id === decided[g]?.id))
    .filter((n): n is BabyName => !!n);
  const shown = matches.filter((n) => !crowned.includes(n));
  if (!matches.length)
    return (
      <View className="gap-4 rounded-[28px] border border-dashed border-border px-6 py-8">
        <LucideIcon name="BookHeart" className="h-8 w-8 self-center text-tertiary" />
        <Text accessibilityRole="header" className="text-center text-h3">
          {hasMatches ? "No names match those filters" : "No matches yet"}
        </Text>
        <Text className="text-center text-body leading-6 text-muted-foreground">
          {hasMatches ? "Try another name or change the name type." : ("When you and " +
            partner +
            " both heart a name, it lands here with its details.")}
        </Text>
        {hasMatches ? null : <Action icon="Heart" label="Find names to heart" onPress={onHeartNames} />}
      </View>
    );
  return (
    <View className="gap-4">
      {crowned.map((n) => (
        <Pressable
          key={n.id}
          accessibilityRole="button"
          accessibilityLabel={"Decided: " + n.name + ". Open the name page"}
          onPress={() => onOpen(n.id)}
          className="items-center gap-2 rounded-[28px] border-2 border-tertiary/60 bg-card px-6 py-6 active:opacity-80 web:hover:opacity-90 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Crown" className="h-5 w-5 text-tertiary" />
            <Text className="text-h6 text-tertiary">
              {n.gender === "girl" ? "Our girl’s name is decided" : "Our boy’s name is decided"}
            </Text>
          </View>
          <NameWord name={n.name} gender={n.gender} size={nameSize(n.name, 46)} />
          {!!n.meaning && (
            <Text className="text-center text-body text-muted-foreground">
              {"“" + n.meaning + "”"}
            </Text>
          )}
        </Pressable>
      ))}
      {shown.length ? (
        <View className="flex-row flex-wrap gap-3">
          {shown.slice(0, limit).map((n) => (
            <MatchTile key={n.id} n={n} onPress={() => onOpen(n.id)} />
          ))}
          {Math.min(shown.length, limit) % 2 === 1 && <View className="w-[46%] grow" />}
        </View>
      ) : null}
      {shown.length > limit ? (
        <SmallButton icon="ChevronDown" label="Show more matches" onPress={() => setLimit(limit + 24)} />
      ) : null}
      <Hint>Tap a name for its page. Crown your favourite girl’s and boy’s name in secret.</Hint>
    </View>
  );
}

function MatchTile({ n, onPress }: { n: BabyName; onPress: () => void }) {
  const r = RIBBON[n.gender];
  const fresh = isNewMatch(n);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        n.name +
        (n.gender === "girl" ? ", girl’s name" : ", boy’s name") +
        (fresh ? ", new match" : "") +
        (n.my_crown ? ", your crown" : "") +
        (n.notes ? ", " + plural(n.notes, "note") : "")
      }
      onPress={onPress}
      className={
        "w-[46%] grow gap-1.5 rounded-2xl border-2 bg-card p-4 active:opacity-80 web:hover:opacity-90 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        r.edge
      }
    >
      <View className="flex-row items-center justify-between">
        <Bow gender={n.gender} size={34} />
        <View className="flex-row items-center gap-1.5">
          {fresh && (
            <View className={"rounded-full px-2 py-0.5 " + r.fill}>
              <Text className={"text-[11px] " + r.fg}>New</Text>
            </View>
          )}
          {n.my_crown && <LucideIcon name="Crown" className="h-4 w-4 text-tertiary" />}
        </View>
      </View>
      <NameWord name={n.name} gender={n.gender} size={nameSize(n.name, 30)} center={false} />
      {!!n.meaning && (
        <Text numberOfLines={1} className="text-caption text-muted-foreground">
          {"“" + n.meaning + "”"}
        </Text>
      )}
      {n.notes > 0 && (
        <View className="flex-row items-center gap-1">
          <LucideIcon name="StickyNote" className="h-3.5 w-3.5 text-tertiary" />
          <Text className="text-caption text-muted-foreground">{plural(n.notes, "note")}</Text>
        </View>
      )}
    </Pressable>
  );
}

/* ───────────────────────────── Added by me ───────────────────────────── */

const PAGE_SIZE = 25;

function MyNames({
  names,
  partner,
  busy,
  onOpen,
  onAdd,
  onHeart,
  onShare,
}: {
  names: BabyName[];
  partner: string;
  busy: boolean;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onHeart: (n: BabyName) => void;
  onShare: (n: BabyName) => void;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [showPassed, setShowPassed] = useState(false);
  const added = names
    .filter((n) => n.added_by === "me")
    .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
  const ideas = names.filter((n) => n.built_in && n.mine === "heart" && !n.match);
  const passed = names.filter((n) => n.mine === "pass");
  return (
    <View className="gap-6">
      <Section title="Added by me">
        {added.length ? (
          <>
            <MenuGroup>
              {added.slice(0, limit).map((n) => (
                <NameRow
                  key={n.id}
                  n={n}
                  onOpen={() => onOpen(n.id)}
                  trailing={
                    n.match ? (
                      <Pill gender={n.gender} label="Match 💞" strong />
                    ) : n.mine === "heart" ? (
                      <Pill gender={n.gender} label="Waiting" />
                    ) : null
                  }
                />
              ))}
            </MenuGroup>
            {added.length > limit && (
              <SmallButton
                icon="ChevronDown"
                label={"Show " + Math.min(PAGE_SIZE, added.length - limit) + " more"}
                onPress={() => setLimit(limit + PAGE_SIZE)}
              />
            )}
            <Hint>
              {"Waiting means " + partner + " hasn’t hearted it yet. A pass is never shown."}
            </Hint>
          </>
        ) : (
          <View className="gap-3">
            <Hint>Names you add show up here, so you can see which ones became a match.</Hint>
            <Action icon="Plus" label="Add a name" onPress={onAdd} />
          </View>
        )}
      </Section>
      {ideas.length > 0 && (
        <Section title="Ideas you hearted">
          <Hint>{partner + " only sees an idea once you share it."}</Hint>
          <MenuGroup>
            {ideas.map((n) => (
              <NameRow
                key={n.id}
                n={n}
                onOpen={() => onOpen(n.id)}
                trailing={
                  <SmallButton
                    icon="Send"
                    label="Share"
                    accessibilityLabel={"Share " + n.name + " with " + partner}
                    disabled={busy}
                    onPress={() => onShare(n)}
                  />
                }
              />
            ))}
          </MenuGroup>
        </Section>
      )}
      {passed.length > 0 && (
        <MenuGroup>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showPassed }}
            accessibilityLabel={"Passed, " + passed.length}
            onPress={() => setShowPassed(!showPassed)}
            className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
          >
            <LucideIcon name="X" className="h-5 w-5 text-muted-foreground" />
            <Text className="flex-1 text-h6">{"Passed · " + passed.length}</Text>
            <LucideIcon
              name={showPassed ? "ChevronUp" : "ChevronDown"}
              className="h-5 w-5 text-muted-foreground"
            />
          </Pressable>
          {showPassed &&
            passed
              .slice(0, 60)
              .map((n) => (
                <NameRow
                  key={n.id}
                  n={n}
                  onOpen={() => onOpen(n.id)}
                  trailing={
                    <SmallButton
                      icon="Heart"
                      label="Heart it"
                      accessibilityLabel={"Heart " + n.name + " after all"}
                      onPress={() => onHeart(n)}
                    />
                  }
                />
              ))}
        </MenuGroup>
      )}
    </View>
  );
}

function NameRow({
  n,
  onOpen,
  trailing,
}: {
  n: BabyName;
  onOpen: () => void;
  trailing?: React.ReactNode;
}) {
  return (
    <View className="min-h-16 flex-row items-center gap-3 px-4 py-2.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Open " + n.name}
        onPress={onOpen}
        className="flex-1 flex-row items-center gap-3 rounded-xl py-1 active:opacity-70 web:hover:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <View
          className={"h-10 w-10 items-center justify-center rounded-full " + RIBBON[n.gender].soft}
        >
          <Bow gender={n.gender} size={28} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-h5">{n.name}</Text>
          <Text numberOfLines={1} className="text-caption text-muted-foreground">
            {n.meaning
              ? "“" + n.meaning + "”"
              : n.origin || (n.gender === "girl" ? "Girl’s name" : "Boy’s name")}
          </Text>
        </View>
      </Pressable>
      {trailing}
    </View>
  );
}

function Pill({
  gender,
  label,
  strong = false,
}: {
  gender: Gender;
  label: string;
  strong?: boolean;
}) {
  const r = RIBBON[gender];
  return (
    <View className={"rounded-full px-2.5 py-1 " + (strong ? r.fill : "bg-muted")}>
      <Text className={"text-caption " + (strong ? r.fg : "text-muted-foreground")}>{label}</Text>
    </View>
  );
}

/* ───────────────────────────── Add it ───────────────────────────── */

function AddNameSheet({
  open,
  prefill,
  partner,
  onClose,
  onAdded,
}: {
  open: boolean;
  prefill: NameChoice | null;
  partner: string;
  onClose: () => void;
  onAdded: (r: { name: BabyName; just_matched: boolean }) => void;
}) {
  const a = useAction();
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [burst, setBurst] = useState(0);
  const [burstGender, setBurstGender] = useState<Gender>("girl");
  // A fresh field each time the sheet opens (the ribbon you picked last time stays).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setName(prefill?.name ?? "");
      if (prefill) setGender(prefill.gender);
      a.clear();
    }
    wasOpen.current = open;
  });
  const clean = name.trim().replace(/\s+/g, " ");
  // The server capitalises a name typed all in lower case (luna → Luna); show it that way.
  const shown =
    clean === clean.toLowerCase()
      ? clean.replace(
          /(^|[\s'’-])(\p{L})/gu,
          (_m, a: string, b: string) => a + b.toUpperCase(),
        )
      : clean;
  const ready = !!clean && !!gender && !a.busy;
  const add = () =>
    void a.run(async () => {
      if (!gender) throw new Error("Pick the pink or the blue ribbon first.");
      const r = await addName(clean, gender);
      buzz("success");
      setBurstGender(gender);
      setBurst((b) => b + 1);
      setName("");
      a.setMessage(
        r.just_matched
          ? r.name.name + " — " + partner + " already loves it too!"
          : r.created
            ? r.name.name + " is on your list, hearted. Now it’s " + partner + "’s turn."
            : r.name.name + " was already on your list — it’s hearted for you now.",
      );
      onAdded(r);
    });
  const r = gender ? RIBBON[gender] : null;
  const preview = gender ? lookupCuratedName(shown, gender) : null;
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Baby names" title="Add a name">
      <View className="gap-2">
        <Text className="text-h6">The name</Text>
        <Input
          accessibilityLabel="The name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={NAME_MAX}
          placeholder="Diane, Theo, Clementine…"
          returnKeyType="done"
          onSubmitEditing={() => {
            if (ready) add();
          }}
          className="h-12 rounded-2xl bg-card"
        />
      </View>
      <View className="gap-2">
        <Text className="text-h6">Tie a ribbon on it</Text>
        <View className="flex-row gap-3">
          {(["girl", "boy"] as const).map((g) => {
            const on = gender === g;
            const rg = RIBBON[g];
            return (
              <Pressable
                key={g}
                accessibilityRole="radio"
                accessibilityLabel={
                  g === "girl" ? "Pink ribbon: a girl’s name" : "Blue ribbon: a boy’s name"
                }
                accessibilityState={{ checked: on }}
                onPress={() => {
                  setGender(g);
                  buzz("tap");
                }}
                className={
                  "flex-1 items-center gap-2 rounded-3xl border-2 px-3 pb-4 pt-5 active:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                  (on ? rg.border + " " + rg.soft : "border-border bg-card")
                }
              >
                <Bow gender={g} size={on ? 84 : 72} />
                <Text className={"text-h5 " + (on ? rg.text : "text-foreground")}>
                  {g === "girl" ? "Girl" : "Boy"}
                </Text>
                {on && (
                  <View
                    className={
                      "absolute right-3 top-3 h-6 w-6 items-center justify-center rounded-full " +
                      rg.fill
                    }
                  >
                    <LucideIcon name="Check" className={"h-4 w-4 " + rg.fg} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
      <View className="min-h-20 items-center justify-center px-2">
        <RibbonBurst gender={burstGender} trigger={burst} reach={150} />
        {!!clean && !!gender ? (
          <View className="w-full items-center gap-1">
            <NameWord name={shown} gender={gender} size={nameSize(shown, 44)} lines={2} />
            {!!preview && (
              <Text className="text-center text-caption text-muted-foreground">{preview.origin}</Text>
            )}
          </View>
        ) : a.message ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-center text-h5 leading-6 text-foreground"
          >
            {a.message}
          </Text>
        ) : (
          <Text className="text-center text-body leading-6 text-muted-foreground">
            {clean
              ? "Now tie on its ribbon."
              : gender
                ? "Now type the name."
                : "Type a name and tie on its ribbon — pink for a girl, blue for a boy."}
          </Text>
        )}
      </View>
      <ErrorBox message={a.error} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gender ? "Add it as a " + gender + "’s name" : "Add it"}
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={add}
        className={
          "min-h-12 flex-row items-center justify-center gap-2 rounded-full px-5 py-3 active:opacity-85 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
          (r ? r.fill : "bg-primary") +
          (ready ? "" : " opacity-50")
        }
      >
        <LucideIcon name="Gift" className={"h-4 w-4 " + (r ? r.fg : "text-primary-foreground")} />
        <Text className={"text-button " + (r ? r.fg : "text-primary-foreground")}>
          {a.busy ? "Tying the ribbon…" : "Add it"}
        </Text>
      </Pressable>
      <Hint>{"Adding a name hearts it for you. " + partner + " hearts or passes in secret."}</Hint>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { ...StyleSheet.absoluteFill },
  behind: { opacity: 0.55, pointerEvents: "none" },
  stamp: { position: "absolute", top: 44 },
  stampLeft: { left: 18 },
  stampRight: { right: 18 },
});
