import {listBudget,usePerformanceMode} from "~/lib/bm/performance-mode";
import React, { useEffect, useMemo, useState } from "react";
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import {
  Action,
  BackBar,
  Choice,
  ErrorBox,
  Field,
  Glow,
  Heading,
  Hint,
  Loading,
  QuickTile,
  Sheet,
  Skeleton,
  SmallButton,
  Text,
  plural,
  useAction,
} from "./ui";
import {
  LibraryCard,
  LibrarySheet,
  type LibraryView,
  SearchBox,
  useDebounced,
  useWho,
} from "./library-parts";
import LucideIcon from "~/lib/icons/LucideIcon";
import { errorMessage } from "~/lib/bm/client";
import { R } from "~/lib/bm/routes";
import {
  FOR_WHOM,
  HEAT,
  NO_CUSTOM,
  type Entry,
  type Filters,
  type ForWhom,
  type Show,
  saveCustom,
  useBrowse,
  useLibraryLive,
  useRefreshLibrary,
  useSections,
  useToyBox,
} from "~/lib/bm/library";

const MidnightStudio = React.lazy(() => import("./midnight-studio").then(m=>({default:m.MidnightStudio})));

const SHOWS: Show[] = ["", "favourites", "partner_favourites", "toy_box", "custom"];

type Draft = {
  id: string;
  existing: boolean;
  section: string;
  category: string;
  name: string;
  description: string;
  intensity: number;
  forWhom: ForWhom;
  time: string;
  gear: string;
  steps: string;
  safety: string;
  softer: string;
  harder: string;
};
const blank = (section: string): Draft => ({
  id: randomUUID(),
  existing: false,
  section,
  category: "",
  name: "",
  description: "",
  intensity: 2,
  forWhom: "both",
  time: "",
  gear: "",
  steps: "",
  safety: "",
  softer: "",
  harder: "",
});
const fromEntry = (e: Entry): Draft => ({
  id: e.id,
  existing: true,
  section: e.section,
  category: e.category,
  name: e.name,
  description: e.description,
  intensity: e.intensity,
  forWhom: e.for_whom,
  time: e.time_needed,
  gear: e.gear.join(", "),
  steps: e.steps.join("\n"),
  safety: e.safety,
  softer: e.softer,
  harder: e.harder,
});

/**
 * The BDSM library (contract B8, every couple; Us → BDSM). Eleven sections to browse and search,
 * filters for heat and who it's for, favourites (theirs too), Our Toy Box, the dice, kink terms,
 * and their own ideas. `?entry=<id>` opens one idea (from the Inbox), `?section=` a section.
 */
