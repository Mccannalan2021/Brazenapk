import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router, usePathname } from "expo-router";
import { Input } from "~/components/ui/input";
import {
  Action,
  ErrorBox,
  Field,
  Hint,
  Loading,
  Meta,
  Sheet,
  SmallButton,
  Text,
  Toggle,
  formatWhen,
  useAction,
} from "./ui";
import { Bow, ConfirmAction, GemMedallion, NameWord, RIBBON, RibbonTag } from "./baby-names-parts";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { errorMessage } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { HOST_NAME } from "~/lib/bm/host-name";
import { usePersona } from "~/lib/bm/persona";
import { buzz } from "~/lib/bm/haptics";
import { R, to } from "~/lib/bm/routes";
import {
  type BabyDue,
  type BabyName,
  type Gender,
  NOTE_MAX,
  type NameNote,
  type NamePage,
  type NameStone,
  NoLongerMatchError,
  type Vote,
  askScott,
  crownName,
  deleteNote,
  nameSize,
  removeName,
  saveNote,
  savePage,
  useBabyNamesCache,
  useNameCard,
} from "~/lib/bm/baby-names";
import {
  type CuratedNameEntry,
  enrichBabyName,
  getSavedSurname,
  saveSurname,
} from "~/lib/bm/baby-names-catalog";

/**
 * One name, everything about it: Scott's name page (matches only; written on first open and
 * saved for you both), curated catalog enrichment, interactive middle + surname pairing tester,
 * the numerology name stone, birthstone/zodiac once tracking has a due date, secret crown, and notes.
 */
