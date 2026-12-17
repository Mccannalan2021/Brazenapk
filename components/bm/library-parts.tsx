import React, { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { router, usePathname, type Href } from "expo-router";
import { Input } from "~/components/ui/input";
import {
  Action,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Hint,
  Loading,
  Meta,
  Sheet,
  SmallButton,
  Text,
  Toggle,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { errorMessage } from "~/lib/bm/client";
import { isGuidedCard } from "~/lib/bm/guided-library";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { R, to } from "~/lib/bm/routes";
import { useTheme } from "~/theming/ThemeProvider";
import {
  DEFAULT_DICE,
  DICE,
  FOR_WHOM,
  HEAT,
  type Card,
  type Entry,
  type PrefillTarget,
  type Roll,
  deleteCustom,
  favourite,
  prefill,
  roll,
  send,
  toyBoxSet,
  useLibraryAuthors,
  useBrowse,
  useEntry,
  useGlossary,
  useRefreshLibrary,
  useSections,
  useToyBox,
  variantLabels,
} from "~/lib/bm/library";

export const SECTION_ICON: Record<string, IconName> = {
  toys_gear: "Package",
  positions: "Flame",
  dom_scenes: "Crown",
  sub_plays: "HandHeart",
  acts: "Sparkles",
  demand_ideas: "ListChecks",
  reward_ideas: "Gift",
  penance_ideas: "Gavel",
  rituals: "Bell",
  aftercare: "Bath",
  safety: "ShieldCheck",
};

/** The value once it has stopped changing for `ms` (search boxes). */
export function useDebounced<T>(value: T, ms = 350) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** Who's looking: role, titles, and whether the partner has joined. */
export function useWho() {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  return {
    husband,
    joined: !!bm.relationship?.partner_joined,
    partnerTitle: husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship),
  };
}

/** Small selectable pill (multi-select chips such as the dice). */
export function Chip({
  label,
  on,
  onPress,
  role = "radio",
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  role?: "radio" | "checkbox";
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { selected: on } : { checked: on }}
      onPress={onPress}
      className={
        "rounded-full border px-3 py-1.5 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (on ? "border-primary bg-primary" : "border-border bg-card")
      }
    >
      <Text className={"text-caption " + (on ? "text-primary-foreground" : "text-foreground")}>
        {label}
      </Text>
    </Pressable>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <View className="justify-center">
      <Input
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={80}
        className="h-12 rounded-2xl bg-card pl-11"
      />
      <View pointerEvents="none" className="absolute left-4">
        <LucideIcon name="Search" className="h-4 w-4 text-muted-foreground" />
      </View>
    </View>
  );
}

/** One idea in a list: name, a taste of the description, and what kind of thing it is. */
export function LibraryCard({
  card,
  sectionLabel,
  partnerTitle,
  onPress,
}: {
  card: Card;
  /** Shown when the list mixes sections. */
  sectionLabel?: string;
  partnerTitle: string;
  onPress: () => void;
}) {
  const authors = useLibraryAuthors();
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Open " + card.name + (card.favourite ? ", one of your favourites" : "")}
      onPress={onPress}
      className="gap-2.5 rounded-2xl border border-border bg-card p-4 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <View className="flex-row items-start gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-xl bg-secondary">
          <LucideIcon
            name={SECTION_ICON[card.section] ?? "BookOpen"}
            className="h-4 w-4 text-secondary-foreground"
          />
        </View>
        <View className="flex-1 gap-1">
          <Text className="text-h5" numberOfLines={2}>
            {card.name}
          </Text>
          {!!card.description && (
            <Text className="text-caption leading-5 text-muted-foreground" numberOfLines={2}>
              {card.description}
            </Text>
          )}
        </View>
        {card.favourite && (
          <LucideIcon name="Heart" className="h-4 w-4 text-primary" fill={theme.colors.primary} />
        )}
      </View>
      <View className="flex-row flex-wrap gap-1.5">
        {!!sectionLabel && <Meta icon="BookOpen" text={sectionLabel} />}
        {!!card.category && <Meta icon="Tag" text={card.category} />}
        {!!HEAT[card.intensity] && <Meta icon="Flame" text={HEAT[card.intensity]} />}
        {card.for_whom !== "both" && <Meta icon="User" text={FOR_WHOM[card.for_whom]} />}
        {card.in_toy_box && <Meta icon="Package" text="In our toy box" tone="gold" />}
        {card.custom && <Meta icon="PenLine" text={"By " + (card.mine ? authors.mine : authors.partner)} tone="gold" />}
        {card.partner_favourite && (
          <Meta icon="Heart" text={partnerTitle + "’s favourite"} tone="gold" />
        )}
      </View>
    </Pressable>
  );
}

