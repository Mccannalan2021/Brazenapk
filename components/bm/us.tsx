import React, { useCallback, useMemo, useState } from "react";
import { HusbandGlance, TogetherLinks, useLatestCheckIn } from "./us-v2";
import { Platform, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Heading,
  Hint,
  MenuGroup,
  Meta,
  NavigationRow,
  Page,
  Section,
  Sheet,
  Segmented,
  Skeleton,
  SmallButton,
  Text,
  formatDate,
  formatDay,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { AddPhoto, PhotoView } from "./photo";
import { Textarea } from "~/components/ui/textarea";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { usePersona } from "~/lib/bm/persona";
import { useData } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { useDesire } from "~/lib/bm/desire";
import { useIntimacy } from "~/lib/bm/intimacy";
import { AccountRows, MeCard, MyTiles, PartnerTiles } from "./settings";
import { GoodGirlLevelCard } from "./good-girl";
import { PartnerLastActive } from "./presence";
import { PetCard } from "./pet";
import { TemptCard } from "./tempt";
import { parseCheckIn } from "~/lib/bm/check-in";
import { calendarData } from "~/lib/bm/calendar";
import { type PregnancyStatus, pregnancyStatus } from "~/lib/bm/pregnancy";
import { type ContraceptionState, METHODS, contraceptionStatus } from "~/lib/bm/contraception";
import { type Photo, uploadPhoto, validPhotoPath } from "~/lib/bm/photos";
import { HOST_NAME } from "~/lib/bm/host";
import { CircleCard } from "./positions";
import { BdsmCard } from "./library-parts";
import {
  GOAL,
  type RawItem,
  type Role,
  type ScottReport,
  US_TEXT_MAX,
  categoriesFor,
  excerpt,
  rawItems,
  reportBlocks,
  requestSynthesis,
  saveScottReport,
  saveUsEntry,
  scottReports,
  synthesisContext,
} from "~/lib/bm/us";
import { R, to } from "~/lib/bm/routes";

type Tab = "husband" | "wife" | "together";
type Draft = {
  id: string;
  existing: boolean;
  category: string;
  text: string;
  /** Photo already on the entry (kept unless removed). */
  keep: string | null;
  photo: Photo | null;
  photoId: string;
};
const PAGE = 6;
const FEED_PAGE = 10;

export function UsScreen() {
  const bm = useBM();
  const rec = useData("records");
  const d = useDesire();
  const intimacy = useIntimacy();
  const { reload: reloadDesire } = d;
  const { reload: reloadIntimacy } = intimacy;
  // Us is a tab and stays mounted: refresh profiles, pet and opt-ins whenever it comes into view.
  useFocusEffect(
    useCallback(() => {
      void reloadDesire();
      void reloadIntimacy();
    }, [reloadDesire, reloadIntimacy]),
  );
  const a = useAction();
  const scott = useAction();
  // Isabel writes the report when she's his pick.
  const voice = usePersona();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const myRole: Role = bm.relationship?.role === "husband" ? "husband" : "wife";
  const husband = myRole === "husband";
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const members = bm.relationship?.members ?? [];
  const husbandId = members.find((m) => m.role === "husband")?.user_id ?? null;
  const wifeId = members.find((m) => m.role === "wife")?.user_id ?? null;
  const joined = !!bm.relationship?.partner_joined;
  const [tab, setTab] = useState<Tab>(myRole);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [raw, setRaw] = useState<RawItem | null>(null);
  const [report, setReport] = useState<ScottReport | null>(null);
  const [fresh, setFresh] = useState<{ id: string; data: ScottReport } | null>(null);
  const [notice, setNotice] = useState("");

  const roleOf = useCallback(
    (uid: string | null): Role | null => {
      const r = members.find((m) => m.user_id === uid)?.role;
      return r === "husband" || r === "wife" ? r : null;
    },
    [members],
  );
  const titleOf = (role: Role | null) =>
    role === "husband" ? his : role === "wife" ? her : "Partner";
  const who = (item: RawItem) => (item.authorId === me ? "You" : titleOf(item.role));
  const where = (item: RawItem) => "Us › " + titleOf(item.role) + " › " + item.kind;

  const items = useMemo(() => {
    const checkIns: Parameters<typeof rawItems>[2] = [];
    if (d.ready && rid) {
      if (me) checkIns.push({ uid: me, role: myRole, checkIn: parseCheckIn(d.mine?.answers, rid) });
      if (d.partner && d.theirs)
        checkIns.push({
          uid: d.partner,
          role: husband ? "wife" : "husband",
          checkIn: parseCheckIn(d.theirs.answers, rid),
        });
    }
    return rawItems(rec.notes, roleOf, checkIns);
  }, [rec.notes, roleOf, d.ready, d.mine, d.theirs, d.partner, rid, me, myRole, husband]);

  const reports = useMemo(() => scottReports(rec.notes, husbandId), [rec.notes, husbandId]);
  // Show a just-saved report straight away, until the refreshed notes include it.
  const latest =
    fresh &&
    !reports.some((r) => r.note.id === fresh.id) &&
    (!reports[0] || fresh.data.generated_at > reports[0].data.generated_at)
      ? fresh.data
      : (reports[0]?.data ?? null);

  function compose(category: string, item?: RawItem) {
    a.clear();
    setNotice("");
    setDraft(
      item?.entry
        ? {
            id: item.key,
            existing: true,
            category: item.entry.category,
            text: item.entry.text,
            keep: item.photo,
            photo: null,
            photoId: randomUUID(),
          }
        : {
            id: randomUUID(),
            existing: false,
            category,
            text: "",
            keep: null,
            photo: null,
            photoId: randomUUID(),
          },
    );
  }
  function editFromRaw(item: RawItem) {
    setRaw(null);
    // iOS can't present a sheet while another is still sliding away.
    setTimeout(() => compose(item.kind, item), Platform.OS === "ios" ? 450 : 0);
  }
  const save = () =>
    void a.run(async () => {
      if (!draft) return;
      if (!rid || !me) throw new Error("Sign in again to save this.");
      let photo = draft.keep;
      let photoNote = "";
      if (draft.photo) {
        try {
          photo = await uploadPhoto(rid, me, draft.photo, draft.photoId);
        } catch {
          photoNote = " The photo didn’t upload — edit the entry to try it again.";
        }
      }
      await saveUsEntry({
        rid,
        uid: me,
        role: myRole,
        id: draft.id,
        existing: draft.existing,
        category: draft.category,
        text: draft.text,
        photo,
      });
      await bm.refresh();
      setDraft(null);
      setNotice(
        (draft.existing ? "Saved, exactly as written." : "Kept, exactly as written.") + photoNote,
      );
    });
  const runScott = () =>
    void scott.run(async () => {
      if (!husband || !rid || !me)
        throw new Error("Only " + his + " can ask " + HOST_NAME + " for the synthesis.");
      const { context, count } = synthesisContext(items, { husband: his, wife: her });
      if (!count)
        throw new Error(
          "Write a few entries first — " + HOST_NAME + " only works from your own words.",
        );
      const text = await requestSynthesis(context, voice.persona);
      const saved = await saveScottReport(rid, me, text, count);
      setFresh(saved);
      void bm.refresh();
    });

  const mine = (item: RawItem) => item.authorId === me && !!item.entry;
  // Contract B6: Your Words and "Your Check In" live in the Diary's Raw Entries; the Husband
  // screen shows his glance; Together gains the new homes.
  const hisCheckIn = useLatestCheckIn("husband");
  // Contract B6 6.3: his latest check-in takes one "Husband's day" row.
  const calendarDays = items.filter((i) => i.source === "calendar");
  const dropped = joined ? calendarDays.findIndex((i) => i.role === "husband") : -1;
  const timelineDays = calendarDays
    .filter((_, i) => i !== (dropped >= 0 && dropped < 3 ? dropped : -1))
    .slice(0, dropped >= 0 && dropped < 3 ? 2 : 3);

  return (
    <Page>
      <Heading
        eyebrow="Just the two of you"
        title="Us"
        subtitle={
          husband
            ? "You, her, and everything between you."
            : "You, him, and everything between you."
        }
      />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { key: "husband", label: husband ? "Me · " + his : his },
          { key: "wife", label: husband ? her : "Me · " + her },
          { key: "together", label: "Together" },
        ]}
      />
      {!!notice && <Hint>{notice}</Hint>}

      {tab === "husband" && husband && (
        <>
          <MeCard intimacy={intimacy} />
          <HusbandGlance />
        </>
      )}
      {tab === "husband" && !husband && joined && (
        <>
          <PartnerLastActive variant="card" />
          <HusbandGlance />
          <PartnerTiles intimacy={intimacy} />
        </>
      )}
      {tab === "wife" && (
        <>
          {!husband && <MeCard intimacy={intimacy} />}
          {husband && joined && <PartnerLastActive variant="card" />}
          {joined && <GoodGirlLevelCard />}
          {joined && <PetCard desire={d} compact={husband} />}
          {joined && <TemptCard desire={d} />}
          {husband ? joined && <PartnerTiles intimacy={intimacy} /> : <MyTiles />}
          <Cycle
            items={items.filter(
              (i) =>
                i.source === "calendar" &&
                i.authorId === wifeId &&
                i.fields.some((f) => f.label === "Period"),
            )}
            viewerIsHer={!husband}
            her={her}
            onOpen={setRaw}
          />
        </>
      )}
      {tab === myRole && <AccountRows />}

      {tab === "together" && (
        <>
          {joined && <CircleCard />}
          <BdsmCard />
          <TogetherLinks />
          <Timeline
            rid={rid}
            his={his}
            her={her}
            titleOf={titleOf}
            days={timelineDays}
            checkIn={joined ? (hisCheckIn.data ?? null) : undefined}
            onOpen={setRaw}
          />
          <EntriesSection
            title="Combined goals"
            items={items.filter((i) => i.source === "goal")}
            empty="Something you’re both reaching for — a habit, a dream, a date night that actually happens."
            canAdd
            addLabel="Add a goal"
            onAdd={() => compose(GOAL)}
            who={who}
            where={where}
            mine={mine}
            onOpen={setRaw}
            onEdit={(i) => compose(i.kind, i)}
            loading={!rec.ready}
          />
          <Section title="Alignment history">
            {!rec.ready ? (
              <Skeleton rows={1} />
            ) : reports.length ? (
              <MenuGroup>
                {reports.map((r) => (
                  <NavigationRow
                    key={r.note.id}
                    icon="ScrollText"
                    title={formatDay(r.data.generated_at)}
                    subtitle={
                      HOST_NAME +
                      "’s synthesis · from " +
                      plural(r.data.entry_count, "raw entry", "raw entries")
                    }
                    onPress={() => setReport(r.data)}
                  />
                ))}
              </MenuGroup>
            ) : (
              <Hint>
                {"Every synthesis " + HOST_NAME + " writes for " + his + " is kept here, by date."}
              </Hint>
            )}
          </Section>
          {rec.ready && (
            <RawFeed items={items} his={his} her={her} who={who} where={where} onOpen={setRaw} />
          )}
          <ScottPanel
            husband={husband}
            latest={latest}
            generating={scott.busy}
            error={scott.error}
            onRun={runScott}
          />
        </>
      )}

      <Sheet
        open={!!draft}
        onClose={() => setDraft(null)}
        eyebrow={draft?.existing ? "Edit your entry" : "In your own words"}
        title={
          draft?.category === GOAL ? "A goal for us" : draft?.existing ? "Edit entry" : "Add entry"
        }
      >
        {!!draft && (
          <>
            {draft.category !== GOAL && (
              <Choice
                label="What is it?"
                choices={categoriesFor(myRole)}
                value={draft.category}
                onChange={(category) => setDraft({ ...draft, category })}
              />
            )}
            <View className="gap-2">
              <Text className="text-h6">{draft.category === GOAL ? "Our goal" : "Your words"}</Text>
              <Textarea
                accessibilityLabel={draft.category === GOAL ? "Our goal" : "Your words"}
                value={draft.text}
                onChangeText={(text) => setDraft({ ...draft, text })}
                maxLength={US_TEXT_MAX}
                autoCapitalize="sentences"
                placeholder={
                  draft.category === GOAL
                    ? "What are we reaching for, together?"
                    : "Say it the way you’d whisper it…"
                }
                className="min-h-40 rounded-2xl bg-card py-3"
              />
              <Text className="self-end text-caption text-muted-foreground">
                {draft.text.length + " / " + US_TEXT_MAX}
              </Text>
            </View>
            {draft.keep && !draft.photo ? (
              <View className="gap-2">
                <PhotoView path={draft.keep} height={160} />
                <SmallButton
                  icon="X"
                  label="Remove photo"
                  disabled={a.busy}
                  onPress={() => setDraft({ ...draft, keep: null })}
                />
              </View>
            ) : (
              <AddPhoto
                value={draft.photo}
                disabled={a.busy}
                onChange={(photo) => setDraft({ ...draft, photo, photoId: randomUUID() })}
              />
            )}
            <Hint>
              {"Saved exactly as you write it. " +
                (husband ? her : his) +
                " can open it and read every word."}
            </Hint>
            <ErrorBox message={a.error} />
            <Action
              icon="Check"
              label={a.busy ? "Saving…" : draft.existing ? "Save changes" : "Keep it"}
              disabled={a.busy || !draft.text.trim()}
              onPress={save}
            />
          </>
        )}
      </Sheet>

      <Sheet
        open={!!raw}
        onClose={() => setRaw(null)}
        eyebrow={raw ? who(raw) + " · raw entry" : "Raw entry"}
        title={raw?.kind ?? ""}
      >
        {!!raw && <RawView item={raw} who={who(raw)} where={where(raw)} rid={rid} />}
        {!!raw && mine(raw) && (
          <SmallButton icon="Pencil" label="Edit my entry" onPress={() => editFromRaw(raw)} />
        )}
      </Sheet>

      <Sheet
        open={!!report}
        onClose={() => setReport(null)}
        eyebrow="Alignment history"
        title={report ? formatDay(report.generated_at) : ""}
      >
        {!!report && <ReportView report={report} />}
      </Sheet>
    </Page>
  );
}

