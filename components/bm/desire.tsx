import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  MenuGroup,
  NavigationRow,
  Page,
  Sheet,
  SmallButton,
  Text,
  plural,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { memberName, useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { useIntimacy } from "~/lib/bm/intimacy";
import {
  ANSWER_MAX,
  type ArrangedSection,
  CRAVE_DESC_MAX,
  CRAVE_ICONS,
  CRAVE_TITLE_MAX,
  CRAVES_MAX,
  type Crave,
  type DesireMap,
  type Entry,
  FREQUENCIES,
  INTENSITIES,
  type ItemTags,
  RATINGS,
  type Rating,
  SECTION_BLURB_MAX,
  SECTION_TITLE_MAX,
  arrangedSections,
  compactDesire,
  countRated,
  entriesFor,
  itemTags,
  moveSection,
  parseCraves,
  blankDesire,
  desireChanges,
  isDesireAnswer,
  patchDesire,
  sectionConfig,
  sharedDesires,
  tagLabels,
  useDesire,
  withCrave,
  withItemTags,
  withSectionConfig,
  withoutCrave,
  withoutItem,
} from "~/lib/bm/desire";
import { R } from "~/lib/bm/routes";

function Legend() {
  return (
    <View
      accessibilityLabel={"Ratings: " + RATINGS.map((r) => r.long).join(", ")}
      className="flex-row flex-wrap items-center gap-x-3 gap-y-1"
    >
      {RATINGS.map((r) => (
        <View key={r.key} className="flex-row items-center gap-1">
          <View className={"h-2 w-2 rounded-full " + r.dot} />
          <Text className="text-caption text-muted-foreground">{r.label}</Text>
        </View>
      ))}
    </View>
  );
}

function AlmostReady() {
  return (
    <Card glow>
      <Eyebrow>Almost ready</Eyebrow>
      <Text className="text-h4">Saving is being switched on</Text>
      <Hint>
        You can look through everything now. Filling it in unlocks as soon as private storage for
        desire profiles is set up in your backend — so nothing you confess gets lost.
      </Hint>
    </Card>
  );
}

/** Labels the "beyond the bedroom" and "in the bedroom" groups. */
function GroupHeading({ beyond }: { beyond: boolean }) {
  return (
    <View className="mt-2 gap-0.5">
      <Eyebrow>{beyond ? "Beyond the bedroom" : "In the bedroom"}</Eyebrow>
      <Text className="text-caption leading-5 text-muted-foreground">
        {beyond
          ? "Closeness that has nothing to do with sex — and everything to do with feeling loved."
          : "Kinks, toys, positions and the lines you won’t cross."}
      </Text>
    </View>
  );
}

/** Sections split into their two groups, keeping this person's order. */
function grouped(list: ArrangedSection[]) {
  return [true, false]
    .map((beyond) => ({ beyond, sections: list.filter((s) => !!s.beyond === beyond) }))
    .filter((g) => g.sections.length > 0);
}

/** Compact tappable row for one section, with its progress. */
function SectionRow({
  section,
  caption,
  started,
  onPress,
}: {
  section: ArrangedSection;
  caption: string;
  started: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={section.title + ". " + caption}
      onPress={onPress}
      className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
    >
      <View
        className={
          started
            ? "h-9 w-9 items-center justify-center rounded-full border border-primary/60 bg-primary/20"
            : "h-9 w-9 items-center justify-center rounded-full border border-primary/30 bg-secondary"
        }
      >
        <LucideIcon name={section.icon} className="h-4 w-4 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h6">{section.title}</Text>
        <Text
          className={started ? "text-caption text-tertiary" : "text-caption text-muted-foreground"}
          numberOfLines={1}
        >
          {caption}
        </Text>
      </View>
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}

/** "4/12 rated · 1 answered" — or the blurb when nothing is filled in yet. */
function progress(section: ArrangedSection, map: DesireMap) {
  const entries = entriesFor(section, map);
  const rated = entries.filter((e) => map.ratings[e.key]).length;
  const prompts = section.prompts ?? [];
  const answered = prompts.filter((p) => map.answers[p.key]?.trim()).length;
  if (!rated && !answered) return section.blurb;
  return [
    entries.length ? rated + "/" + entries.length + " rated" : "",
    prompts.length ? answered + "/" + prompts.length + " answered" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function sectionCount(section: ArrangedSection, map: DesireMap) {
  const rated = entriesFor(section, map).filter((e) => map.ratings[e.key]).length;
  const answered = (section.prompts ?? []).filter((p) => map.answers[p.key]?.trim()).length;
  return rated + answered;
}

/** Small round icon button for row actions (never nested in another pressable). */
function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  active = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      className={
        "h-9 w-9 items-center justify-center rounded-full border active:opacity-70 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (active ? "border-tertiary bg-tertiary/15" : "border-border bg-card") +
        (disabled ? " opacity-40" : "")
      }
    >
      <LucideIcon
        name={icon}
        className={"h-4 w-4 " + (active ? "text-tertiary" : "text-muted-foreground")}
      />
    </Pressable>
  );
}

/** Intensity / frequency tags as tiny gold chips. */
function TagChips({ tags, where }: { tags: ItemTags; where?: string }) {
  const labels = tagLabels(tags);
  if (!labels.length) return null;
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {labels.map((t) => (
        <View key={t} className="rounded-full border border-tertiary/40 bg-tertiary/10 px-2 py-0.5">
          <Text quote={where} className="text-[11px] leading-4 text-tertiary">
            {t}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Two short chip rows: how intense, how often. Tap a chip again to clear it. */
function TagPicker({
  label,
  tags,
  locked,
  onChange,
}: {
  label: string;
  tags: ItemTags;
  locked: boolean;
  onChange: (t: ItemTags) => void;
}) {
  const row = <K extends "intensity" | "frequency">(
    title: string,
    field: K,
    options: { key: NonNullable<ItemTags[K]>; label: string }[],
  ) => (
    <View className="gap-1.5">
      <Text className="text-caption text-muted-foreground">{title}</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {options.map((o) => {
          const on = tags[field] === o.key;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="button"
              accessibilityLabel={label + ": " + o.label}
              accessibilityState={{ selected: on, disabled: locked }}
              disabled={locked}
              onPress={() => onChange({ ...tags, [field]: on ? undefined : o.key })}
              className={
                "min-h-8 justify-center rounded-full border px-3 py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                (on ? "border-tertiary bg-tertiary/20" : "border-border bg-card")
              }
            >
              <Text className={on ? "text-caption text-tertiary" : "text-caption text-foreground"}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
  return (
    <View className="gap-2 rounded-xl border border-dashed border-tertiary/40 p-2.5">
      {row("Intensity", "intensity", INTENSITIES)}
      {row("How often", "frequency", FREQUENCIES)}
    </View>
  );
}

function ItemRow({
  entry,
  value,
  tags,
  locked,
  onRate,
  onTags,
  onRemove,
  onEdit,
  note,
  onClearNote,
}: {
  entry: Entry;
  value?: Rating;
  tags: ItemTags;
  locked: boolean;
  onRate: (r: Rating | undefined) => void;
  onTags: (t: ItemTags) => void;
  onRemove: () => void;
  onEdit: () => void;
  note?: string;
  onClearNote: () => void;
}) {
  const [tagging, setTagging] = useState(false);
  const label = entry.label;
  const tone = RATINGS.find((r) => r.key === value)?.tone ?? "text-foreground";
  const removable = entry.kind !== "catalog";
  return (
    <View className="gap-1.5 rounded-2xl border border-border bg-muted px-3 py-2.5">
      <View className="flex-row items-center gap-2">
        {!!entry.crave && <LucideIcon name={entry.crave.icon} className="h-4 w-4 text-tertiary" />}
        <Text className={"text-h6 flex-1 " + tone}>{label}</Text>
        {!!value && (
          <IconButton
            icon="Tag"
            label={"Tags for " + label}
            active={tagging}
            disabled={locked}
            onPress={() => setTagging(!tagging)}
          />
        )}
        {entry.kind === "crave" && (
          <IconButton icon="Pencil" label={"Edit " + label} disabled={locked} onPress={onEdit} />
        )}
        {removable && (
          <IconButton icon="X" label={"Remove " + label} disabled={locked} onPress={onRemove} />
        )}
      </View>
      {!!entry.crave?.description && (
        <Text className="text-caption leading-5 text-muted-foreground">
          {entry.crave.description}
        </Text>
      )}
      <View accessibilityRole="radiogroup" aria-label={label} className="flex-row gap-1.5">
        {RATINGS.map((r) => {
          const on = value === r.key;
          return (
            <Pressable
              key={r.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: locked }}
              aria-checked={on}
              aria-disabled={locked}
              accessibilityLabel={label + ": " + r.long}
              disabled={locked}
              onPress={() => onRate(on ? undefined : r.key)}
              className={
                on
                  ? "flex-1 items-center rounded-full border border-primary bg-primary min-h-9 justify-center py-1.5 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
                  : "flex-1 items-center rounded-full border border-border bg-card min-h-9 justify-center py-1.5 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
              }
            >
              <Text
                className={
                  on ? "text-caption text-primary-foreground" : "text-caption text-foreground"
                }
              >
                {r.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!!value && tagging ? (
        <TagPicker label={label} tags={tags} locked={locked} onChange={onTags} />
      ) : (
        !!value && <TagChips tags={tags} />
      )}
      {!!note && (
        <View className="flex-row items-start gap-2">
          <Text className="text-body flex-1 italic leading-6 text-muted-foreground">“{note}”</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Remove note on " + label}
            hitSlop={10}
            disabled={locked}
            onPress={onClearNote}
          >
            <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
          </Pressable>
        </View>
      )}
    </View>
  );
}

function SectionEditor({
  section,
  map,
  locked,
  onChange,
  onAddCrave,
  onEditCrave,
}: {
  section: ArrangedSection;
  map: DesireMap;
  locked: boolean;
  onChange: (next: DesireMap) => void;
  onAddCrave: () => void;
  onEditCrave: (c: Crave) => void;
}) {
  const entries = entriesFor(section, map);
  function rate(entry: Entry, r: Rating | undefined) {
    if (r) return onChange({ ...map, ratings: { ...map.ratings, [entry.key]: r } });
    // Clearing a rating drops its tags too; a follow-up note stays until removed on its own.
    const ratings = { ...map.ratings };
    delete ratings[entry.key];
    onChange(withItemTags({ ...map, ratings }, entry.key, {}));
  }
  function clearNote(entry: Entry) {
    const notes = { ...map.notes };
    delete notes[entry.key];
    onChange({ ...map, notes });
  }
  function remove(entry: Entry) {
    if (entry.crave) return onChange(withoutCrave(map, entry.crave));
    const custom = map.custom[section.key] ?? [];
    onChange({
      ...withoutItem(map, entry.key),
      custom: { ...map.custom, [section.key]: custom.filter((x) => x !== entry.label) },
    });
  }
  return (
    <View className="gap-3">
      {(section.prompts ?? []).map((p) => (
        <Field
          key={p.key}
          label={p.label}
          value={map.answers[p.key] ?? ""}
          onChange={(v) => !locked && onChange({ ...map, answers: { ...map.answers, [p.key]: v } })}
          multiline
          maxLength={ANSWER_MAX}
          placeholder={p.placeholder}
        />
      ))}
      {entries.length > 0 && (
        <Hint>Tap a rating (again to clear). Use the tag to mark how intense and how often.</Hint>
      )}
      {entries.map((entry) => (
        <ItemRow
          key={entry.key}
          entry={entry}
          value={map.ratings[entry.key]}
          tags={itemTags(map, entry.key)}
          locked={locked}
          onRate={(r) => rate(entry, r)}
          onTags={(t) => onChange(withItemTags(map, entry.key, t))}
          onRemove={() => remove(entry)}
          onEdit={() => entry.crave && onEditCrave(entry.crave)}
          note={map.notes[entry.key]}
          onClearNote={() => clearNote(entry)}
        />
      ))}
      <View className="flex-row">
        <SmallButton icon="Plus" label="Add custom crave" disabled={locked} onPress={onAddCrave} />
      </View>
    </View>
  );
}

/** Rename, describe, hide and reorder categories. Changes save with the page's Save. */
function ArrangeEditor({
  map,
  locked,
  partnerTitle,
  onChange,
}: {
  map: DesireMap;
  locked: boolean;
  partnerTitle: string;
  onChange: (next: DesireMap) => void;
}) {
  const list = arrangedSections(map);
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [blurb, setBlurb] = useState("");
  function edit(s: ArrangedSection) {
    setEditing(editing === s.key ? null : s.key);
    setTitle(s.title);
    setBlurb(s.blurb);
  }
  return (
    <View className="gap-4">
      <Hint>
        {"Rename a category, rewrite its prompt, hide it from your " +
          partnerTitle +
          " or move it up and down. Hidden ones keep your answers."}
      </Hint>
      {grouped(list).map((g) => (
        <View key={String(g.beyond)} className="gap-2">
          <Eyebrow>{g.beyond ? "Beyond the bedroom" : "In the bedroom"}</Eyebrow>
          {g.sections.map((s, i) => {
            const cfg = sectionConfig(map, s.key);
            return (
              <View
                key={s.key}
                className={
                  "gap-2 rounded-2xl border px-3 py-2.5 " +
                  (s.hidden
                    ? "border-dashed border-border bg-transparent"
                    : "border-border bg-card")
                }
              >
                <View className="flex-row items-center gap-2">
                  <LucideIcon
                    name={s.icon}
                    className={
                      "h-4 w-4 " +
                      (s.hidden ? "text-muted-foreground" : "text-secondary-foreground")
                    }
                  />
                  <View className="flex-1 gap-0.5">
                    <Text
                      className={"text-h6 " + (s.hidden ? "text-muted-foreground" : "")}
                      numberOfLines={2}
                    >
                      {s.title}
                    </Text>
                    {(s.hidden || s.renamed) && (
                      <Text className="text-caption text-muted-foreground" numberOfLines={1}>
                        {[s.hidden ? "Hidden" : "", s.renamed ? "was “" + s.baseTitle + "”" : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    )}
                  </View>
                  <IconButton
                    icon="ChevronUp"
                    label={"Move " + s.title + " up"}
                    disabled={locked || i === 0}
                    onPress={() => onChange(moveSection(map, s.key, -1))}
                  />
                  <IconButton
                    icon="ChevronDown"
                    label={"Move " + s.title + " down"}
                    disabled={locked || i === g.sections.length - 1}
                    onPress={() => onChange(moveSection(map, s.key, 1))}
                  />
                  <IconButton
                    icon={s.hidden ? "EyeOff" : "Eye"}
                    label={(s.hidden ? "Show " : "Hide ") + s.title}
                    disabled={locked}
                    active={s.hidden}
                    onPress={() =>
                      onChange(withSectionConfig(map, s.key, { ...cfg, hidden: !s.hidden }))
                    }
                  />
                  <IconButton
                    icon="Pencil"
                    label={"Rename " + s.title}
                    disabled={locked}
                    active={editing === s.key}
                    onPress={() => edit(s)}
                  />
                </View>
                {editing === s.key && (
                  <View className="gap-3 pt-1">
                    <Field
                      label="Category name"
                      value={title}
                      onChange={setTitle}
                      maxLength={SECTION_TITLE_MAX}
                      placeholder={s.baseTitle}
                    />
                    <Field
                      label="Prompt / description"
                      value={blurb}
                      onChange={setBlurb}
                      multiline
                      maxLength={SECTION_BLURB_MAX}
                      placeholder={s.baseBlurb}
                    />
                    <View className="flex-row flex-wrap gap-2">
                      <SmallButton
                        icon="Check"
                        label="Use this"
                        onPress={() => {
                          const t = title.trim();
                          const b = blurb.trim();
                          onChange(
                            withSectionConfig(map, s.key, {
                              ...cfg,
                              title: t && t !== s.baseTitle ? t : undefined,
                              blurb: b && b !== s.baseBlurb ? b : undefined,
                            }),
                          );
                          setEditing(null);
                        }}
                      />
                      {s.renamed && (
                        <SmallButton
                          icon="RotateCcw"
                          label="Original name"
                          onPress={() => {
                            onChange(
                              withSectionConfig(map, s.key, {
                                ...cfg,
                                title: undefined,
                                blurb: undefined,
                              }),
                            );
                            setEditing(null);
                          }}
                        />
                      )}
                      <SmallButton icon="X" label="Cancel" onPress={() => setEditing(null)} />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Create or edit one custom crave: title, description, icon and category. */
function CraveForm({
  map,
  crave,
  section,
  locked,
  busy,
  onSave,
  onDelete,
  onCancel,
}: {
  map: DesireMap;
  crave: Crave | null;
  section: string;
  locked: boolean;
  busy: boolean;
  onSave: (c: Crave) => void;
  onDelete: (c: Crave) => void;
  onCancel: () => void;
}) {
  const sections = arrangedSections(map);
  const [title, setTitle] = useState(crave?.title ?? "");
  const [description, setDescription] = useState(crave?.description ?? "");
  const [icon, setIcon] = useState<IconName>(crave?.icon ?? "Sparkles");
  const [where, setWhere] = useState(crave?.section ?? section);
  const [error, setError] = useState("");
  function submit() {
    setError("");
    const t = title.replace(/\s+/g, " ").trim();
    if (!t) return setError("Give your crave a name.");
    if (t.length > CRAVE_TITLE_MAX)
      return setError("Keep the name under " + CRAVE_TITLE_MAX + " characters.");
    if (description.trim().length > CRAVE_DESC_MAX)
      return setError("Keep the description under " + CRAVE_DESC_MAX + " characters.");
    const target = sections.find((s) => s.key === where);
    if (!target) return setError("Pick a category.");
    const clash = entriesFor(target, map).some(
      (e) => e.label.toLowerCase() === t.toLowerCase() && e.crave?.id !== crave?.id,
    );
    if (clash) return setError("“" + t + "” is already in " + target.title + ".");
    if (!crave && parseCraves(map).length >= CRAVES_MAX)
      return setError("That’s plenty of custom craves. Remove one first.");
    onSave({
      id: crave?.id ?? randomUUID(),
      title: t,
      description: description.trim(),
      icon,
      section: where,
    });
  }
  return (
    <View className="gap-4">
      <Field
        label="Your crave"
        value={title}
        onChange={setTitle}
        maxLength={CRAVE_TITLE_MAX}
        placeholder="Name it — nobody else is reading"
      />
      <Field
        label="Describe it (optional)"
        value={description}
        onChange={setDescription}
        multiline
        maxLength={CRAVE_DESC_MAX}
        placeholder="How it goes, how it feels, what makes it perfect…"
      />
      <View className="gap-2">
        <Text className="text-h6">Icon</Text>
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
          {CRAVE_ICONS.map((name) => {
            const on = icon === name;
            return (
              <Pressable
                key={name}
                accessibilityRole="radio"
                accessibilityLabel={"Icon " + name}
                accessibilityState={{ checked: on }}
                onPress={() => setIcon(name)}
                className={
                  "h-11 w-11 items-center justify-center rounded-full border web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                  (on ? "border-primary bg-primary" : "border-border bg-card")
                }
              >
                <LucideIcon
                  name={name}
                  className={"h-5 w-5 " + (on ? "text-primary-foreground" : "text-foreground")}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
      <Choice
        label="Category"
        choices={sections.map((s) => s.key)}
        display={(k) => sections.find((s) => s.key === k)?.title ?? k}
        value={where}
        onChange={setWhere}
      />
      <ErrorBox message={error} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Action label="Back" secondary disabled={busy} onPress={onCancel} />
        </View>
        <View className="flex-1">
          <Action
            label={busy ? "Saving…" : crave ? "Save changes" : "Add crave"}
            disabled={busy || locked}
            onPress={submit}
          />
        </View>
      </View>
      {!!crave && (
        <Action
          label="Remove this crave"
          danger
          disabled={busy || locked}
          onPress={() => onDelete(crave)}
        />
      )}
    </View>
  );
}

type Mode =
  | { kind: "section"; key: string }
  | { kind: "arrange" }
  | { kind: "crave"; crave: Crave | null; section: string; back: string | null };

/** Loaded once for either variant and handed to the variant's own screen. */
type DesireData = {
  bm: ReturnType<typeof useBM>;
  theme: ReturnType<typeof useTheme>["theme"];
  desire: ReturnType<typeof useDesire>;
};

/**
 * Desire screen. "mine" edits my own desire profile; "partner" is a read-only view of my
 * partner's, only what they filled in, in their own words.
 */
export function DesireScreen({ variant }: { variant: "mine" | "partner" }) {
  const bm = useBM();
  const { theme } = useTheme();
  const desire = useDesire();
  const data: DesireData = { bm, theme, desire };
  return variant === "mine" ? <MyDesire {...data} /> : <PartnerDesire {...data} />;
}

/** Sections under their "beyond / in the bedroom" headings, one tappable row each. */
function SectionGroups({
  sections,
  map,
  started,
  onOpen,
}: {
  sections: ArrangedSection[];
  map: DesireMap;
  started: (s: ArrangedSection) => boolean;
  onOpen: (key: string) => void;
}) {
  return (
    <>
      {grouped(sections).map((g) => (
        <View key={String(g.beyond)} className="gap-2">
          <GroupHeading beyond={g.beyond} />
          <MenuGroup>
            {g.sections.map((s) => (
              <SectionRow
                key={s.key}
                section={s}
                caption={progress(s, map)}
                started={started(s)}
                onPress={() => onOpen(s.key)}
              />
            ))}
          </MenuGroup>
        </View>
      ))}
    </>
  );
}

/** Edit my own desire profile. */
function MyDesire({ bm, theme, desire }: DesireData) {
  const a = useAction();
  const husband = bm.relationship?.role === "husband";
  const partnerTitle = husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  const [map, setMap] = useState<DesireMap | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => {
    if (desire.mine) setMap(desire.mine);
  }, [desire.mine]);
  const dirty = useMemo(
    () =>
      !!map &&
      !!desire.mine &&
      JSON.stringify(compactDesire(map)) !== JSON.stringify(compactDesire(desire.mine)),
    [map, desire.mine],
  );
  const locked = desire.unavailable;
  if (!map)
    return (
      <Page>
        <ActivityIndicator color={theme.colors.primary} />
      </Page>
    );
  const current = map;
  const filled = countRated(current);
  const arranged = arrangedSections(current);
  const shown = arranged.filter((s) => !s.hidden);
  const hiddenCount = arranged.length - shown.length;
  const craveCount = parseCraves(current).length;
  const section = mode?.kind === "section" ? arranged.find((s) => s.key === mode.key) : undefined;
  const saveLabel = a.busy ? "Saving…" : dirty ? "Save my desires" : "All saved";
  const save = (next: DesireMap = current, after?: () => void) =>
    void a.run(async () => {
      const uid = bm.session?.user.id;
      if (!uid) throw new Error("Please sign in again.");
      // Send only what changed since this screen loaded, so other screens' and devices' keys survive.
      await patchDesire(uid, desireChanges(desire.mine ?? blankDesire(), next, isDesireAnswer));
      await desire.reload();
      a.setMessage("Saved. Your " + partnerTitle + " can read every word now.");
      after?.();
    });
  const sheetTitle =
    mode?.kind === "arrange"
      ? "Your categories"
      : mode?.kind === "crave"
        ? mode.crave
          ? "Edit crave"
          : "New custom crave"
        : (section?.title ?? "");
  const sheetEyebrow =
    mode?.kind === "section" && section
      ? section.beyond
        ? "Beyond the bedroom"
        : "In the bedroom"
      : mode?.kind === "crave"
        ? "Make it yours"
        : mode?.kind === "arrange"
          ? "Rename · hide · reorder"
          : undefined;
  const closeCrave = () =>
    setMode(mode?.kind === "crave" && mode.back ? { kind: "section", key: mode.back } : null);
  return (
    <Page>
      <Heading
        eyebrow="Desire"
        title="What I crave"
        subtitle={"Only your " + partnerTitle + " can read this — so be honest."}
      />
      {locked && <AlmostReady />}
      <View className="gap-2">
        <Text
          className={
            "text-body " + (filled ? "text-secondary-foreground" : "text-muted-foreground")
          }
        >
          {filled
            ? plural(filled, "confession") + " so far. Save whenever you like."
            : "Nothing filled in yet. Start wherever you blush first."}
        </Text>
        <Legend />
      </View>
      <ErrorBox message={desire.error} />
      <SectionGroups
        sections={shown}
        map={current}
        started={(s) => sectionCount(s, current) > 0}
        onOpen={(key) => setMode({ kind: "section", key })}
      />
      <View className="gap-2">
        <Eyebrow>Make it yours</Eyebrow>
        <MenuGroup>
          <NavigationRow
            icon="Plus"
            title="Add custom crave"
            subtitle={
              craveCount
                ? plural(craveCount, "custom crave") + " so far · name, describe, pick an icon"
                : "Name it, describe it, pick an icon and a category"
            }
            onPress={() =>
              setMode({
                kind: "crave",
                crave: null,
                section: shown.find((s) => !s.beyond)?.key ?? arranged[0].key,
                back: null,
              })
            }
          />
          <NavigationRow
            icon="ArrowUpDown"
            title="Arrange categories"
            subtitle={
              "Rename, hide or reorder" + (hiddenCount ? " · " + hiddenCount + " hidden" : "")
            }
            onPress={() => setMode({ kind: "arrange" })}
          />
        </MenuGroup>
      </View>
      <ErrorBox message={a.error} />
      {!!a.message && !dirty && <Hint>{a.message}</Hint>}
      <Action label={saveLabel} disabled={a.busy || locked || !dirty} onPress={() => save()} />
      <Sheet
        open={!!mode && (mode.kind !== "section" || !!section)}
        onClose={() => setMode(null)}
        title={sheetTitle}
        eyebrow={sheetEyebrow}
        maxHeight={0.9}
      >
        {mode?.kind === "section" && !!section && (
          <>
            <Text className="text-caption leading-5 text-muted-foreground">{section.blurb}</Text>
            <SectionEditor
              section={section}
              map={current}
              locked={locked}
              onChange={setMap}
              onAddCrave={() =>
                setMode({ kind: "crave", crave: null, section: section.key, back: section.key })
              }
              onEditCrave={(c) =>
                setMode({ kind: "crave", crave: c, section: c.section, back: section.key })
              }
            />
          </>
        )}
        {mode?.kind === "arrange" && (
          <ArrangeEditor
            map={current}
            locked={locked}
            partnerTitle={partnerTitle}
            onChange={setMap}
          />
        )}
        {mode?.kind === "crave" && (
          <>
            <CraveForm
              key={mode.crave?.id ?? "new-" + mode.section}
              map={current}
              crave={mode.crave}
              section={mode.section}
              locked={locked}
              busy={a.busy}
              onCancel={closeCrave}
              onSave={(c) => {
                const next = withCrave(current, c);
                setMap(next);
                save(next, () => setMode(mode.back ? { kind: "section", key: c.section } : null));
              }}
              onDelete={(c) => {
                const next = withoutCrave(current, c);
                setMap(next);
                save(next, closeCrave);
              }}
            />
            <ErrorBox message={a.error} />
          </>
        )}
        {mode?.kind !== "crave" && (
          <>
            <ErrorBox message={a.error} />
            <View className="flex-row gap-2 pt-1">
              <View className="flex-1">
                <Action label="Done" secondary disabled={a.busy} onPress={() => setMode(null)} />
              </View>
              <View className="flex-1">
                <Action
                  label={a.busy ? "Saving…" : dirty ? "Save" : "All saved"}
                  disabled={a.busy || locked || !dirty}
                  onPress={() => save(current, () => setMode(null))}
                />
              </View>
            </View>
          </>
        )}
      </Sheet>
    </Page>
  );
}

/** Read-only answers, ratings, tags and custom craves for one of my partner's sections. */
function PartnerSection({
  section,
  map,
  where,
}: {
  section: ArrangedSection;
  map: DesireMap;
  where: string;
}) {
  const answers = (section.prompts ?? []).filter((p) => map.answers[p.key]?.trim());
  const entries = entriesFor(section, map);
  const crumb = where + " › " + section.title;
  return (
    <>
      {answers.map((p) => (
        <View key={p.key} className="gap-0.5">
          <Text className="text-caption uppercase tracking-[2px] text-tertiary">{p.label}</Text>
          <Text quote={crumb + " › " + p.label} className="text-body text-foreground leading-6">
            {map.answers[p.key]}
          </Text>
        </View>
      ))}
      {RATINGS.map((r) => {
        const rated = entries.filter((e) => map.ratings[e.key] === r.key);
        if (!rated.length) return null;
        const detailed = (e: Entry) =>
          !!map.notes[e.key] || !!e.crave || tagLabels(itemTags(map, e.key)).length > 0;
        const plain = rated.filter((e) => !detailed(e));
        return (
          <View key={r.key} className="gap-1.5">
            <Text className={"text-caption uppercase tracking-[2px] " + r.tone}>{r.long}</Text>
            {plain.length > 0 && (
              <Text quote={crumb + " › " + r.long} className="text-body text-foreground leading-6">
                {plain.map((e) => e.label).join(" · ")}
              </Text>
            )}
            {rated.filter(detailed).map((e) => (
              <View
                key={e.key}
                className="gap-1 rounded-2xl border border-border bg-card px-3 py-2"
              >
                <View className="flex-row items-center gap-2">
                  {!!e.crave && (
                    <LucideIcon name={e.crave.icon} className="h-4 w-4 text-tertiary" />
                  )}
                  <Text quote={crumb} className="text-h6 flex-1">
                    {e.label}
                  </Text>
                </View>
                {!!e.crave?.description && (
                  <Text
                    quote={crumb + " › " + e.label}
                    className="text-body leading-6 text-muted-foreground"
                  >
                    {e.crave.description}
                  </Text>
                )}
                <TagChips tags={itemTags(map, e.key)} where={crumb + " › " + e.label} />
                {!!map.notes[e.key] && (
                  <Text
                    quote={crumb + " › " + e.label}
                    className="text-body italic leading-6 text-muted-foreground"
                  >
                    {"“" + map.notes[e.key] + "”"}
                  </Text>
                )}
              </View>
            ))}
          </View>
        );
      })}
    </>
  );
}

/** Read-only: my partner's desire profile, only what they filled in, in their own words. */
function PartnerDesire({ bm, theme, desire }: DesireData) {
  const intimacy = useIntimacy();
  const [open, setOpen] = useState<string | null>(null);
  const husband = bm.relationship?.role === "husband";
  const name = desire.partner
    ? memberName(bm.relationship, desire.partner)
    : husband
      ? "Your " + wifeTitle(bm.relationship)
      : "Your " + husbandTitle(bm.relationship);
  const they = husband ? "she" : "he";
  const theirs = desire.theirs;
  const where = "What " + name + " craves";
  const shared = useMemo(
    () =>
      theirs && desire.mine
        ? sharedDesires(desire.mine, theirs, [
            ...(intimacy.mine?.hard_limits ?? []),
            ...(intimacy.theirs?.hard_limits ?? []),
          ])
        : [],
    [theirs, desire.mine, intimacy.mine, intimacy.theirs],
  );
  const arranged = useMemo(() => (theirs ? arrangedSections(theirs) : []), [theirs]);
  // "No" answers are safety information, so they're listed even from sections they've hidden.
  const stayAway = useMemo(
    () =>
      theirs
        ? arranged.flatMap((s) =>
            entriesFor(s, theirs)
              .filter((e) => theirs.ratings[e.key] === "no")
              .map((e) => e.label),
          )
        : [],
    [theirs, arranged],
  );
  const sections = useMemo(
    () => (theirs ? arranged.filter((s) => !s.hidden && sectionCount(s, theirs) > 0) : []),
    [theirs, arranged],
  );
  const notJoined = !bm.relationship?.partner_joined;
  const section = sections.find((s) => s.key === open);
  return (
    <Page>
      <Heading
        eyebrow={husband ? "Her desires" : "His desires"}
        title={notJoined ? "No partner yet" : "What " + name + " craves"}
        subtitle={
          notJoined
            ? (they === "she" ? "Her" : "His") +
              " desire profile shows up here once " +
              they +
              " joins."
            : "Read slowly. Some of this " + they + " may never have said out loud."
        }
      />
      {desire.loading && <ActivityIndicator color={theme.colors.primary} />}
      {desire.unavailable && <AlmostReady />}
      <ErrorBox message={desire.error} />
      {shared.length > 0 && (
        <Card glow>
          <Eyebrow>You both want this</Eyebrow>
          <Text
            quote={where + " › You both want this"}
            className="text-body text-secondary-foreground leading-6"
          >
            {shared.map((x) => x.item).join(" · ")}
          </Text>
          <Hint>Just saying.</Hint>
        </Card>
      )}
      {stayAway.length > 0 && (
        <Card>
          <Text className="text-h5 text-destructive">Stay away from</Text>
          <Text quote={where + " › Stay away from"} className="text-body text-foreground leading-6">
            {stayAway.join(" · ")}
          </Text>
        </Card>
      )}
      {!desire.loading && !desire.unavailable && !notJoined && sections.length === 0 && (
        <Card>
          <Text className="text-h4">Still a mystery</Text>
          <Hint>
            {"Nothing filled in yet. Ask " +
              (they === "she" ? "her" : "him") +
              " — or fill in yours first and let curiosity do the rest."}
          </Hint>
        </Card>
      )}
      {!!theirs && (
        <SectionGroups sections={sections} map={theirs} started={() => true} onOpen={setOpen} />
      )}
      <Action label="Fill in mine" icon="Flame" secondary onPress={() => router.push(R.desire)} />
      <Sheet
        open={!!section && !!theirs}
        onClose={() => setOpen(null)}
        title={section?.title ?? ""}
        eyebrow={name}
        maxHeight={0.85}
      >
        {!!section && !!theirs && (
          <>
            {section.renamed && (
              <Text className="text-caption leading-5 text-muted-foreground">{section.blurb}</Text>
            )}
            <PartnerSection section={section} map={theirs} where={where} />
          </>
        )}
      </Sheet>
    </Page>
  );
}