/** "Make it happen" buttons by role (contract B8): his editors, hers, and the shared journal. */
function targetsFor(husband: boolean): { target: PrefillTarget; label: string; icon: IconName }[] {
  return husband
    ? [
        { target: "demand", label: "Add as Demand", icon: "ListChecks" },
        { target: "reward", label: "Add as Reward", icon: "Gift" },
        { target: "penance", label: "Add as Penance", icon: "Gavel" },
        { target: "fantasy", label: "Save to Fantasy", icon: "Feather" },
      ]
    : [
        { target: "task", label: "Add as his task", icon: "ListChecks" },
        { target: "favour", label: "Add as his reward", icon: "Gift" },
        { target: "fantasy", label: "Save to Fantasy", icon: "Feather" },
      ];
}

/** Where a prefill opens: the matching editor, with nothing saved until it saves. */
function prefilledHref(target: PrefillTarget, x: Record<string, unknown>): Href {
  const json = (o: Record<string, unknown>) => JSON.stringify(o);
  switch (target) {
    case "demand":
      return to(R.editor, { kind: "habit", prefill: json(x) });
    case "reward":
      return to(R.editor, { kind: "reward", prefill: json(x) });
    case "penance":
      // Penance is attached to a demand (contract B3).
      return to(R.editor, {
        kind: "habit",
        prefill: json({
          penance_title: x.title,
          penance_instructions: x.instructions,
          tier: x.tier,
          source: x.source,
        }),
      });
    case "task":
      return to(R.favours, { make: "task", prefill: json(x) });
    case "favour":
      return to(R.favours, { make: "favour", prefill: json(x) });
    default:
      return to(R.history, { section: "fantasies", tab: "fantasies", prefill: json(x) });
  }
}

/** Leaves a sheet for another screen: close first so the sheet never lingers over it. */
function leave(close: () => void, href: Href) {
  close();
  setTimeout(() => router.push(href), Platform.OS === "ios" ? 450 : 60);
}

function Block({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-2 rounded-2xl border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name={icon} className="h-4 w-4 text-tertiary" />
        <Text className="text-h6">{title}</Text>
      </View>
      {children}
    </View>
  );
}

/**
 * Everything about one idea: how to do it, how to keep it safe, the softer and harder ways, and
 * what to do with it (favourite, toy box, editors, send to the partner, edit your own).
 */