/* ---------- pieces ---------- */

const ICONS: Record<RawItem["source"], IconName> = {
  entry: "Feather",
  goal: "Target",
  calendar: "CalendarHeart",
  experience: "BookHeart",
  "experience-review": "MessageCircleHeart",
  "check-in": "HeartPulse",
};
const headline = (item: RawItem) =>
  item.source === "calendar" ? formatDay(item.title) : item.title;

function EntriesSection({
  title,
  items,
  empty,
  canAdd,
  addLabel = "Add entry",
  onAdd,
  who,
  where,
  mine,
  onOpen,
  onEdit,
  loading = false,
}: {
  title: string;
  items: RawItem[];
  empty: string;
  canAdd: boolean;
  addLabel?: string;
  onAdd: () => void;
  who: (i: RawItem) => string;
  where: (i: RawItem) => string;
  mine: (i: RawItem) => boolean;
  onOpen: (i: RawItem) => void;
  onEdit: (i: RawItem) => void;
  /** Words still on their way: a skeleton, never "nothing written yet". */
  loading?: boolean;
}) {
  const [shown, setShown] = useState(PAGE);
  return (
    <Section title={title}>
      {canAdd && <Action icon="Plus" secondary label={addLabel} onPress={onAdd} />}
      {loading ? (
        <Skeleton rows={1} />
      ) : items.length ? (
        items.slice(0, shown).map((item) => (
          <Card key={item.key}>
            <View className="flex-row flex-wrap items-center gap-2">
              <Meta
                icon={ICONS[item.source]}
                text={item.kind}
                tone={item.source === "goal" ? "gold" : undefined}
              />
              <Text className="flex-shrink text-caption text-muted-foreground">
                {who(item) + " · " + formatWhen(item.created) + (item.updated ? " · edited" : "")}
              </Text>
            </View>
            <Text quote={where(item)} numberOfLines={6} className="text-body leading-6">
              {item.text}
            </Text>
            {!!item.photo && <Meta icon="Image" text="Photo attached" />}
            <View className="flex-row flex-wrap gap-2">
              <SmallButton
                icon="BookOpen"
                label="Read in full"
                accessibilityLabel={"Read " + who(item) + "’s " + item.kind + " in full"}
                onPress={() => onOpen(item)}
              />
              {mine(item) && (
                <SmallButton icon="Pencil" label="Edit" onPress={() => onEdit(item)} />
              )}
            </View>
          </Card>
        ))
      ) : (
        <Hint>{empty}</Hint>
      )}
      {items.length > shown && (
        <SmallButton
          icon="ChevronDown"
          label={"Show " + Math.min(PAGE, items.length - shown) + " more"}
          onPress={() => setShown(shown + PAGE)}
        />
      )}
    </Section>
  );
}

