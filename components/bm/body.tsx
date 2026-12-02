import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  SectionList,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  Page,
  Sheet,
  Text,
  Toggle,
  plural,
  useAction,
  useThemeVars,
} from "./ui";
import { Input } from "~/components/ui/input";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { memberName, useBM } from "~/lib/bm/provider";
import { useIntimacy } from "~/lib/bm/intimacy";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  ACT_GROUPS,
  ACT_MAX,
  ACTS_PER_PART_MAX,
  type Body,
  type BodyMap,
  LEVELS,
  type Level,
  OFF_LIMITS_LABEL,
  type Part,
  type PartEntry,
  compactBodyMap,
  parseBodyMap,
  partLabel,
  regionsFor,
  saveBodyMap,
} from "~/lib/bm/body";

const OTHER = "__other";
const EMPTY: PartEntry = { off_limits: false, acts: [] };

function levelTone(level: Level) {
  return LEVELS.find((l) => l.key === level)?.tone ?? "text-foreground";
}

const DOT: Record<Level, string> = {
  yes: "bg-success",
  ask: "bg-warning",
  no: "bg-destructive",
};

function summaryText(entry?: PartEntry) {
  const hot = entry?.hotspot ? "erogenous hotspot" : "";
  if (!entry || (!entry.off_limits && !entry.acts.length)) return hot || "not set";
  if (entry.off_limits) return [OFF_LIMITS_LABEL.toLowerCase(), hot].filter(Boolean).join(", ");
  return [
    ...LEVELS.map((l) => {
      const n = entry.acts.filter((a) => a.level === l.key).length;
      return n ? plural(n, "act") + " " + l.label.toLowerCase() : "";
    }),
    hot,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Tiny status marks: a flame for hotspots, one dot per level in use, a ban icon when off-limits. */
function Summary({ entry }: { entry?: PartEntry }) {
  const flame = entry?.hotspot ? (
    <LucideIcon name="Flame" className="h-3.5 w-3.5 text-tertiary" />
  ) : null;
  if (entry?.off_limits)
    return (
      <View className="items-center gap-1">
        {flame}
        <LucideIcon name="Ban" className="h-3.5 w-3.5 text-destructive" />
      </View>
    );
  const used = LEVELS.filter((l) => entry?.acts.some((a) => a.level === l.key));
  if (!used.length)
    return flame ?? <View className="h-2 w-2 rounded-full bg-muted-foreground/30" />;
  return (
    <View className="items-center gap-1">
      {flame}
      {used.map((l) => (
        <View key={l.key} className={"h-2 w-2 rounded-full " + DOT[l.key]} />
      ))}
    </View>
  );
}

/** One line legend: what each dot colour means, plus the hotspot flame. */
function Legend() {
  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
      {LEVELS.map((l) => (
        <View key={l.key} className="flex-row items-center gap-1">
          <View className={"h-2.5 w-2.5 rounded-full " + DOT[l.key]} />
          <Text className="text-caption text-muted-foreground">{l.label}</Text>
        </View>
      ))}
      <View className="flex-row items-center gap-1">
        <LucideIcon name="Flame" className="h-3 w-3 text-tertiary" />
        <Text className="text-caption text-muted-foreground">Hotspot</Text>
      </View>
    </View>
  );
}

/** Compact tappable tile for one body part — about three per row. */
function PartTile({
  part,
  entry,
  onPress,
}: {
  part: Part;
  entry?: PartEntry;
  onPress: () => void;
}) {
  const set = !!entry && (entry.off_limits || entry.acts.length > 0 || !!entry.hotspot);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={part.label + ", " + summaryText(entry)}
      onPress={onPress}
      className={
        "w-[31.8%] min-h-11 flex-row items-center gap-1.5 rounded-2xl border py-1.5 pl-2.5 pr-2 active:opacity-80 web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (entry?.off_limits
          ? "border-destructive/50 bg-destructive/10"
          : set
            ? "border-primary/60 bg-primary/10"
            : "border-border bg-card/60")
      }
    >
      <Text numberOfLines={2} className="flex-1 text-[13px] leading-4 text-foreground">
        {part.label}
      </Text>
      <Summary entry={entry} />
    </Pressable>
  );
}