export function LibraryScreen() {
  const budget=listBudget(usePerformanceMode());
  const [livePromptsOpen, setLivePromptsOpen] = useState(false);
  const params = useLocalSearchParams<{ entry?: string; section?: string }>();
  const who = useWho();
  useLibraryLive();
  const sections = useSections();
  const box = useToyBox();
  const refresh = useRefreshLibrary();
  const [section, setSection] = useState(params.section ?? "");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim());
  const [show, setShow] = useState<Show>("");
  const [forWhom, setForWhom] = useState<"" | "her" | "him">("");
  const [maxIntensity, setMaxIntensity] = useState(5);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<LibraryView | null>(
    params.entry ? { kind: "entry", id: params.entry } : null,
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Links into the open screen (another idea from the Inbox, a shelf from the Circle).
  useEffect(() => {
    if (params.entry) setView({ kind: "entry", id: params.entry });
  }, [params.entry]);
  useEffect(() => {
    if (params.section) setSection(params.section);
  }, [params.section]);

  const filters: Filters = useMemo(
    () => ({ section, search: query, maxIntensity, forWhom, show }),
    [section, query, maxIntensity, forWhom, show],
  );
  const list = useBrowse(filters);
  // Offset paging can repeat a row when the partner adds an idea meanwhile: keep the first.
  const cards = useMemo(() => {
    const seen = new Set<string>();
    return (list.data?.pages.flatMap((p) => p.entries) ?? []).filter(
      (c) => !seen.has(c.id) && !!seen.add(c.id),
    );
  }, [list.data]);
  const total = list.data?.pages[0]?.total ?? 0;
  const all = sections.data ?? [];
  const current = all.find((s) => s.key === section);
  const labelOf = (key: string) => all.find((s) => s.key === key)?.label ?? "";
  const everything = all.reduce((n, s) => n + s.count, 0);
  const filtered = (forWhom ? 1 : 0) + (maxIntensity < 5 ? 1 : 0);
  const showLabel = (v: string) =>
    v === "favourites"
      ? "My favourites"
      : v === "partner_favourites"
        ? who.partnerTitle + "’s favourites"
        : v === "toy_box"
          ? "In our toy box"
          : v === "custom"
            ? "Our own"
            : "All";

  const open = (id: string) => setView({ kind: "entry", id });
  const closeView = () => {
    setView(null);
    // Leave the Inbox link behind so a refresh doesn't open it again.
    if (params.entry) router.setParams({ entry: undefined });
  };
  const startCustom = (e?: Entry) => {
    const next = e ? fromEntry(e) : blank(section && !NO_CUSTOM.has(section) ? section : "acts");
    if (view) {
      setView(null);
      // iOS can't present a sheet while another is still sliding away.
      setTimeout(() => setDraft(next), Platform.OS === "ios" ? 450 : 0);
    } else setDraft(next);
  };
  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const empty = query
    ? "Nothing matches “" + query + "”. Try another word, or fewer filters."
    : show === "favourites"
      ? "No favourites yet. Tap the heart on anything that makes you blush."
      : show === "partner_favourites"
        ? who.partnerTitle + " hasn’t hearted anything yet. Send an idea to get things started."
        : show === "toy_box"
          ? "Nothing in your toy box yet. Mark what you own in Toys & Gear."
          : show === "custom"
            ? "Nothing of your own yet. Add an idea: only the two of you will ever see it."
            : section === "positions"
              ? "Spin the wheel in the Circle to win your first position."
              : "Nothing here at this heat. Loosen the filters a little.";

  const header = (
    <View className="gap-5 pb-2">
      <Heading
        eyebrow="Us · BDSM"
        title="The library"
        subtitle="Toys, scenes, rituals and hundreds of ideas, each with how to do it, how to keep it safe, and a softer or harder way to play."
      />
      <Hint>Build a Guided Play template or import prompts shared by either of you.</Hint>
      <Action label="Live Play Prompts" secondary onPress={() => setLivePromptsOpen(true)} />
      <View className="flex-row gap-1">
        <QuickTile
          icon="Package"
          label="Our toy box"
          badge={box.data?.length ? String(box.data.length) : undefined}
          onPress={() => setView({ kind: "toy-box" })}
        />
        <QuickTile icon="Dices" label="Roll the dice" onPress={() => setView({ kind: "dice" })} />
        <QuickTile icon="BookA" label="Kink terms" onPress={() => setView({ kind: "terms" })} />
        <QuickTile icon="PenLine" label="Add your own" onPress={() => startCustom()} />
      </View>
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search: blindfold, rope, aftercare…"
        label="Search the library"
      />
      <Choice
        row
        label="Section"
        choices={["", ...all.map((s) => s.key)]}
        value={section}
        onChange={setSection}
        display={(k) =>
          k
            ? labelOf(k) + " · " + (all.find((s) => s.key === k)?.count ?? 0)
            : "Every section" + (everything ? " · " + everything : "")
        }
      />
      <Choice
        row
        label="Show"
        choices={SHOWS}
        value={show}
        onChange={(v) => setShow(v as Show)}
        display={showLabel}
      />
      {!!current?.blurb && <Hint>{current.blurb}</Hint>}
      {section === "positions" && !!current?.locked && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            current.locked + " more positions to win in the Circle. Open the Circle"
          }
          onPress={() => router.push(R.positions)}
          className="flex-row items-center gap-3 rounded-2xl border border-primary/40 bg-secondary p-4 active:opacity-90 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <LucideIcon name="Lock" className="h-4 w-4 text-tertiary" />
          <View className="flex-1 gap-0.5">
            <Text className="text-h6">
              {plural(current.locked, "more", "more") + " to win in the Circle"}
            </Text>
            <Text className="text-caption text-muted-foreground">
              Spin the wheel: every position you draw lands here.
            </Text>
          </View>
          <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
        </Pressable>
      )}
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 text-caption text-muted-foreground">
          {list.data ? plural(total, "idea") : " "}
        </Text>
        <SmallButton
          icon="SlidersHorizontal"
          label={filtered ? "Filters · " + filtered : "Filters"}
          onPress={() => setFiltersOpen(true)}
        />
      </View>
    </View>
  );

  if (livePromptsOpen) return <SafeAreaView className="flex-1 bg-background"><ScrollView contentContainerClassName="px-4 pb-12"><React.Suspense fallback={<Hint>Opening Live Play Prompts…</Hint>}><MidnightStudio libraryOnly onClose={() => setLivePromptsOpen(false)} /></React.Suspense></ScrollView></SafeAreaView>;
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        {...budget}
        data={list.data ? cards : []}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <LibraryCard
            card={item}
            sectionLabel={section ? undefined : labelOf(item.section)}
            partnerTitle={who.partnerTitle}
            onPress={() => open(item.id)}
          />
        )}
        ItemSeparatorComponent={() => <View className="h-2.5" />}
        ListEmptyComponent={
          list.data ? (
            <Hint>{empty}</Hint>
          ) : (
            <Loading
              error={list.error ? errorMessage(list.error) : undefined}
              onRetry={() => void list.refetch()}
            />
          )
        }
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <View className="pt-3">
              <Skeleton rows={1} lines={1} />
            </View>
          ) : list.hasNextPage ? (
            <View className="items-center pt-4">
              <SmallButton
                icon="ChevronDown"
                label={"Show more (" + (total - cards.length) + ")"}
                onPress={() => void list.fetchNextPage()}
              />
            </View>
          ) : null
        }
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerClassName="pt-3 px-5 pb-12 w-full max-w-2xl self-center"
      />

      <LibrarySheet view={view} onClose={closeView} onEdit={startCustom} />
      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        eyebrow="Narrow it down"
        title="Filters"
      >
        <Choice
          label="Who it’s for"
          choices={["", "her", "him"]}
          value={forWhom}
          onChange={(v) => setForWhom(v as "" | "her" | "him")}
          display={(v) => (v ? FOR_WHOM[v] : "Anyone")}
        />
        <Hint>Ideas for both of you always stay in.</Hint>
        <Choice
          label="Heat, at most"
          choices={["1", "2", "3", "4", "5"]}
          value={String(maxIntensity)}
          onChange={(v) => setMaxIntensity(Number(v))}
          display={(v) => HEAT[Number(v)]}
        />
        <Action label="Show them" onPress={() => setFiltersOpen(false)} />
        {filtered > 0 && (
          <Action
            secondary
            label="Clear filters"
            onPress={() => {
              setForWhom("");
              setMaxIntensity(5);
            }}
          />
        )}
      </Sheet>
      <CustomSheet
        draft={draft}
        sections={all
          .filter((s) => !NO_CUSTOM.has(s.key))
          .map((s) => ({ key: s.key, label: s.label }))}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSaved={(id) => {
          setDraft(null);
          setTimeout(() => open(id), Platform.OS === "ios" ? 450 : 0);
        }}
      />
    </SafeAreaView>
  );
}