function Cycle({
  items,
  viewerIsHer,
  her,
  onOpen,
}: {
  items: RawItem[];
  viewerIsHer: boolean;
  her: string;
  onOpen: (i: RawItem) => void;
}) {
  const days = items
    .map((i) => ({ item: i, day: i.note ? calendarData(i.note.body) : null }))
    .filter((x) => !!x.day)
    .sort((x, y) => (y.day?.date ?? "").localeCompare(x.day?.date ?? ""))
    .slice(0, 6);
  return (
    <Section
      title={viewerIsHer ? "Your cycle" : her + "’s cycle"}
      action={
        viewerIsHer
          ? {
              label: "Add today",
              onPress: () => router.push(to(R.history, { section: "calendar", add: "today" })),
            }
          : {
              label: "Calendar",
              onPress: () => router.push(to(R.history, { section: "calendar" })),
            }
      }
    >
      {days.length ? (
        <MenuGroup>
          {days.map(({ item, day }) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={formatDay(day!.date) + ", " + day!.period + ". Open raw entry"}
              onPress={() => onOpen(item)}
              className="min-h-12 flex-row items-center gap-3 px-4 py-2.5 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
            >
              <LucideIcon name="Droplet" className="h-4 w-4 text-primary" />
              <Text className="w-24 text-h6">{formatDay(day!.date)}</Text>
              <Text className="flex-1 text-body text-secondary-foreground">{day!.period}</Text>
              <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
            </Pressable>
          ))}
        </MenuGroup>
      ) : (
        <Hint>
          {viewerIsHer
            ? "Period notes you add on the Calendar show here. Nothing is predicted — it’s only what you record."
            : "When " + her + " adds period notes on the Calendar, they show here."}
        </Hint>
      )}
    </Section>
  );
}