/** Regions as headed wrap grids of PartTiles. */
function RegionGrid({
  regions,
  map,
  onOpen,
}: {
  regions: { title: string; parts: Part[] }[];
  map: BodyMap;
  onOpen: (part: Part, region: string) => void;
}) {
  return (
    <View className="gap-4">
      {regions.map((r) => (
        <View key={r.title} className="gap-2">
          <Eyebrow>{r.title}</Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            {r.parts.map((p) => (
              <PartTile
                key={p.key}
                part={p}
                entry={map[p.key]}
                onPress={() => onOpen(p, r.title)}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function AddActDropdown({
  taken,
  disabled,
  onPick,
}: {
  taken: Set<string>;
  disabled?: boolean;
  onPick: (value: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const themeVars = useThemeVars();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ACT_GROUPS.map((g) => ({
      title: g.title,
      data: g.acts.filter(
        (x) => !taken.has(x.toLowerCase()) && (!q || x.toLowerCase().includes(q)),
      ),
    })).filter((g) => g.data.length);
  }, [search, taken]);
  function close() {
    setOpen(false);
    setSearch("");
  }
  function pick(value: string) {
    close();
    onPick(value);
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add an act"
        disabled={disabled}
        onPress={() => setOpen(true)}
        className={
          (disabled ? "opacity-50 " : "") +
          "h-12 flex-row items-center justify-between rounded-2xl border border-input bg-card px-4 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        }
      >
        <Text className="text-body text-muted-foreground">Add an act…</Text>
        <LucideIcon name="ChevronDown" className="h-4 w-4 text-muted-foreground" />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View className="flex-1 justify-end bg-black/60" style={themeVars}>
          <Pressable accessibilityLabel="Close" className="flex-1" onPress={close} />
          <View
            className="w-full max-w-xl self-center rounded-t-3xl border border-border bg-background px-5 pt-4"
            style={{ height: Math.round(height * 0.78), paddingBottom: insets.bottom + 12 }}
          >
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-h4 text-foreground">Add an act</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
                onPress={close}
              >
                <LucideIcon name="X" className="h-5 w-5 text-muted-foreground" />
              </Pressable>
            </View>
            <Input
              accessibilityLabel="Search acts"
              value={search}
              onChangeText={setSearch}
              placeholder="Search acts…"
              autoCorrect={false}
              className="mb-2 h-11 rounded-2xl bg-card"
            />
            <SectionList
              sections={sections}
              keyExtractor={(x) => x}
              keyboardShouldPersistTaps="handled"
              stickySectionHeadersEnabled={false}
              ListHeaderComponent={
                <Pressable
                  accessibilityRole="button"
                  onPress={() => pick(OTHER)}
                  className="mb-1 flex-row items-center gap-3 rounded-xl px-2 py-3 active:bg-muted"
                >
                  <LucideIcon name="Plus" className="h-4 w-4 text-primary" />
                  <Text className="text-body text-primary">Other — type your own</Text>
                </Pressable>
              }
              renderSectionHeader={({ section }) => (
                <Text className="mt-3 px-2 pb-1 text-caption uppercase tracking-widest text-tertiary">
                  {section.title}
                </Text>
              )}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => pick(item)}
                  className="rounded-xl px-2 py-3 active:bg-muted web:hover:bg-muted"
                >
                  <Text className="text-body text-foreground">{item}</Text>
                </Pressable>
              )}
              ListEmptyComponent={
                <Hint>
                  {search.trim()
                    ? "Nothing matches. Use “Other” to type your own."
                    : "Every act is already on this spot."}
                </Hint>
              }
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

export function PartEditor({
  part,
  entry,
  locked,
  onChange,
}: {
  part: Part;
  entry: PartEntry;
  locked: boolean;
  onChange: (next: PartEntry) => void;
}) {
  const [other, setOther] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const taken = new Set(entry.acts.map((a) => a.act.toLowerCase()));
  function add(raw: string) {
    const act = raw.trim().replace(/\s+/g, " ");
    setError("");
    if (!act) return setError("Type the act first.");
    if (act.length > ACT_MAX) return setError("Keep it under " + ACT_MAX + " characters.");
    if (taken.has(act.toLowerCase()))
      return setError("“" + act + "” is already on " + part.label + ".");
    if (entry.acts.length >= ACTS_PER_PART_MAX)
      return setError("That’s plenty for one spot. Remove one first.");
    onChange({ ...entry, acts: [...entry.acts, { act, level: "ask" }] });
    setDraft("");
    setOther(false);
  }
  return (
    <View className="gap-3">
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Erogenous hotspot"
        accessibilityState={{ checked: !!entry.hotspot, disabled: locked }}
        disabled={locked}
        onPress={() => onChange({ ...entry, hotspot: !entry.hotspot })}
        className="flex-row items-center gap-3 rounded-2xl border border-tertiary/40 bg-card px-4 py-3 active:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <LucideIcon name="Flame" className="h-5 w-5 text-tertiary" />
        <View className="flex-1 gap-0.5">
          <Text className="text-h6">Erogenous hotspot</Text>
          <Text className="text-caption leading-4 text-muted-foreground">
            The spot that melts you. Your partner sees a flame on it.
          </Text>
        </View>
        <View pointerEvents="none">
          <Toggle
            value={!!entry.hotspot}
            onPress={() => undefined}
            label="Erogenous hotspot"
            disabled={locked}
          />
        </View>
      </Pressable>
      <Choice
        label="Touch here is…"
        choices={["open", "off"]}
        display={(x) => (x === "off" ? OFF_LIMITS_LABEL : "Open to play")}
        value={entry.off_limits ? "off" : "open"}
        onChange={(x) => !locked && onChange({ ...entry, off_limits: x === "off" })}
      />
      {entry.off_limits ? (
        <Hint>
          {OFF_LIMITS_LABEL + ". Nothing touches " + part.label.toLowerCase() + " — full stop."}
        </Hint>
      ) : (
        <>
          {entry.acts.length === 0 && (
            <Hint>Add an act below, then mark it Freely, Ask first or Strictly off limits.</Hint>
          )}
          {entry.acts.map((a, i) => (
            <View
              key={i + "-" + a.act}
              className="gap-2 rounded-2xl border border-border bg-muted p-3"
            >
              <View className="flex-row items-center gap-2">
                <Text className={"text-h6 flex-1 " + levelTone(a.level)}>{a.act}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Remove " + a.act}
                  hitSlop={10}
                  disabled={locked}
                  onPress={() => onChange({ ...entry, acts: entry.acts.filter((_, j) => j !== i) })}
                >
                  <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
                </Pressable>
              </View>
              <View className="flex-row gap-2">
                {LEVELS.map((l) => {
                  const on = a.level === l.key;
                  return (
                    <Pressable
                      key={l.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={a.act + ": " + l.label}
                      disabled={locked}
                      onPress={() =>
                        onChange({
                          ...entry,
                          acts: entry.acts.map((x, j) => (j === i ? { ...x, level: l.key } : x)),
                        })
                      }
                      className={
                        on
                          ? "flex-1 items-center justify-center rounded-full border border-primary bg-primary px-1 py-2"
                          : "flex-1 items-center justify-center rounded-full border border-border bg-card px-1 py-2"
                      }
                    >
                      <Text
                        className={
                          on
                            ? "text-center text-caption leading-4 text-primary-foreground"
                            : "text-center text-caption leading-4 text-foreground"
                        }
                      >
                        {l.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          <AddActDropdown
            taken={taken}
            disabled={locked}
            onPick={(v) => (v === OTHER ? setOther(true) : add(v))}
          />
          {other && (
            <View className="gap-2">
              <Field
                label="Your own act"
                value={draft}
                onChange={setDraft}
                maxLength={ACT_MAX}
                placeholder="Whatever you’re thinking…"
              />
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Action label="Add it" onPress={() => add(draft)} />
                </View>
                <View className="flex-1">
                  <Action
                    label="Never mind"
                    secondary
                    onPress={() => {
                      setOther(false);
                      setDraft("");
                      setError("");
                    }}
                  />
                </View>
              </View>
            </View>
          )}
          <ErrorBox message={error} />
        </>
      )}
    </View>
  );
}

type OpenPart = { part: Part; region: string } | null;

/** Loaded once for either variant and handed to the variant's own screen. */
type BodyData = {
  bm: ReturnType<typeof useBM>;
  theme: ReturnType<typeof useTheme>["theme"];
  intimacy: ReturnType<typeof useIntimacy>;
  open: OpenPart;
  setOpen: (next: OpenPart) => void;
};

/**
 * Body list screen. "mine" edits my own list (Husband sees a male body, Wife a female
 * body); "partner" is a read-only view of my partner's list.
 */
export function BodyScreen({ variant }: { variant: "mine" | "partner" }) {
  const bm = useBM();
  const { theme } = useTheme();
  const intimacy = useIntimacy();
  const [open, setOpen] = useState<OpenPart>(null);
  const data: BodyData = { bm, theme, intimacy, open, setOpen };
  return variant === "mine" ? <MyBody {...data} /> : <PartnerBody {...data} />;
}

/** The slide-up sheet for one tapped spot, titled with the part and its region. */
function PartSheet({
  open,
  onClose,
  children,
}: {
  open: OpenPart;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Sheet open={!!open} onClose={onClose} title={open?.part.label ?? ""} eyebrow={open?.region}>
      {children}
    </Sheet>
  );
}

/** Edit my own body list. Husband sees a male body, Wife a female body. */
function MyBody({ bm, theme, intimacy, open, setOpen }: BodyData) {
  const a = useAction();
  const body: Body = bm.relationship?.role === "husband" ? "male" : "female";
  const regions = useMemo(() => regionsFor(body), [body]);
  const saved = useMemo(() => parseBodyMap(intimacy.mine?.body_map), [intimacy.mine]);
  const [map, setMap] = useState<BodyMap>({});
  useEffect(() => setMap(saved), [saved]);
  const dirty = JSON.stringify(compactBodyMap(map)) !== JSON.stringify(compactBodyMap(saved));
  const locked = intimacy.unavailable;
  const filled = Object.values(compactBodyMap(map)).length;
  const save = () =>
    void a.run(async () => {
      const uid = bm.session?.user.id;
      if (!uid) throw new Error("Please sign in again.");
      await saveBodyMap(uid, map);
      await intimacy.reload();
      a.setMessage("Saved. Your partner can read the map now.");
    });
  const saveLabel = a.busy ? "Saving…" : dirty ? "Save my body list" : "All saved";
  if (!intimacy.mine)
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={theme.colors.primary} />
      </SafeAreaView>
    );
  return (
    <Page>
      <Heading
        eyebrow="Your body"
        title="Body list"
        subtitle="Every inch, mapped — just for the two of you. Tap a spot to set it."
      />
      {locked && (
        <Card glow>
          <Eyebrow>Almost ready</Eyebrow>
          <Text className="text-h4">Saving is being switched on</Text>
          <Hint>
            You can look through the list, but editing unlocks as soon as private storage for it is
            set up in your backend — so nothing you fill in gets lost.
          </Hint>
        </Card>
      )}
      <View className="gap-2">
        <Legend />
        <Text className="text-caption text-muted-foreground">
          {filled
            ? plural(filled, "spot") + " mapped so far."
            : "Nothing mapped yet. Start anywhere."}
        </Text>
      </View>
      <ErrorBox message={intimacy.error} />
      <RegionGrid
        regions={regions}
        map={map}
        onOpen={(part, region) => setOpen({ part, region })}
      />
      <View className="gap-3">
        <ErrorBox message={a.error} />
        {!!a.message && <Hint>{a.message}</Hint>}
        <Action label={saveLabel} disabled={a.busy || locked || !dirty} onPress={save} />
      </View>
      <PartSheet open={open} onClose={() => setOpen(null)}>
        {!!open && (
          <PartEditor
            part={open.part}
            entry={map[open.part.key] ?? EMPTY}
            locked={locked}
            onChange={(next) => setMap((m) => ({ ...m, [open.part.key]: next }))}
          />
        )}
        <ErrorBox message={a.error} />
        {!!a.message && <Hint>{a.message}</Hint>}
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action label="Done" secondary onPress={() => setOpen(null)} />
          </View>
          <View className="flex-1">
            <Action
              label={a.busy ? "Saving…" : dirty ? "Save" : "All saved"}
              disabled={a.busy || locked || !dirty}
              onPress={save}
            />
          </View>
        </View>
      </PartSheet>
    </Page>
  );
}

/** Read-only: my partner's body list, only the spots they filled in. */
function PartnerBody({ bm, theme, intimacy, open, setOpen }: BodyData) {
  const body: Body = bm.relationship?.role === "husband" ? "female" : "male";
  const name = intimacy.partner ? memberName(bm.relationship, intimacy.partner) : "Your partner";
  const map = useMemo(() => parseBodyMap(intimacy.theirs?.body_map), [intimacy.theirs]);
  const regions = useMemo(
    () =>
      regionsFor(body)
        .map((r) => ({
          title: r.title,
          parts: r.parts.filter(
            (p) => map[p.key]?.off_limits || map[p.key]?.acts.length || map[p.key]?.hotspot,
          ),
        }))
        .filter((r) => r.parts.length),
    [body, map],
  );
  const offLimits = regions.flatMap((r) => r.parts).filter((p) => map[p.key]?.off_limits);
  const hot = regions.flatMap((r) => r.parts).filter((p) => map[p.key]?.hotspot);
  const her = body === "female";
  const entry = open ? map[open.part.key] : undefined;
  return (
    <Page>
      <Heading
        eyebrow={body === "male" ? "His body" : "Her body"}
        title={name + "’s body list"}
        subtitle="What’s welcome, what needs asking first, and what’s never happening."
      />
      {intimacy.loading && <ActivityIndicator color={theme.colors.primary} />}
      {intimacy.unavailable && (
        <Card glow>
          <Eyebrow>Almost ready</Eyebrow>
          <Hint>Body lists unlock once private storage for them is set up in your backend.</Hint>
        </Card>
      )}
      <ErrorBox message={intimacy.error} />
      {regions.length > 0 && <Legend />}
      {/* Only areas with entries are listed, so a short list isn't missing data. */}
      {regions.length > 0 && regions.length < regionsFor(body).length && (
        <Hint>
          {"Showing the " +
            plural(regions.length, "area") +
            " " +
            (her ? "she’s" : "he’s") +
            " filled in so far. Anything else: ask first."}
        </Hint>
      )}
      {hot.length > 0 && (
        <Card glow>
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Flame" className="h-5 w-5 text-tertiary" />
            <Text className="text-h5 text-tertiary">{her ? "Her hotspots" : "His hotspots"}</Text>
          </View>
          <Text quote={name + "’s body list › Hotspots"} className="text-body leading-6">
            {hot.map((p) => p.label).join(" · ")}
          </Text>
        </Card>
      )}
      {offLimits.length > 0 && (
        <Card>
          <Text className="text-h5 text-destructive">{OFF_LIMITS_LABEL}</Text>
          <Text
            quote={name + "’s body list › " + OFF_LIMITS_LABEL}
            className="text-body leading-6 text-muted-foreground"
          >
            {offLimits.map((p) => p.label).join(" · ")}
          </Text>
        </Card>
      )}
      {regions.length > 0 ? (
        <RegionGrid
          regions={regions}
          map={map}
          onOpen={(part, region) => setOpen({ part, region })}
        />
      ) : intimacy.loading || intimacy.unavailable ? null : (
        <Card>
          <Text className="text-h4">Nothing mapped yet</Text>
          <Hint>
            {"Until your " +
              (body === "female" ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship)) +
              " fills it in, ask before you touch. Every time."}
          </Hint>
        </Card>
      )}
      <PartSheet open={open} onClose={() => setOpen(null)}>
        {!!entry?.hotspot && (
          <View className="flex-row items-center gap-2 rounded-2xl border border-tertiary/50 bg-tertiary/10 p-4">
            <LucideIcon name="Flame" className="h-5 w-5 text-tertiary" />
            <Text className="flex-1 text-body text-tertiary">
              {"Erogenous hotspot — " + (her ? "she" : "he") + " melts here."}
            </Text>
          </View>
        )}
        {entry?.off_limits ? (
          <View className="flex-row items-center gap-2 rounded-2xl border border-destructive/50 bg-destructive/10 p-4">
            <LucideIcon name="Ban" className="h-5 w-5 text-destructive" />
            <Text className="flex-1 text-body text-destructive">
              {OFF_LIMITS_LABEL + ". Don’t."}
            </Text>
          </View>
        ) : (
          LEVELS.map((l) => {
            const acts = entry?.acts.filter((x) => x.level === l.key) ?? [];
            return acts.length ? (
              <View key={l.key} className="gap-2">
                <View className="flex-row items-center gap-1.5">
                  <View className={"h-2.5 w-2.5 rounded-full " + DOT[l.key]} />
                  <Text className={"text-caption uppercase tracking-[2px] " + l.tone}>
                    {l.label}
                  </Text>
                </View>
                <View className="flex-row flex-wrap gap-2">
                  {acts.map((x) => (
                    <View
                      key={x.act}
                      className="rounded-full border border-border bg-card px-3 py-1.5"
                    >
                      <Text
                        quote={
                          name +
                          "’s body list › " +
                          partLabel(open?.part.key ?? "") +
                          " › " +
                          l.label
                        }
                        className="text-caption text-foreground"
                      >
                        {x.act}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null;
          })
        )}
        <Action label="Close" secondary onPress={() => setOpen(null)} />
      </PartSheet>
    </Page>
  );
}