export function EntryDetail({
  id,
  onClose,
  onEdit,
}: {
  id: string;
  /** Closes the sheet this sits in. */
  onClose: () => void;
  /** Edit one of your own entries (the library screen's form). */
  onEdit?: (e: Entry) => void;
}) {
  const authors = useLibraryAuthors();
  const q = useEntry(id);
  const pathname = usePathname();
  const who = useWho();
  const { theme } = useTheme();
  const refresh = useRefreshLibrary();
  const a = useAction();
  const go = useAction();
  const s = useAction();
  const [fav, setFav] = useState<boolean | null>(null);
  const [boxed, setBoxed] = useState<boolean | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!q.data)
    return (
      <Loading
        rows={2}
        error={q.error ? errorMessage(q.error) : undefined}
        onRetry={
          q.error && /gone|spin the wheel/i.test(q.error.message)
            ? undefined
            : () => void q.refetch()
        }
      />
    );
  const e = q.data;
  const v = variantLabels(e.section);
  const isFav = fav ?? e.favourite;
  const inBox = boxed ?? !!e.toy_box;
  const boxNotes = notes ?? e.toy_box?.notes ?? "";

  const toggleFav = () =>
    void a.run(async () => {
      const next = !isFav;
      setFav(next);
      try {
        await favourite(e.id, next);
      } catch (err) {
        setFav(!next);
        throw err;
      }
      void refresh(["browse", "entry"]);
    });
  const toggleBox = () =>
    void a.run(async () => {
      const next = !inBox;
      await toyBoxSet({ entry_id: e.id, owned: next, notes: next ? boxNotes : "" });
      setBoxed(next);
      if (!next) setNotes("");
      void refresh(["browse", "entry", "toy-box"]);
    });
  const saveNotes = () =>
    void a.run(async () => {
      await toyBoxSet({ entry_id: e.id, owned: true, notes: boxNotes.trim() });
      setNotes(boxNotes.trim());
      a.setMessage("Noted, for both of you.");
      void refresh(["toy-box", "entry"]);
    });

  return (
    <>
      <View className="flex-row flex-wrap gap-1.5">
        {!!e.category && <Meta icon="Tag" text={e.category} />}
        {!!HEAT[e.intensity] && (
          <Meta icon="Flame" text={HEAT[e.intensity] + " · " + e.intensity + "/5"} />
        )}
        <Meta icon="User" text={FOR_WHOM[e.for_whom] ?? "For both"} />
        {!!e.time_needed && <Meta icon="Clock" text={e.time_needed} />}
        {e.partner_favourite && (
          <Meta icon="Heart" text={who.partnerTitle + "’s favourite"} tone="gold" />
        )}
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Favourite"
        accessibilityState={{ checked: isFav }}
        disabled={a.busy}
        onPress={toggleFav}
        className="h-11 flex-row items-center justify-center gap-2 self-start rounded-full border border-border bg-background/40 px-4 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <LucideIcon
          name="Heart"
          className={"h-4 w-4 " + (isFav ? "text-primary" : "text-foreground")}
          fill={isFav ? theme.colors.primary : "transparent"}
        />
        <Text className="text-h6">{isFav ? "In your favourites" : "Add to favourites"}</Text>
      </Pressable>

      {!!e.description && (
        <Text quote={"Library › " + e.name} className="text-body leading-6">
          {e.description}
        </Text>
      )}
      {e.gear.length > 0 && (
        <View className="gap-2">
          <Eyebrow>What you need</Eyebrow>
          <View className="flex-row flex-wrap gap-1.5">
            {e.gear.map((g) => (
              <Meta key={g} icon="Package" text={g} />
            ))}
          </View>
        </View>
      )}
      {e.steps.length > 0 && (
        <Block icon="ListOrdered" title="How to">
          {e.steps.map((step, i) => (
            <View key={i} className="flex-row gap-3">
              <View className="h-6 w-6 items-center justify-center rounded-full bg-secondary">
                <Text className="text-caption text-secondary-foreground">{i + 1}</Text>
              </View>
              <Text className="flex-1 text-body leading-6">{step}</Text>
            </View>
          ))}
        </Block>
      )}
      {!!e.safety && (
        <Block icon="ShieldCheck" title="Keep it safe">
          <Text className="text-body leading-6 text-secondary-foreground">{e.safety}</Text>
        </Block>
      )}
      {(!!e.softer || !!e.harder) && (
        <View className="gap-2">
          {!!e.softer && (
            <Block icon="Feather" title={v.softer}>
              <Text className="text-body leading-6 text-secondary-foreground">{e.softer}</Text>
            </Block>
          )}
          {!!e.harder && (
            <Block icon="Flame" title={v.harder}>
              <Text className="text-body leading-6 text-secondary-foreground">{e.harder}</Text>
            </Block>
          )}
        </View>
      )}

      {e.section === "toys_gear" && (
        <View className="gap-3 rounded-2xl border border-border bg-card p-4">
          <View className="flex-row items-center gap-3">
            <LucideIcon name="Package" className="h-5 w-5 text-tertiary" />
            <View className="flex-1 gap-0.5">
              <Text className="text-h6">In our toy box</Text>
              <Text className="text-caption text-muted-foreground">
                {inBox
                  ? "You own this one. The dice roll from your box."
                  : "Switch it on once it’s yours."}
              </Text>
            </View>
            <Toggle value={inBox} onPress={toggleBox} label="In our toy box" disabled={a.busy} />
          </View>
          {inBox && (
            <>
              <Field
                label="A note for you both · optional"
                value={boxNotes}
                onChange={setNotes}
                maxLength={500}
                placeholder="The black one, top drawer"
              />
              {boxNotes.trim() !== (e.toy_box?.notes ?? "").trim() && (
                <SmallButton icon="Check" label="Save note" onPress={saveNotes} disabled={a.busy} />
              )}
            </>
          )}
        </View>
      )}
      <ErrorBox message={a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}

      <View className="gap-2">
        <Eyebrow>Make it happen</Eyebrow>
        <View className="flex-row flex-wrap gap-2">
          {targetsFor(who.husband).map((t) => (
            <SmallButton
              key={t.target}
              icon={t.icon}
              label={t.label}
              disabled={go.busy}
              onPress={() =>
                void go.run(async () => {
                  const x = await prefill(e.id, t.target);
                  leave(onClose, prefilledHref(t.target, x));
                })
              }
            />
          ))}
          {e.section === "positions" && pathname !== R.positions && (
            <SmallButton
              icon="CircleDot"
              label="Open the Circle"
              onPress={() => leave(onClose, R.positions)}
            />
          )}
        </View>
        <Hint>The editor opens filled in. Nothing is saved until you save it there.</Hint>
        <ErrorBox message={go.error} />
      </View>

      {who.joined &&
        (writing ? (
          <View className="gap-3">
            <Field
              label={"A note for " + who.partnerTitle + " · optional"}
              value={note}
              onChange={setNote}
              multiline
              maxLength={300}
              placeholder="Tonight? Bring the blindfold."
            />
            <Action
              icon="Send"
              label={s.busy ? "Sending…" : "Send to " + who.partnerTitle}
              disabled={s.busy}
              onPress={() =>
                void s.run(async () => {
                  await send(e.id, note);
                  setWriting(false);
                  setNote("");
                  setSent(true);
                })
              }
            />
            <ErrorBox message={s.error} />
          </View>
        ) : (
          <View className="gap-2">
            <Action
              secondary
              icon="Send"
              label={(sent ? "Send again to " : "Send to ") + who.partnerTitle}
              onPress={() => {
                s.clear();
                setWriting(true);
              }}
            />
            {sent && <Hint>{"Sent. It’s waiting in " + who.partnerTitle + "’s Inbox."}</Hint>}
          </View>
        ))}

      {e.custom && (
        <View className="gap-2 border-t border-border pt-4">
          <Hint>
            Added by {e.mine ? authors.mine : authors.partner}. Only the author can change it.
          </Hint>
          {isGuidedCard(e) && <Hint>Open Live Play Prompts in the BDSM Library to import or customize a copy.</Hint>}
          {e.mine &&
            (removing ? (
              <View className="gap-2">
                <Text className="text-h6">Remove it for both of you?</Text>
                <View className="flex-row flex-wrap gap-2">
                  <SmallButton
                    danger
                    icon="Trash2"
                    label={a.busy ? "Removing…" : "Yes, remove"}
                    disabled={a.busy}
                    onPress={() =>
                      void a.run(async () => {
                        await deleteCustom(e.id);
                        await refresh();
                        onClose();
                      })
                    }
                  />
                  <SmallButton icon="X" label="Keep it" onPress={() => setRemoving(false)} />
                </View>
              </View>
            ) : (
              <View className="flex-row flex-wrap gap-2">
                {!!onEdit && !isGuidedCard(e) && e.section !== "positions" && (
                  <SmallButton icon="Pencil" label="Edit" onPress={() => onEdit(e)} />
                )}
                {e.section !== "positions" && (
                  <SmallButton
                    danger
                    icon="Trash2"
                    label="Remove"
                    onPress={() => {
                      a.clear();
                      setRemoving(true);
                    }}
                  />
                )}
              </View>
            ))}
        </View>
      )}
    </>
  );
}