export function NamePageSheet({
  id,
  partner,
  onClose,
  onVote,
  onCrowned,
  onRemoved,
}: {
  id: string | null;
  partner: string;
  onClose: () => void;
  onVote: (n: BabyName, v: Vote | null) => void;
  onCrowned: (r: { name: BabyName; just_decided: boolean }) => void;
  onRemoved: (n: BabyName) => void;
}) {
  const card = useNameCard(id);
  const cache = useBabyNamesCache();
  const c = id ? card.data : undefined;
  const rawN = c?.name;
  const n = useMemo(() => (rawN ? enrichBabyName(rawN) : undefined), [rawN]);
  const scott = useAction();
  const act = useAction();
  const [refused, setRefused] = useState(false);
  const asked = useRef<string | null>(null);
  const voice = usePersona();

  useEffect(() => {
    if (!id) {
      asked.current = null;
      setRefused(false);
    }
  }, [id]);

  async function write(name: BabyName, refresh: boolean) {
    setRefused(false);
    try {
      const r = await askScott(name.id, refresh, voice.persona);
      if (r.refused || !r.details) {
        setRefused(true);
        return;
      }
      if (r.cached) {
        if (refresh)
          scott.setMessage(
            HOST_NAME + " wrote this page moments ago — ask again in a few minutes.",
          );
        await cache.reloadCard(name.id);
        return;
      }
      await savePage(name.id, r.details);
      await cache.reloadCard(name.id);
    } catch (e) {
      if (e instanceof NoLongerMatchError) {
        void cache.reload();
        await cache.reloadCard(name.id);
      }
      throw e;
    }
  }

  const missing = !!n?.match && !n.match.details;
  useEffect(() => {
    if (!n || !missing || asked.current === n.id) return;
    asked.current = n.id;
    void scott.run(() => write(n, false));
  }, [n?.id, missing]);

  const gender = n?.gender ?? "girl";
  const curated = n?.curated ?? null;
  const pronunciation = curated?.pronunciation || n?.match?.details?.pronunciation || "";
  const suggestedMiddles = n?.match?.details?.middle_names.slice(0, 6) ?? [];

  return (
    <Sheet
      open={!!id}
      onClose={onClose}
      eyebrow={n ? (n.gender === "girl" ? "Girl’s name" : "Boy’s name") : "Baby names"}
      title={n ? "All about " + n.name : "Opening…"}
      maxHeight={0.9}
      scrollKey={id ?? ""}
    >
      {!c || !n ? (
        <Loading
          rows={2}
          error={card.error ? errorMessage(card.error) : ""}
          onRetry={async () => {
            await card.refetch();
          }}
        />
      ) : (
        <>
          <View className="items-center gap-2 pt-1">
            <Bow gender={gender} size={96} />
            <NameWord name={n.name} gender={gender} size={nameSize(n.name, 50)} lines={2} />
            {!!pronunciation && (
              <View className="flex-row items-center gap-1.5 rounded-full bg-muted px-3 py-1">
                <LucideIcon name="Volume2" className="h-3.5 w-3.5 text-tertiary" />
                <Text className="text-caption text-foreground">{pronunciation}</Text>
              </View>
            )}
            <View className="flex-row flex-wrap justify-center gap-2 pt-1">
              <RibbonTag gender={gender} />
              {!!n.match?.decided_at && <Meta icon="Crown" tone="gold" text="Decided" />}
              {!!n.match && !n.match.decided_at && (
                <Meta icon="Heart" tone="gold" text="You both love it" />
              )}
              {!n.match && n.mine === "heart" && (
                <Meta icon="Hourglass" text={"Waiting for " + partner} />
              )}
              {!n.match && n.mine === "pass" && <Meta icon="X" text="You passed" />}
              {!n.match && !n.mine && <Meta icon="Layers" text="Still in your deck" />}
            </View>
          </View>

          {n.match ? (
            <ScottPage
              page={n.match.details}
              curated={curated}
              busy={scott.busy}
              refused={refused}
              error={scott.error}
              message={scott.message}
              meaning={n.meaning}
              origin={n.origin}
              onAgain={() => void scott.run(() => write(n, true))}
            />
          ) : (
            <Basics n={n} curated={curated} partner={partner} />
          )}

          <PairingTester
            key={n.id}
            firstName={n.name}
            gender={gender}
            suggestions={suggestedMiddles}
          />

          <NameStoneCard stone={n.numerology} />
          {!!n.match && <BabyStars due={c.due} onJump={onClose} />}
          {!!n.match && (
            <CrownCard
              n={n}
              partner={partner}
              busy={act.busy}
              onCrown={() =>
                void act.run(async () => {
                  const r = await crownName(n.id, !n.my_crown);
                  buzz(r.name.my_crown ? "success" : "tap");
                  onCrowned(r);
                  await cache.reloadCard(n.id);
                })
              }
            />
          )}
          <Notes nameId={n.id} notes={c.notes} partner={partner} />
          <View className="gap-2 pt-2">
            {n.mine !== "heart" && (
              <Action
                icon="Heart"
                label={n.mine === "pass" ? "Heart it after all" : "Heart " + n.name}
                onPress={() => onVote(n, "heart")}
              />
            )}
            {n.mine === "heart" && (
              <ConfirmAction
                icon="HeartOff"
                label="Take my heart back"
                confirmLabel={
                  n.match
                    ? "Tap again — " + n.name + " leaves your catalog"
                    : "Tap again — it goes back in your deck"
                }
                onConfirm={() => onVote(n, null)}
              />
            )}
            {n.added_by === "me" && !n.built_in && (
              <ConfirmAction
                danger
                icon="Trash2"
                label="Remove for both of us"
                confirmLabel={"Tap again to remove " + n.name + " for good"}
                disabled={act.busy}
                onConfirm={() =>
                  void act.run(async () => {
                    await removeName(n.id);
                    onRemoved(n);
                  })
                }
              />
            )}
            <ErrorBox message={act.error} />
          </View>
        </>
      )}
    </Sheet>
  );
}

/* ───────────────────────────── Middle & Surname Pairing Tester ───────────────────────────── */