/** Their own idea: any section but positions (those are added in the Circle). */
function CustomSheet({
  draft,
  sections,
  onChange,
  onClose,
  onSaved,
}: {
  draft: Draft | null;
  sections: { key: string; label: string }[];
  onChange: (d: Draft) => void;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const a = useAction();
  const refresh = useRefreshLibrary();
  useEffect(() => a.clear(), [draft?.id]);
  const set = (patch: Partial<Draft>) => draft && onChange({ ...draft, ...patch });
  const save = () =>
    void a.run(async () => {
      if (!draft) return;
      const name = draft.name.trim();
      if (!name) throw new Error("Give it a name first. Something that makes you both smile.");
      const steps = draft.steps
        .split("\n")
        .map((s) => s.replace(/^\s*\d+[.)]\s*/, "").trim())
        .filter(Boolean);
      const gear = draft.gear
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      if (steps.length > 20) throw new Error("Keep it to 20 steps or fewer.");
      if (gear.length > 20) throw new Error("Keep it to 20 pieces of gear or fewer.");
      const card = await saveCustom({
        entry_id: draft.id,
        section: draft.section,
        category: draft.category.trim(),
        name,
        description: draft.description.trim(),
        intensity: draft.intensity,
        for_whom: draft.forWhom,
        time_needed: draft.time.trim(),
        gear,
        steps,
        safety: draft.safety.trim(),
        softer: draft.softer.trim(),
        harder: draft.harder.trim(),
      });
      await refresh();
      onSaved(card?.id ?? draft.id);
    });
  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      eyebrow={draft?.existing ? "Your own idea" : "Only for the two of you"}
      title={draft?.existing ? "Edit your idea" : "Add your own"}
      maxHeight={0.92}
    >
      {!!draft && (
        <>
          {sections.length ? (
            <Choice
              label="Section"
              choices={sections.map((s) => s.key)}
              value={draft.section}
              onChange={(section) => set({ section })}
              display={(k) => sections.find((s) => s.key === k)?.label ?? k}
            />
          ) : (
            <Skeleton rows={1} lines={1} />
          )}
          <Hint>Your own positions are added in the Circle.</Hint>
          <Field
            label="Name"
            value={draft.name}
            onChange={(name) => set({ name })}
            maxLength={120}
            placeholder="Silk scarf tie"
          />
          <Field
            label="Category · optional"
            value={draft.category}
            onChange={(category) => set({ category })}
            maxLength={60}
            placeholder="Restraints"
          />
          <Field
            label="What it is"
            value={draft.description}
            onChange={(description) => set({ description })}
            multiline
            maxLength={4000}
            placeholder="What happens, and why it’s hot."
          />
          <Choice
            label="Heat"
            choices={["1", "2", "3", "4", "5"]}
            value={String(draft.intensity)}
            onChange={(v) => set({ intensity: Number(v) })}
            display={(v) => HEAT[Number(v)]}
          />
          <Choice
            label="Who it’s for"
            choices={["both", "her", "him"]}
            value={draft.forWhom}
            onChange={(v) => set({ forWhom: v as ForWhom })}
            display={(v) => FOR_WHOM[v]}
          />
          <Field
            label="Time it takes · optional"
            value={draft.time}
            onChange={(time) => set({ time })}
            maxLength={60}
            placeholder="20–30 min"
          />
          <Field
            label="What you need · separate with commas"
            value={draft.gear}
            onChange={(gear) => set({ gear })}
            maxLength={1300}
            placeholder="silk scarf, pillow"
          />
          <Field
            label="How to · one step per line"
            value={draft.steps}
            onChange={(steps) => set({ steps })}
            multiline
            maxLength={10000}
            placeholder={
              "Agree on a word to stop.\nTie loosely, two fingers under.\nCheck hands every few minutes."
            }
          />
          <Field
            label="Keep it safe"
            value={draft.safety}
            onChange={(safety) => set({ safety })}
            multiline
            maxLength={2000}
            placeholder="What to watch for, and when to stop."
          />
          <Field
            label="A softer way · optional"
            value={draft.softer}
            onChange={(softer) => set({ softer })}
            maxLength={1000}
          />
          <Field
            label="A harder way · optional"
            value={draft.harder}
            onChange={(harder) => set({ harder })}
            maxLength={1000}
          />
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : draft.existing ? "Save changes" : "Add to our library"}
            disabled={a.busy}
            onPress={save}
          />
        </>
      )}
    </Sheet>
  );
}