/** The dice: an act, a toy and a position by default (toys from Our Toy Box once it has some). */
export function DiceView({ onOpen }: { onOpen: (id: string) => void }) {
  const [dice, setDice] = useState<string[]>(DEFAULT_DICE);
  const [max, setMax] = useState(3);
  const [result, setResult] = useState<Roll[] | null>(null);
  const a = useAction();
  const toggle = (key: string) =>
    setDice((d) =>
      d.includes(key)
        ? d.length > 1
          ? d.filter((x) => x !== key)
          : d
        : d.length >= 5
          ? d
          : [...d, key],
    );
  const empty = (die: string) =>
    die === "positions"
      ? "Spin the wheel first"
      : die === "toys_gear"
        ? "No toy at this heat"
        : "Nothing at this heat yet";
  return (
    <>
      <Hint>
        Let chance decide tonight. Positions come from the ones you’ve won in the Circle; toys come
        from your toy box once it has some.
      </Hint>
      <View className="gap-2">
        <Text className="text-h6">The dice · up to five</Text>
        <View className="flex-row flex-wrap gap-2">
          {DICE.map((d) => (
            <Chip
              key={d.key}
              role="checkbox"
              label={d.label}
              on={dice.includes(d.key)}
              onPress={() => toggle(d.key)}
            />
          ))}
        </View>
      </View>
      <Choice
        label="Heat, at most"
        choices={["1", "2", "3", "4", "5"]}
        value={String(max)}
        onChange={(v) => setMax(Number(v))}
        display={(v) => HEAT[Number(v)]}
      />
      <Action
        icon="Dices"
        label={a.busy ? "Rolling…" : result ? "Roll again" : "Roll the dice"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            // Keep the dice in the server's order so results read act, toy, position.
            setResult(
              await roll(
                DICE.map((d) => d.key).filter((k) => dice.includes(k)),
                max,
              ),
            );
          })
        }
      />
      <ErrorBox message={a.error} />
      {!!result &&
        result.map((r, i) => {
          const label = DICE.find((d) => d.key === r.die)?.label ?? "Die";
          const body = (
            <>
              <View className="h-12 w-12 items-center justify-center rounded-2xl bg-secondary">
                <LucideIcon
                  name={SECTION_ICON[r.die] ?? "Dices"}
                  className="h-5 w-5 text-secondary-foreground"
                />
              </View>
              <View className="flex-1 gap-0.5">
                <Eyebrow>{label + (r.from_toy_box ? " · from our toy box" : "")}</Eyebrow>
                <Text className={"text-h5" + (r.entry ? "" : " text-muted-foreground")}>
                  {r.entry?.name ?? empty(r.die)}
                </Text>
                {!!r.entry?.description && (
                  <Text className="text-caption leading-5 text-muted-foreground" numberOfLines={2}>
                    {r.entry.description}
                  </Text>
                )}
              </View>
            </>
          );
          return r.entry ? (
            <Pressable
              key={i + r.die}
              accessibilityRole="button"
              accessibilityLabel={label + ": " + r.entry.name + ". Open"}
              onPress={() => onOpen(r.entry!.id)}
              className="flex-row items-center gap-3 rounded-2xl border border-primary/30 bg-card p-4 active:bg-muted web:hover:bg-muted"
            >
              {body}
              <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
            </Pressable>
          ) : (
            <View
              key={i + r.die}
              className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-4"
            >
              {body}
            </View>
          );
        })}
    </>
  );
}