export function PairingTester({
  firstName,
  gender,
  suggestions,
}: {
  firstName: string;
  gender: Gender;
  suggestions: string[];
}) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const [middle, setMiddle] = useState(suggestions[0] ?? "");
  const [surname, setSurname] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setMiddle(suggestions[0] ?? "");
  }, [firstName]);

  useEffect(() => {
    let alive = true;
    void getSavedSurname(uid, rid).then((v) => {
      if (alive && v) setSurname(v);
    });
    return () => {
      alive = false;
    };
  }, [uid, rid]);

  const fallbackMiddles =
    gender === "girl"
      ? ["Claire", "Mae", "Rose", "June", "Grace"]
      : ["James", "Thomas", "Henry", "Jude", "Alexander"];
  const chips = suggestions.length ? suggestions : fallbackMiddles;
  const fullParts = [firstName, middle.trim(), surname.trim()].filter(Boolean);
  const fullDisplay = fullParts.join(" ");
  const initials = fullParts.map((p) => p.charAt(0).toUpperCase()).join("·");
  const r = RIBBON[gender];

  return (
    <View className={"gap-3 rounded-2xl border bg-card p-4 " + r.edge}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        className="flex-row items-center justify-between gap-2"
      >
        <View className="flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <LucideIcon name="WandSparkles" className="h-4 w-4 text-tertiary" />
            <Text className="text-h6 text-tertiary">Say the full name</Text>
          </View>
          <Text className="text-h3 text-foreground" numberOfLines={2}>
            {fullDisplay}
          </Text>
        </View>
        <View className="items-end gap-1">
          {initials.length > 1 && (
            <View className="rounded-full bg-muted px-2.5 py-0.5">
              <Text className="text-caption text-tertiary">{initials}</Text>
            </View>
          )}
          <LucideIcon name={open ? "ChevronUp" : "ChevronDown"} className="h-4 w-4 text-muted-foreground" />
        </View>
      </Pressable>

      {open && (
        <View className="gap-3 border-t border-border pt-3">
          <View className="gap-1.5">
            <Text className="text-caption text-muted-foreground">Try a middle name</Text>
            <View className="flex-row flex-wrap gap-1.5">
              {chips.map((m) => {
                const on = middle.trim().toLowerCase() === m.toLowerCase();
                return (
                  <Pressable
                    key={m}
                    accessibilityRole="button"
                    onPress={() => setMiddle(on ? "" : m)}
                    className={
                      "rounded-full border px-3 py-1 " +
                      (on ? r.fill + " " + r.border : "border-border bg-background/50")
                    }
                  >
                    <Text className={"text-caption " + (on ? r.fg : "text-foreground")}>{m}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View className="flex-row gap-2">
            <View className="flex-1 gap-1">
              <Text className="text-caption text-muted-foreground">Custom middle</Text>
              <Input
                value={middle}
                onChangeText={setMiddle}
                placeholder="Middle name"
                maxLength={32}
                className="h-10 rounded-xl border-border bg-background"
              />
            </View>
            <View className="flex-1 gap-1">
              <Text className="text-caption text-muted-foreground">Last name (saved privately)</Text>
              <Input
                value={surname}
                onChangeText={(v) => {
                  setSurname(v);
                  void saveSurname(uid, rid, v);
                }}
                placeholder="Surname"
                maxLength={40}
                className="h-10 rounded-xl border-border bg-background"
              />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

/* ───────────────────────────── Scott's page ───────────────────────────── */

function ScottPage({
  page,
  curated,
  busy,
  refused,
  error,
  message,
  meaning,
  origin,
  onAgain,
}: {
  page: NamePage | null;
  curated: CuratedNameEntry | null;
  busy: boolean;
  refused: boolean;
  error: string;
  message: string;
  meaning: string;
  origin: string;
  onAgain: () => void;
}) {
  const again = (
    <View className="flex-row flex-wrap items-center gap-3">
      <SmallButton
        icon="RotateCcw"
        label={busy ? HOST_NAME + " is writing…" : "Ask " + HOST_NAME + " again"}
        disabled={busy}
        onPress={onAgain}
      />
      {!!message && (
        <Text className="flex-1 text-caption leading-5 text-muted-foreground">{message}</Text>
      )}
    </View>
  );
  const { theme } = useTheme();
  if (!page)
    return (
      <View className="items-center gap-3 rounded-2xl border border-border bg-card px-5 py-6">
        {busy ? (
          <>
            <ActivityIndicator color={theme.colors.tertiary} />
            <Text className="text-center text-h5">{HOST_NAME + " is looking it up…"}</Text>
            <Text className="text-center text-body leading-6 text-muted-foreground">
              Meaning, nicknames, famous namesakes and more. About ten seconds.
            </Text>
          </>
        ) : (
          <>
            <LucideIcon name="BookOpen" className="h-6 w-6 text-tertiary" />
            <Text className="text-center text-body leading-6 text-muted-foreground">
              {refused
                ? HOST_NAME + " couldn’t write this one. Ask again, or keep it as it is."
                : error || HOST_NAME + "’s page isn’t here yet."}
            </Text>
            {(!!meaning || !!origin) && (
              <Text className="text-center text-body leading-6 text-foreground">
                {[origin, meaning ? "“" + meaning + "”" : ""].filter(Boolean).join(", ")}
              </Text>
            )}
            {curated ? <Hint>Name history reference: Nordic Names</Hint> : null}
            {again}
          </>
        )}
      </View>
    );
  return (
    <View className="gap-4">
      {!!page.scott_says && (
        <View className="gap-2 rounded-2xl border border-tertiary/40 bg-secondary px-5 py-4">
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Quote" className="h-4 w-4 text-tertiary" />
            <Text className="text-h6 text-tertiary">{HOST_NAME + " says"}</Text>
          </View>
          <Text className="text-h3 leading-8">{page.scott_says}</Text>
        </View>
      )}
      <Fact
        icon="BookOpen"
        label={curated ? "Name history" : HOST_NAME + "’s take on the meaning"}
        text={curated?.meaning ?? page.meaning}
      />
      <Fact
        icon="Globe"
        label={curated ? "Origin" : HOST_NAME + "’s take on the origin"}
        text={curated?.origin ?? page.origin}
      />
      {curated ? <Hint>Name history reference: Nordic Names</Hint> : null}
      <Fact icon="Sparkles" label="The vibe" text={page.vibe} />
      <Fact icon="TrendingUp" label="Popularity" text={page.popularity} />
      <Chips label="Personality" items={page.personality} />
      <Chips label="Nicknames" items={page.nicknames} />
      <Chips label="Middle names that go with it" items={page.middle_names} />
      <Chips label="Sibling names" items={page.sibling_names} />
      {page.famous.length > 0 && (
        <View className="gap-2">
          <Label icon="Star" text="Famous namesakes" />
          {page.famous.map((f) => (
            <View key={f} className="flex-row items-start gap-2">
              <View className="mt-2 h-1.5 w-1.5 rounded-full bg-tertiary" />
              <Text className="flex-1 text-body leading-6">{f}</Text>
            </View>
          ))}
        </View>
      )}
      <Fact icon="Lightbulb" label="Fun fact" text={page.fun_fact} />
      {again}
    </View>
  );
}

function Label({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <LucideIcon name={icon} className="h-4 w-4 text-tertiary" />
      <Text className="text-h6 text-tertiary">{text}</Text>
    </View>
  );
}
function Fact({ icon, label, text }: { icon: IconName; label: string; text: string }) {
  if (!text) return null;
  return (
    <View className="gap-1">
      <Label icon={icon} text={label} />
      <Text className="text-body leading-6">{text}</Text>
    </View>
  );
}
function Chips({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <View className="gap-2">
      <Text className="text-h6 text-tertiary">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((x) => (
          <View key={x} className="rounded-full border border-border bg-card px-3 py-1.5">
            <Text className="text-h6">{x}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Before it's a match: what we know about it, and where it stands for you. */
function Basics({
  n,
  curated,
  partner,
}: {
  n: BabyName;
  curated: CuratedNameEntry | null;
  partner: string;
}) {
  return (
    <View className="gap-3 rounded-2xl border border-border bg-card p-4">
      <Fact icon="BookOpen" label={curated ? "Name history" : "Catalog meaning"} text={n.meaning} />
      <Fact icon="Globe" label={curated ? "Origin" : "Catalog label"} text={n.origin} />
      {curated ? <Hint>Name history reference: Nordic Names</Hint> : null}
      <Text className="text-body leading-6 text-muted-foreground">
        {n.mine === "heart"
          ? "You hearted it. If " +
            partner +
            " hearts it too, it’s a match — and " +
            HOST_NAME +
            " writes its page."
          : n.mine === "pass"
            ? "You passed on this one. Changed your mind? Heart it below."
            : "It’s waiting in your deck. Heart it there or here."}
      </Text>
    </View>
  );
}

/** Pythagorean numerology from the server (or local preview): a bit of fun, never a fact. */
export function NameStoneCard({ stone }: { stone: NameStone | null }) {
  if (!stone) return null;
  return (
    <View className="gap-3 rounded-2xl border border-tertiary/35 bg-card p-4">
      <View className="flex-row items-center gap-3">
        <GemMedallion number={stone.number} size={52} />
        <View className="flex-1 gap-0.5">
          <Text className="text-h5">{"Name stone: " + stone.stone}</Text>
          <Text className="text-caption leading-5 text-muted-foreground">
            {stone.title +
              (stone.master ? ", a master number" : "") +
              ". Numerology, just for fun."}
          </Text>
        </View>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Meta icon="Palette" text={"Colour: " + stone.colour} />
        <Meta icon="CalendarDays" text={"Day: " + stone.day} />
        <Meta icon="Orbit" text={"Planet: " + stone.planet} />
      </View>
    </View>
  );
}

/** The baby's birthstone, flower and star sign come from the due date under Pregnancy. */
function BabyStars({ due, onJump }: { due: BabyDue | null; onJump: () => void }) {
  const pathname = usePathname();
  if (!due)
    return (
      <View className="flex-row items-start gap-3 rounded-2xl border border-dashed border-border p-4">
        <LucideIcon name="Gem" className="mt-0.5 h-5 w-5 text-tertiary" />
        <View className="flex-1 gap-2">
          <Text className="text-body leading-6 text-muted-foreground">
            Start tracking under Pregnancy to see baby’s birthstone, flower and star sign.
          </Text>
          <SmallButton
            icon="Baby"
            label="Open Pregnancy"
            onPress={() => {
              onJump();
              if (pathname.startsWith(R.familyPlanning)) router.setParams({ tab: "pregnancy" });
              else router.push(to(R.familyPlanning, { tab: "pregnancy" }));
            }}
          />
        </View>
      </View>
    );
  return (
    <View className="gap-3 rounded-2xl border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name="CalendarHeart" className="h-5 w-5 text-tertiary" />
        <Text className="flex-1 text-h5">{"A " + due.month + " baby"}</Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Meta
          icon="Gem"
          tone="gold"
          text={
            "Birthstone: " + due.birthstone + (due.also.length ? " or " + due.also.join(", ") : "")
          }
        />
        <Meta icon="Flower2" text={"Flower: " + due.flower} />
        <Meta icon="Star" text={"Star sign: " + due.zodiac + " " + due.zodiac_symbol} />
      </View>
    </View>
  );
}

function CrownCard({
  n,
  partner,
  busy,
  onCrown,
}: {
  n: BabyName;
  partner: string;
  busy: boolean;
  onCrown: () => void;
}) {
  const decided = !!n.match?.decided_at;
  const kind = n.gender === "girl" ? "girl’s" : "boy’s";
  return (
    <View
      className={
        "gap-3 rounded-2xl border-2 p-4 " +
        (decided || n.my_crown ? "border-tertiary/60 bg-tertiary/10" : "border-border bg-card")
      }
    >
      <View className="flex-row items-center gap-2">
        <LucideIcon name="Crown" className="h-5 w-5 text-tertiary" />
        <Text className="flex-1 text-h5">
          {decided ? "It’s decided 👑" : n.my_crown ? "Your crown is on " + n.name : "Crown it"}
        </Text>
      </View>
      <Text className="text-body leading-6 text-muted-foreground">
        {decided
          ? "You both crowned " + n.name + ". Take your crown off if you want to think again."
          : n.my_crown
            ? "It stays secret. If " + partner + " crowns " + n.name + " too, it’s decided."
            : "Your one " +
              kind +
              " name crown, kept secret. Crowning another moves it. If " +
              partner +
              " crowns the same one, it’s decided."}
      </Text>
      <Action
        icon="Crown"
        secondary={n.my_crown}
        disabled={busy}
        label={busy ? "Saving…" : n.my_crown ? "Take my crown off" : "Crown it 👑"}
        onPress={onCrown}
      />
    </View>
  );
}

/* ───────────────────────────── Notes ───────────────────────────── */

function NoteLink({
  icon,
  label,
  onPress,
  danger = false,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const ink = danger ? "text-destructive" : "text-muted-foreground";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={10}
      onPress={onPress}
      className={
        "flex-row items-center gap-1.5 rounded-full py-1 active:opacity-70 web:hover:opacity-80 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-50" : "")
      }
    >
      <LucideIcon name={icon} className={"h-3.5 w-3.5 " + ink} />
      <Text className={"text-h6 " + ink}>{label}</Text>
    </Pressable>
  );
}

function Notes({ nameId, notes, partner }: { nameId: string; notes: NameNote[]; partner: string }) {
  const bm = useBM();
  const cache = useBabyNamesCache();
  const a = useAction();
  const [draft, setDraft] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [editing, setEditing] = useState<NameNote | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    setDraft("");
    setIsPrivate(false);
    setEditing(null);
  }, [nameId]);
  const author = (x: NameNote) =>
    x.mine
      ? "You"
      : x.author_role === "husband"
        ? husbandTitle(bm.relationship)
        : x.author_role === "wife"
          ? wifeTitle(bm.relationship)
          : partner;
  const done = async () => {
    setDraft("");
    setIsPrivate(false);
    setEditing(null);
    await Promise.all([cache.reloadCard(nameId), cache.reload()]);
  };
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-h4">
        Notes
      </Text>
      {notes.length ? (
        notes.map((x) => (
          <View
            key={x.id}
            className={
              "gap-2 rounded-2xl border px-4 py-3 " +
              (x.is_private
                ? "border-dashed border-border bg-background/40"
                : "border-border bg-card")
            }
          >
            <View className="flex-row items-center gap-2">
              <Text className="flex-1 text-h6">{author(x)}</Text>
              {x.is_private && (
                <View className="flex-row items-center gap-1">
                  <LucideIcon name="Lock" className="h-3.5 w-3.5 text-muted-foreground" />
                  <Text className="text-caption text-muted-foreground">Only you</Text>
                </View>
              )}
              <Text className="text-caption text-muted-foreground">
                {formatWhen(x.updated_at || x.created_at)}
              </Text>
            </View>
            <Text className="text-body leading-6">{x.body}</Text>
            {x.mine && (
              <View className="flex-row justify-end gap-4">
                <NoteLink
                  icon="Pencil"
                  label="Edit"
                  onPress={() => {
                    setEditing(x);
                    setDraft(x.body);
                    setIsPrivate(x.is_private);
                    a.clear();
                  }}
                />
                <NoteLink
                  icon="Trash2"
                  danger
                  label={armed === x.id ? "Tap again to delete" : "Delete"}
                  disabled={a.busy}
                  onPress={() => {
                    if (armed !== x.id) return setArmed(x.id);
                    setArmed(null);
                    void a.run(async () => {
                      await deleteNote(x.id);
                      if (editing?.id === x.id) setEditing(null);
                      await done();
                    });
                  }}
                />
              </View>
            )}
          </View>
        ))
      ) : (
        <Hint>
          No notes yet. Why do you love it? Who would it honour? What would you call them for short?
        </Hint>
      )}
      <Field
        label={editing ? "Edit your note" : "Add a note"}
        value={draft}
        onChange={setDraft}
        multiline
        maxLength={NOTE_MAX}
        placeholder={editing ? undefined : "It was my grandmother’s name…"}
      />
      <View className="flex-row items-center gap-3">
        <Toggle value={isPrivate} label="Private note" onPress={() => setIsPrivate(!isPrivate)} />
        <Text className="flex-1 text-body leading-6 text-muted-foreground">
          {isPrivate ? "Private: only you see it" : "Shared with " + partner}
        </Text>
      </View>
      <ErrorBox message={a.error} />
      <View className="flex-row flex-wrap gap-2">
        <View className="flex-1">
          <Action
            icon={editing ? "Check" : "StickyNote"}
            label={a.busy ? "Saving…" : editing ? "Save note" : "Add note"}
            disabled={a.busy || !draft.trim()}
            onPress={() =>
              void a.run(async () => {
                await saveNote(editing?.id ?? null, nameId, draft, isPrivate);
                await done();
              })
            }
          />
        </View>
        {!!editing && (
          <View className="flex-1">
            <Action
              secondary
              label="Cancel"
              onPress={() => {
                setEditing(null);
                setDraft("");
                setIsPrivate(false);
              }}
            />
          </View>
        )}
      </View>
    </View>
  );
}