function Timeline({
  rid,
  his,
  her,
  titleOf,
  days,
  checkIn,
  onOpen,
}: {
  rid: string;
  his: string;
  her: string;
  titleOf: (r: Role | null) => string;
  days: RawItem[];
  /** Contract B6 6.3: his most recent check-in; null = none yet (undefined before joining). */
  checkIn?: { mood: string | null; wants: string | null; shared_at: string } | null;
  onOpen: (i: RawItem) => void;
}) {
  const [baby, setBaby] = useState<PregnancyStatus | null>(null);
  const [plan, setPlan] = useState<ContraceptionState | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      if (!rid) return;
      // Each piece is optional: anything that fails to load is simply left out.
      pregnancyStatus(rid)
        .then((s) => live && setBaby(s))
        .catch(() => live && setBaby(null));
      contraceptionStatus(rid)
        .then((s) => live && setPlan(s))
        .catch(() => live && setPlan(null));
      return () => {
        live = false;
      };
    }, [rid]),
  );
  const rows: { key: string; icon: IconName; title: string; sub: string; onPress: () => void }[] =
    [];
  if (baby)
    rows.push({
      key: "baby",
      icon: "Baby",
      title: baby.matched
        ? "Trying for a baby, together"
        : baby.selected
          ? "Your private yes is saved"
          : "Baby plans: not decided together",
      sub:
        baby.matched && baby.matched_at
          ? "You both said yes · " + formatDay(baby.matched_at)
          : "Only shared once you both choose it",
      onPress: () => router.push(R.getPregnant),
    });
  const p = plan?.proposal;
  if (plan)
    rows.push({
      key: "plan",
      icon: "ShieldCheck",
      title: !p
        ? "No contraception plan yet"
        : p.status === "approved"
          ? "Plan agreed: " +
            p.methods.map((k) => METHODS.find((m) => m.key === k)?.label ?? k).join(", ")
          : p.status === "pending"
            ? "Plan waiting on " + his + "’s review"
            : his + " asked for changes",
      sub: p ? formatWhen(p.reviewed_at ?? p.submitted_at) : "Propose one together",
      onPress: () => router.push(R.contraception),
    });
  if (checkIn !== undefined)
    rows.push({
      key: "check-in",
      icon: "HeartPulse",
      title: checkIn ? his + "’s check-in · " + (checkIn.mood || "Checked in") : his + " hasn’t checked in yet",
      sub: checkIn ? (checkIn.wants ? checkIn.wants + " · " : "") + formatWhen(checkIn.shared_at) : "His latest check-in shows here",
      onPress: () => router.push(R.partnerNow),
    });
  for (const day of days) {
    const bits = day.fields
      .filter((f) => f.label === "Stress" || f.label === "Felt loved" || f.label === "Period")
      .map((f) => (f.label === "Period" ? f.value : f.label + " " + f.value));
    rows.push({
      key: day.key,
      icon: "CalendarHeart",
      title: formatDay(day.title) + " · " + titleOf(day.role) + "’s day",
      sub: bits.join(" · ") || "Notes on the day",
      onPress: () => onOpen(day),
    });
  }
  return (
    <Section title="Shared timeline">
      {rows.length ? (
        <MenuGroup>
          {rows.map((r) => (
            <NavigationRow
              key={r.key}
              icon={r.icon}
              title={r.title}
              subtitle={r.sub}
              onPress={r.onPress}
            />
          ))}
        </MenuGroup>
      ) : (
        <Hint>
          {"Your days on the Calendar, plans and big decisions line up here — " +
            his +
            " and " +
            her +
            ", side by side."}
        </Hint>
      )}
    </Section>
  );
}