/** Our Toy Box: library toys and their own named toys, each with a note, shared by both. */
export function ToyBoxView({ onOpen }: { onOpen: (id: string) => void }) {
  const bm = useBM();
  const who = useWho();
  const box = useToyBox();
  const refresh = useRefreshLibrary();
  const a = useAction();
  const add = useAction();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const me = bm.session?.user.id;
  const byLine = (uid: string | null) =>
    !uid ? "" : uid === me ? "Added by you" : "Added by " + who.partnerTitle;
  return (
    <>
      <Hint>
        What you own, in one place. Mark library toys from their page in Toys & Gear, or name your
        own here.
      </Hint>
      {!box.data ? (
        <Loading
          rows={2}
          error={box.error ? errorMessage(box.error) : undefined}
          onRetry={() => void box.refetch()}
        />
      ) : box.data.length ? (
        <View className="overflow-hidden rounded-2xl border border-border bg-card">
          {box.data.map((t, i) => (
            <View
              key={t.id}
              className={"flex-row items-center gap-2 pl-4" + (i ? " border-t border-border" : "")}
            >
              <View className="flex-1 gap-0.5 py-3">
                <Text className="text-h6">{t.name}</Text>
                {!!t.notes && (
                  <Text className="text-caption text-secondary-foreground">{t.notes}</Text>
                )}
                <Text className="text-caption text-muted-foreground">
                  {[byLine(t.added_by), t.entry_id ? "from the library" : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              {!!t.entry_id && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Open " + t.name}
                  hitSlop={6}
                  onPress={() => onOpen(t.entry_id!)}
                  className="h-11 w-11 items-center justify-center rounded-full active:bg-muted"
                >
                  <LucideIcon name="BookOpen" className="h-4 w-4 text-foreground" />
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Take " + t.name + " out of the toy box"}
                hitSlop={6}
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    await toyBoxSet(
                      t.entry_id
                        ? { entry_id: t.entry_id, owned: false }
                        : { name: t.name, owned: false },
                    );
                    await refresh(["browse", "entry", "toy-box"]);
                  })
                }
                className="mr-2 h-11 w-11 items-center justify-center rounded-full active:bg-muted"
              >
                <LucideIcon name="Trash2" className="h-4 w-4 text-muted-foreground" />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <Hint>Empty for now. Nothing to hide… yet.</Hint>
      )}
      <ErrorBox message={a.error} />
      <View className="gap-3 rounded-2xl border border-border bg-card p-4">
        <Text className="text-h6">Add one of your own</Text>
        <Field
          label="What is it?"
          value={name}
          onChange={setName}
          maxLength={80}
          placeholder="Silk scarf"
        />
        <Field
          label="A note · optional"
          value={notes}
          onChange={setNotes}
          maxLength={500}
          placeholder="Bedside drawer"
        />
        <ErrorBox message={add.error} />
        <Action
          icon="Plus"
          label={add.busy ? "Adding…" : "Add to our toy box"}
          disabled={add.busy || !name.trim()}
          onPress={() =>
            void add.run(async () => {
              await toyBoxSet({ name: name.trim(), owned: true, notes: notes.trim() });
              setName("");
              setNotes("");
              await refresh(["toy-box"]);
            })
          }
        />
      </View>
    </>
  );
}

const TERMS_PAGE = 60;

/** Kink terms in plain words. */
export function GlossaryView() {
  const g = useGlossary(true);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(TERMS_PAGE);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (g.data ?? []).filter(
      (t) => !q || t.term.toLowerCase().includes(q) || t.meaning.toLowerCase().includes(q),
    );
  }, [g.data, search]);
  return (
    <>
      <SearchBox
        value={search}
        onChange={(v) => {
          setSearch(v);
          setShown(TERMS_PAGE);
        }}
        placeholder="Search a term"
        label="Search kink terms"
      />
      {!g.data ? (
        <Loading
          rows={2}
          error={g.error ? errorMessage(g.error) : undefined}
          onRetry={() => void g.refetch()}
        />
      ) : (
        <>
          <Text className="text-caption text-muted-foreground">
            {plural(list.length, "term") + ", in plain words"}
          </Text>
          {list.slice(0, shown).map((t) => (
            <View key={t.term} className="gap-0.5 border-b border-border pb-2">
              <Text className="text-h6">{t.term}</Text>
              <Text className="text-caption leading-5 text-secondary-foreground">{t.meaning}</Text>
            </View>
          ))}
          {list.length > shown && (
            <SmallButton
              icon="ChevronDown"
              label={"Show more (" + (list.length - shown) + ")"}
              onPress={() => setShown((n) => n + TERMS_PAGE)}
            />
          )}
          {!list.length && <Hint>No term matches. Try another word.</Hint>}
        </>
      )}
    </>
  );
}

/** One section as a shelf (the Circle's Toys & Gear and Scene Ideas). */
export function ShelfView({
  section,
  onOpen,
  onClose,
}: {
  section: string;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const who = useWho();
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim());
  const list = useBrowse({ section, search: query, maxIntensity: 5, forWhom: "", show: "" });
  const cards = list.data?.pages.flatMap((p) => p.entries) ?? [];
  return (
    <>
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search this shelf"
        label="Search"
      />
      {!list.data ? (
        <Loading
          rows={2}
          error={list.error ? errorMessage(list.error) : undefined}
          onRetry={() => void list.refetch()}
        />
      ) : cards.length ? (
        cards.map((c) => (
          <LibraryCard
            key={c.id}
            card={c}
            partnerTitle={who.partnerTitle}
            onPress={() => onOpen(c.id)}
          />
        ))
      ) : (
        <Hint>{query ? "Nothing matches “" + query + "”." : "Nothing here yet."}</Hint>
      )}
      {list.hasNextPage && (
        <SmallButton
          icon="ChevronDown"
          label={list.isFetchingNextPage ? "Loading…" : "Show more"}
          disabled={list.isFetchingNextPage}
          onPress={() => void list.fetchNextPage()}
        />
      )}
      <SmallButton
        icon="BookOpen"
        label="Open the whole library"
        onPress={() => leave(onClose, to(R.library, { section }))}
      />
    </>
  );
}

export type LibraryView =
  | { kind: "entry"; id: string }
  | { kind: "shelf"; section: string; title: string }
  | { kind: "dice" }
  | { kind: "toy-box" }
  | { kind: "terms" };

/**
 * One sheet for the library's views, with its own back stack (sheets can't open over sheets on
 * iOS): a die or a toy opens its idea here, and Back returns to the roll or the box as it was.
 */
export function LibrarySheet({
  view,
  onClose,
  onEdit,
}: {
  view: LibraryView | null;
  onClose: () => void;
  onEdit?: (e: Entry) => void;
}) {
  const [stack, setStack] = useState<LibraryView[]>(view ? [view] : []);
  // A new view starts a new stack; closing keeps the last one so the sheet slides away intact.
  useEffect(() => {
    if (view) setStack([view]);
  }, [view]);
  // On the render that opens a new view the effect hasn't run yet: never show the old stack.
  const shown = !view || stack[0] === view ? stack : [view];
  const top = shown[shown.length - 1] ?? view;
  const entry = useEntry(top?.kind === "entry" ? top.id : null);
  const sections = useSections();
  const label = (key: string) => sections.data?.find((s) => s.key === key)?.label ?? "";
  const push = (id: string) => setStack((s) => [...s, { kind: "entry", id }]);
  const head = !top
    ? { eyebrow: "", title: "" }
    : top.kind === "entry"
      ? {
          eyebrow:
            [entry.data ? label(entry.data.section) : "", entry.data?.category ?? ""]
              .filter(Boolean)
              .join(" · ") || "The library",
          title: entry.data?.name ?? (entry.error ? "Not available" : "One moment…"),
        }
      : top.kind === "dice"
        ? { eyebrow: "The dice", title: "Roll for tonight" }
        : top.kind === "toy-box"
          ? { eyebrow: "Shared by you both", title: "Our toy box" }
          : top.kind === "terms"
            ? { eyebrow: "In plain words", title: "Kink terms" }
            : { eyebrow: "From the library", title: top.title };
  const render = (v: LibraryView) => {
    switch (v.kind) {
      case "entry":
        return <EntryDetail id={v.id} onClose={onClose} onEdit={onEdit} />;
      case "dice":
        return <DiceView onOpen={push} />;
      case "toy-box":
        return <ToyBoxView onOpen={push} />;
      case "terms":
        return <GlossaryView />;
      default:
        return <ShelfView section={v.section} onOpen={push} onClose={onClose} />;
    }
  };
  return (
    <Sheet
      open={!!view}
      onClose={onClose}
      eyebrow={head.eyebrow}
      title={head.title}
      maxHeight={0.9}
      scrollKey={shown.length + ":" + (top?.kind ?? "") + ":" + (top?.kind === "entry" ? top.id : "")}
    >
      {shown.length > 1 && (
        <SmallButton
          icon="ChevronLeft"
          label="Back"
          onPress={() => setStack((s) => s.slice(0, -1))}
        />
      )}
      {/* Lower views stay mounted (hidden) so Back finds the roll or the list as it was. */}
      {shown.map((v, i) => (
        <View
          key={i + ":" + v.kind + ":" + (v.kind === "entry" ? v.id : "")}
          className={i === shown.length - 1 ? "gap-4" : "hidden"}
        >
          {render(v)}
        </View>
      ))}
    </Sheet>
  );
}

/** Us → BDSM: the door to the library (every couple). */
export function BdsmCard() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open the BDSM library"
      onPress={() => router.push(R.library)}
      className="flex-row items-center gap-4 rounded-3xl border border-border bg-card p-5 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <View className="h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-secondary">
        <LucideIcon name="Library" className="h-6 w-6 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Eyebrow>BDSM</Eyebrow>
        <Text className="text-h4">The library</Text>
        <Text className="text-caption leading-5 text-muted-foreground">
          Toys, scenes, rituals and aftercare. How to do it, and how to keep it safe.
        </Text>
      </View>
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}
