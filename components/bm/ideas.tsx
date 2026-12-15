import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ErrorBox, Hint, Loading, Meta, Sheet, SmallButton, Text, plural, useAction } from "./ui";
import { Chip, GlossaryView, SearchBox } from "./library-parts";
import { errorMessage } from "~/lib/bm/client";
import { HEAT, type Card, type PrefillTarget, prefill, useIdeas } from "~/lib/bm/library";

export type IdeaKind = "habit" | "reward" | "punishment" | "his_task" | "his_reward";
/** What an editor fills in from a picked idea (the library's prefill, contract B8). */
export type Idea = {
  title: string;
  description: string;
  /** Points earned (tasks) or the cost (rewards). */
  points?: number;
  reward_currency?: "points" | "tokens";
  repeat?: string;
  tier?: string;
  library_entry_id?: string;
};

/** Each editor's shelf: section, who it's for, and the prefill target. */
const SOURCE: Record<IdeaKind, { section: string; forWhom: "her" | "him"; target: PrefillTarget }> =
  {
    habit: { section: "demand_ideas", forWhom: "her", target: "demand" },
    reward: { section: "reward_ideas", forWhom: "her", target: "reward" },
    punishment: { section: "penance_ideas", forWhom: "her", target: "penance" },
    his_task: { section: "demand_ideas", forWhom: "him", target: "task" },
    his_reward: { section: "reward_ideas", forWhom: "him", target: "favour" },
  };
const PAGE = 40;

function toIdea(x: Record<string, unknown>, card: Card): Idea {
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    title: str(x.title) ?? card.name,
    description: str(x.description) ?? str(x.instructions) ?? card.description,
    points: num(x.points) ?? num(x.cost),
    reward_currency: x.reward_currency === "tokens" ? "tokens" : "points",
    repeat: str(x.frequency),
    tier: str(x.tier),
    library_entry_id: str(x.library_entry_id),
  };
}

/**
 * "Need ideas?" — the library's ideas for Good Girl tasks, rewards, penance and his tasks and
 * favours (contract B8), plus the kink terms. Picking one fills the editor with its steps and
 * safety note; everything stays editable and nothing saves until the editor does.
 */
export function IdeaLibrary({
  kind,
  open,
  onClose,
  onPick,
}: {
  kind: IdeaKind;
  open: boolean;
  onClose: () => void;
  onPick: (idea: Idea) => void;
}) {
  const src = SOURCE[kind];
  const openRef = useRef(open);
  openRef.current = open;
  const ideas = useIdeas(src.section, src.forWhom, open);
  const a = useAction();
  const [tab, setTab] = useState<"ideas" | "terms">("ideas");
  const [cat, setCat] = useState("");
  const [heat, setHeat] = useState(0);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [picking, setPicking] = useState<string | null>(null);
  const all = useMemo(() => ideas.data ?? [], [ideas.data]);
  const cats = useMemo(
    () => [...new Set(all.map((c) => c.category).filter(Boolean))].sort(),
    [all],
  );
  const heats = useMemo(() => [...new Set(all.map((c) => c.intensity))].sort(), [all]);
  const list = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(
      (c) =>
        (!cat || c.category === cat) &&
        (!heat || c.intensity === heat) &&
        words.every((w) =>
          (c.name + " " + c.description + " " + c.category + " " + c.gear.join(" "))
            .toLowerCase()
            .includes(w),
        ),
    );
  }, [all, cat, heat, query]);
  const reset = () => setShown(PAGE);
  const pick = (card: Card) =>
    void a.run(async () => {
      setPicking(card.id);
      try {
        const x = await prefill(card.id, src.target);
        // Closed while it loaded: don't overwrite what they've typed since.
        if (openRef.current) onPick(toIdea(x, card));
      } finally {
        setPicking(null);
      }
    });
  const surprise = () => {
    const pool = list.length ? list : all;
    if (pool.length) pick(pool[Math.floor(Math.random() * pool.length)]);
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      eyebrow="From the library"
      title="Need a little inspiration?"
    >
      <View className="flex-row items-center gap-2">
        <Chip label="Ideas" on={tab === "ideas"} onPress={() => setTab("ideas")} />
        <Chip label="Kink terms" on={tab === "terms"} onPress={() => setTab("terms")} />
        <View className="flex-1" />
        {tab === "ideas" && all.length > 0 && (
          <SmallButton icon="Shuffle" label="Surprise me" disabled={a.busy} onPress={surprise} />
        )}
      </View>
      {tab === "terms" ? (
        <GlossaryView />
      ) : (
        <>
          <SearchBox
            value={query}
            onChange={(v) => {
              setQuery(v);
              reset();
            }}
            placeholder="Search: collar, rope, spanking…"
            label="Search ideas"
          />
          {!ideas.data ? (
            <Loading
              rows={2}
              error={ideas.error ? errorMessage(ideas.error) : undefined}
              onRetry={() => void ideas.refetch()}
            />
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row}>
                <View className="flex-row gap-2 pr-2">
                  <Chip
                    label="All"
                    on={!cat}
                    onPress={() => {
                      setCat("");
                      reset();
                    }}
                  />
                  {cats.map((c) => (
                    <Chip
                      key={c}
                      label={c}
                      on={cat === c}
                      onPress={() => {
                        setCat(c);
                        reset();
                      }}
                    />
                  ))}
                </View>
              </ScrollView>
              <View className="flex-row flex-wrap gap-2">
                {[0, ...heats].map((h) => (
                  <Chip
                    key={h}
                    label={h ? HEAT[h] : "Any heat"}
                    on={heat === h}
                    onPress={() => {
                      setHeat(h);
                      reset();
                    }}
                  />
                ))}
              </View>
              <Text className="text-caption text-muted-foreground">
                {plural(list.length, "idea") + " · tap one to use it"}
              </Text>
              <ErrorBox message={a.error} />
              {list.slice(0, shown).map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityLabel={"Use " + c.name}
                  disabled={a.busy}
                  onPress={() => pick(c)}
                  className={
                    "gap-1.5 rounded-2xl border border-border bg-card p-3 active:bg-muted web:hover:bg-muted" +
                    (a.busy && picking !== c.id ? " opacity-60" : "")
                  }
                >
                  <Text className="text-h6">{c.name}</Text>
                  {!!c.description && (
                    <Text className="text-caption leading-5 text-secondary-foreground">
                      {c.description}
                    </Text>
                  )}
                  <View className="flex-row flex-wrap gap-1.5">
                    {!!c.category && <Meta icon="Tag" text={c.category} />}
                    {!!HEAT[c.intensity] && <Meta icon="Flame" text={HEAT[c.intensity]} />}
                    {c.custom && <Meta icon="PenLine" text="Ours" tone="gold" />}
                    {picking === c.id && <Meta icon="Hourglass" text="Opening…" tone="gold" />}
                  </View>
                </Pressable>
              ))}
              {list.length > shown && (
                <SmallButton
                  icon="ChevronDown"
                  label={"Show more (" + (list.length - shown) + ")"}
                  onPress={() => setShown((n) => n + PAGE)}
                />
              )}
              {!list.length && <Hint>Nothing matches. Try another word or category.</Hint>}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({ row: { flexGrow: 0 } });