function RawFeed({
  items,
  his,
  her,
  who,
  where,
  onOpen,
}: {
  items: RawItem[];
  his: string;
  her: string;
  who: (i: RawItem) => string;
  where: (i: RawItem) => string;
  onOpen: (i: RawItem) => void;
}) {
  const [filter, setFilter] = useState("All");
  const [shown, setShown] = useState(FEED_PAGE);
  const list = items.filter(
    (i) =>
      filter === "All" ||
      (filter === "Husband" && i.role === "husband") ||
      (filter === "Wife" && i.role === "wife"),
  );
  return (
    <Section title="Raw entries">
      <Choice
        label="Whose words"
        choices={["All", "Husband", "Wife"]}
        value={filter}
        display={(v) => (v === "Husband" ? his : v === "Wife" ? her : "All")}
        onChange={(v) => {
          setFilter(v);
          setShown(FEED_PAGE);
        }}
      />
      {list.length ? (
        <MenuGroup>
          {list.slice(0, shown).map((item) => {
            const head = headline(item);
            const text = excerpt(item);
            return (
              <View key={item.key} className="flex-row items-center gap-3 px-4 py-3">
                <View className="flex-1 gap-1">
                  <View className="flex-row items-center gap-2">
                    <LucideIcon
                      name={ICONS[item.source]}
                      className={
                        "h-4 w-4 " + (item.role === "husband" ? "text-primary" : "text-tertiary")
                      }
                    />
                    <Text className="flex-1 text-h6">{item.kind + (head ? " · " + head : "")}</Text>
                  </View>
                  {!!text && (
                    <Text quote={where(item)} numberOfLines={3} className="text-body leading-6">
                      {text}
                    </Text>
                  )}
                  <Text className="text-caption text-muted-foreground">
                    {who(item) +
                      " · " +
                      formatWhen(item.created) +
                      (item.updated ? " · edited" : "") +
                      (item.photo ? " · photo" : "")}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Open " + who(item) + "’s " + item.kind}
                  hitSlop={6}
                  onPress={() => onOpen(item)}
                  className="h-10 w-10 items-center justify-center rounded-full border border-border bg-background/40 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
                >
                  <LucideIcon name="ChevronRight" className="h-4 w-4 text-foreground" />
                </Pressable>
              </View>
            );
          })}
        </MenuGroup>
      ) : (
        <Hint>
          {filter === "All"
            ? "Entries, calendar days, experiences and check-ins appear here, word for word."
            : "Nothing from " + (filter === "Husband" ? his : her) + " yet."}
        </Hint>
      )}
      {list.length > shown && (
        <SmallButton
          icon="ChevronDown"
          label={"Show " + Math.min(FEED_PAGE, list.length - shown) + " more"}
          onPress={() => setShown(shown + FEED_PAGE)}
        />
      )}
    </Section>
  );
}

function RawView({
  item,
  who,
  where,
  rid,
}: {
  item: RawItem;
  who: string;
  where: string;
  rid: string;
}) {
  const head = headline(item);
  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        <Meta icon="User" text={who} />
        <Meta
          icon="Clock"
          text={(item.source === "check-in" ? "Shared " : "Written ") + formatDate(item.created)}
        />
        {!!item.updated && <Meta icon="Pencil" text={"Edited " + formatDate(item.updated)} />}
      </View>
      {!!head && (
        <Text quote={where} className="text-h4">
          {head}
        </Text>
      )}
      {item.fields.map((f) => (
        <View key={f.label} className="gap-1">
          <Eyebrow>{f.label}</Eyebrow>
          <Text quote={where + " › " + f.label} className="text-body leading-6">
            {f.value}
          </Text>
        </View>
      ))}
      {!!item.text && (
        <Text quote={where} className="text-body leading-7">
          {item.text}
        </Text>
      )}
      {!!item.photo && validPhotoPath(item.photo, rid) && <PhotoView path={item.photo} />}
      <Text className="text-caption leading-5 text-muted-foreground">
        Exactly as it was entered — nothing summarised or reworded.
      </Text>
    </>
  );
}

function ReportView({ report }: { report: ScottReport }) {
  const where = "Us › Together › " + HOST_NAME + "’s synthesis";
  return (
    <Card>
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full border border-tertiary/40 bg-secondary">
          <LucideIcon name="Sparkles" className="h-5 w-5 text-tertiary" />
        </View>
        <View className="flex-1 gap-0.5">
          <Eyebrow>{HOST_NAME + " AI · Marital synthesis"}</Eyebrow>
          <Text className="text-caption text-muted-foreground">
            {formatDate(report.generated_at) +
              " · from " +
              plural(report.entry_count, "raw entry", "raw entries")}
          </Text>
        </View>
      </View>
      {reportBlocks(report.report).map((b, i) =>
        b.kind === "heading" ? (
          <Text key={i} accessibilityRole="header" className="mt-1 text-h4">
            {b.text}
          </Text>
        ) : b.kind === "bullet" ? (
          <View key={i} className="flex-row gap-2">
            <Text className="text-body leading-6 text-tertiary">•</Text>
            <Text quote={where} className="flex-1 text-body leading-6">
              {b.text}
            </Text>
          </View>
        ) : (
          <Text key={i} quote={where} className="text-body leading-6">
            {b.text}
          </Text>
        ),
      )}
    </Card>
  );
}

/**
 * Scott's panel. With no report yet it is a reserved space holding only the Husband's button —
 * nothing runs by itself. Once saved, the latest report stays here until he runs Scott again.
 * The Wife only ever reads; without a report the panel isn't shown to her at all.
 */
function ScottPanel({
  husband,
  latest,
  generating,
  error,
  onRun,
}: {
  husband: boolean;
  latest: ScottReport | null;
  generating: boolean;
  error: string;
  onRun: () => void;
}) {
  if (!husband && !latest) return null;
  return (
    <View className="min-h-16 gap-3">
      {generating && <Skeleton rows={latest ? 1 : 2} lines={4} />}
      {!!latest && <ReportView report={latest} />}
      {husband && (
        <Action
          icon="Sparkles"
          label={
            generating
              ? HOST_NAME + " is reading every word…"
              : latest
                ? "Run " + HOST_NAME + " again"
                : "Request " + HOST_NAME + " AI Synthesis"
          }
          secondary={!!latest}
          disabled={generating}
          onPress={onRun}
        />
      )}
      {husband && !generating && <ErrorBox message={error} />}
    </View>
  );
}
