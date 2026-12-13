import React, { useEffect, useMemo, useState } from "react";
import { LifeDetails } from "./life-details";
import { WidgetDeck } from "./lair-widgets";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  Loading,
  MenuGroup,
  Meta,
  NavigationRow,
  Page,
  Sheet,
  SmallButton,
  Text,
  Toggle,
  formatDay,
  formatWhen,
  useAction,
} from "./ui";
import { CYCLE_LABELS } from "./diary-entry";
import { PhotoView } from "./photo";
import { BabyNamesTab } from "./baby-names";
import {
  CycleTrendChart,
  CycleWheel,
  PregnancyArc,
  TestStripVisual,
} from "./family-planning-charts";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { memberName, useBM } from "~/lib/bm/provider";
import { wifeTitle } from "~/lib/bm/titles";
import { dataKey } from "~/lib/bm/query";
import { METHODS } from "~/lib/bm/contraception";
import { R } from "~/lib/bm/routes";
import { useBabyNames } from "~/lib/bm/baby-names";
import {
  type FamilyData,
  STATUS_LABEL,
  call,
  dayIso,
  useFamily,
} from "~/lib/bm/family";
import type { Json, Tables } from "~/lib/bm-database";
import { validPhotoPath } from "~/lib/bm/photos";
import { useTheme } from "~/theming/ThemeProvider";

type Tab = "period" | "contraception" | "pregnancy" | "names";
const TABS: { key: Tab; label: string }[] = [
  { key: "period", label: "Period" },
  { key: "contraception", label: "Contraception" },
  { key: "pregnancy", label: "Pregnancy" },
  { key: "names", label: "Baby names" },
];
const isTab = (v: unknown): v is Tab => TABS.some((t) => t.key === v);

const FLOW_OPTIONS = ["none", "spotting", "light", "medium", "heavy"] as const;
const SYMPTOM_OPTIONS = [
  "cramps",
  "back_pain",
  "headache",
  "bloating",
  "tender_breasts",
  "fatigue",
  "mood_swings",
  "cravings",
  "acne",
  "nausea",
] as const;
const MUCUS_OPTIONS = ["none", "dry", "sticky", "creamy", "egg_white"] as const;
const SIGN_OPTIONS = ["mittelschmerz", "libido_up", "tender_breasts", "spotting"] as const;
const PAIN_OPTIONS = ["none", ...Array.from({ length: 11 }, (_, i) => String(i))];

/**
 * /family-planning — Us → Family planning, both partners see and interact with the same dashboard.
 * `?tab=names` opens Baby names; `&name=<id>` opens that name too (Inbox, Diary).
 */
export function FamilyPlanningScreen() {
  const params = useLocalSearchParams<{ tab?: string; name?: string }>();
  const [tab, setTab] = useState<Tab>(() => (isTab(params.tab) ? params.tab : "period"));
  useEffect(() => {
    if (isTab(params.tab)) setTab(params.tab);
  }, [params.tab]);

  const fam = useFamily(tab !== "names");
  const namesBoard = useBabyNames(tab !== "names");

  const matchesCount = useMemo(
    () => (namesBoard.data?.names ?? []).filter((n) => !!n.match).length,
    [namesBoard.data],
  );
  const decidedCount = useMemo(() => {
    const d = namesBoard.data?.decided;
    return (d?.girl ? 1 : 0) + (d?.boy ? 1 : 0);
  }, [namesBoard.data]);

  const famData = fam.data;
  const activePreg = famData?.pregnancies.find((p) => p.status !== "ended");
  const pregWeek = activePreg
    ? Math.max(
        1,
        Math.floor(
          (Date.now() - new Date(activePreg.last_period + "T12:00:00").getTime()) / (7 * 864e5),
        ) + 1,
      )
    : 0;

  if (tab === "names") {
    return (
      <Page>
        <Heading title="Baby names" />
        <BabyNamesTab focus={params.name} onFocused={() => router.setParams({ name: undefined })} />
      </Page>
    );
  }

  return (
    <Page>
      <Heading eyebrow="Us" title="Family planning" subtitle="Our home, our people, our future." />
      <WidgetDeck id="family-overview" title="Family overview" widgets={[
        {id:"family-life",title:"Our family life",content:<LifeDetails mode="family" />},
        {id:"family-navigation",title:"Family planning navigation",fixed:true,content:<HubGrid
        tab={tab}
        fam={famData}
        pregWeek={pregWeek}
        matchesCount={matchesCount}
        decidedCount={decidedCount}
        onPick={(next) => {
          if (next === "names") {
            router.push(R.babyNames);
            return;
          }
          setTab(next);
          router.setParams({ tab: next, name: undefined });
        }}
      />}
      ]}/>

      {!famData ? (
        <Loading
          error={fam.error ? (fam.error as Error).message : ""}
          onRetry={async () => {
            await fam.refetch();
          }}
        />
      ) : tab === "period" ? (
        <PeriodTab data={famData} reload={fam.reload} />
      ) : tab === "contraception" ? (
        <ContraceptionTab data={famData} reload={fam.reload} />
      ) : (
        <PregnancyTab data={famData} reload={fam.reload} />
      )}
    </Page>
  );
}

/* ───────────────────────────── Interactive 2×2 Hub ───────────────────────────── */

function HubGrid({
  tab,
  fam,
  pregWeek,
  matchesCount,
  decidedCount,
  onPick,
}: {
  tab: Tab;
  fam: FamilyData | undefined;
  pregWeek: number;
  matchesCount: number;
  decidedCount: number;
  onPick: (next: Tab) => void;
}) {
  const activeMethods = (fam?.methods ?? []).filter((m) => m.status === "active").length;
  const cycleBadge = fam
    ? fam.status.cycleDay
      ? `Day ${fam.status.cycleDay}`
      : fam.status.hasHistory
        ? STATUS_LABEL[fam.status.status]
        : "Start logging"
    : "Loading…";
  const cycleSub = fam
    ? fam.status.status === "fertile_window"
      ? "Fertile window active"
      : fam.status.status === "ovulation_day"
        ? "Ovulation day"
        : fam.status.predictedStart
          ? "Next ~" + formatDay(fam.status.predictedStart)
          : "Tap to log & inspect"
    : "Cycle wheel & calendar";

  const contraBadge = fam
    ? activeMethods
      ? `${activeMethods} active`
      : "No active card"
    : "Loading…";
  const contraSub = fam?.adherence[0]
    ? `Latest log: ${formatDay(fam.adherence[0].day)}`
    : "Shared plan & methods";

  const pregBadge = fam
    ? pregWeek
      ? `Week ${pregWeek}/40`
      : fam.trying
        ? "Trying mode on"
        : `${fam.tests.length} logged`
    : "Loading…";
  const pregSub = fam
    ? pregWeek
      ? "Tracking progress"
      : fam.tests[0]
        ? `Last test: ${testResult(fam.tests[0].result)}`
        : "Trying mode & tests"
    : "Tests & milestones";

  const namesBadge = decidedCount
    ? `${decidedCount} decided`
    : matchesCount
      ? `${matchesCount} matched`
      : "10,000 names";

  const tiles: {
    key: Tab;
    title: string;
    icon: IconName;
    badge: string;
    sub: string;
    accent: "primary" | "success" | "gold" | "ribbon";
  }[] = [
    {
      key: "period",
      title: "Cycle & period",
      icon: "Droplet",
      badge: cycleBadge,
      sub: cycleSub,
      accent: "primary",
    },
    {
      key: "contraception",
      title: "Contraception",
      icon: "ShieldCheck",
      badge: contraBadge,
      sub: contraSub,
      accent: "success",
    },
    {
      key: "pregnancy",
      title: "Pregnancy",
      icon: "Baby",
      badge: pregBadge,
      sub: pregSub,
      accent: "gold",
    },
    {
      key: "names",
      title: "Baby names",
      icon: "HeartHandshake",
      badge: namesBadge,
      sub: "Find names you both love",
      accent: "ribbon",
    },
  ];

  const accentBadge = (accent: (typeof tiles)[number]["accent"], active: boolean) => {
    if (active) return "bg-primary/20 text-primary";
    if (accent === "gold") return "bg-tertiary/15 text-tertiary";
    if (accent === "success") return "bg-success/15 text-success";
    if (accent === "ribbon") return "bg-ribbonGirl/15 text-ribbonGirl";
    return "bg-secondary text-secondary-foreground";
  };

  return (
    <View className="flex-row flex-wrap gap-3">
      {tiles.map((t) => {
        const active = tab === t.key;
        return (
          <Pressable
            key={t.key}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${t.title}, ${t.badge}`}
            onPress={() => onPick(t.key)}
            className={
              "w-[46%] grow gap-2.5 rounded-3xl border p-3 active:opacity-85 web:hover:opacity-95 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
              (active ? "border-primary bg-secondary" : "border-border bg-card")
            }
          >
            <View
              className={
                "h-9 w-9 items-center justify-center rounded-full border " +
                (active ? "border-primary bg-primary" : "border-primary/25 bg-secondary")
              }
            >
              <LucideIcon
                name={t.icon}
                className={"h-5 w-5 " + (active ? "text-primary-foreground" : "text-secondary-foreground")}
              />
            </View>
            <View className="gap-0.5">
              <Text className="text-h5">{t.title}</Text>
              <Text numberOfLines={2} className="text-caption text-muted-foreground">
                {t.sub}
              </Text>
            </View>
            <View className={"mt-auto max-w-full self-start rounded-full px-2.5 py-1 " + accentBadge(t.accent, active)}>
              <Text className="text-[11px]">{t.badge}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ───────────────────────────── Period ───────────────────────────── */

function PeriodTab({ data, reload }: { data: FamilyData; reload: () => Promise<void> }) {
  const bm = useBM();
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const canEditCycle = !!wifeId && bm.session?.user.id === wifeId;
  const st = data.status;
  const a = useAction();
  const [open, setOpen] = useState<string | null>(null);
  const today = st.today || dayIso(new Date());
  const herDays = data.days.filter((d) => d.subject_id === wifeId);

  const log = (changes: Record<string, unknown>, message: string) =>
    void a.run(async () => {
      const now = herDays.find((d) => d.day === today);
      const next = { ...changes };
      if (Array.isArray(changes.signs))
        next.signs = [...new Set([...(now?.signs ?? []), ...(changes.signs as string[])])];
      if (changes.period_mark === "started" && now?.flow) delete next.flow;
      await call(supabase.rpc("bm_cycle_log", { day: today, changes: next as Json, source: "family_planning" }));
      await reload();
      a.setMessage(message);
    });

  return (
    <View className="gap-5">
      {st.hasHistory ? <CycleWheel status={st} onInspectToday={() => setOpen(today)} /> : null}

      <Card>
        <Eyebrow>Cycle summary</Eyebrow>
        <Text className="text-h2">{STATUS_LABEL[st.status]}</Text>
        {st.hasHistory && (
          <View className="flex-row flex-wrap gap-2">
            {st.cycleDay !== null && <Meta icon="CalendarDays" text={"Day " + st.cycleDay} />}
            {!!st.predictedStart && (
              <Meta icon="Droplet" text={"Next period ~" + formatDay(st.predictedStart)} />
            )}
            {!!st.fertileFrom && (
              <Meta
                icon="Sparkles"
                tone="gold"
                text={"Fertile " + formatDay(st.fertileFrom) + " – " + formatDay(st.fertileTo)}
              />
            )}
            {!!st.predictedOvulation && (
              <Meta icon="Egg" text={"Ovulation ~" + formatDay(st.predictedOvulation)} />
            )}
          </View>
        )}
        {st.late && (
          <Text className="text-caption text-destructive">
            Period is later than usual. A test answers it — log it under Pregnancy.
          </Text>
        )}
        <Hint>{st.label + (st.irregular ? " Cycles vary, so the window is wider." : "")}</Hint>
      </Card>

      <Section title="Quick log · today">
        {!canEditCycle ? <Hint>{wifeTitle(bm.relationship) + " can log her cycle here."}</Hint> : null}
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="Droplet"
            label="Period started"
            disabled={a.busy || !canEditCycle}
            onPress={() => log({ period_mark: "started", flow: "medium" }, "Logged: period started today.")}
          />
          <SmallButton
            icon="CircleOff"
            label="Period ended"
            disabled={a.busy || !canEditCycle}
            onPress={() => log({ period_mark: "ended", flow: null }, "Logged: period ended today.")}
          />
          <SmallButton
            icon="Egg"
            label="Positive ovulation test"
            disabled={a.busy || !canEditCycle}
            onPress={() => log({ ovulation_test: "positive" }, "Logged: positive ovulation test.")}
          />
          <SmallButton
            icon="Minus"
            label="Negative test"
            disabled={a.busy || !canEditCycle}
            onPress={() => log({ ovulation_test: "negative" }, "Logged: negative ovulation test.")}
          />
          <SmallButton
            icon="Activity"
            label="Ovulation pain"
            disabled={a.busy || !canEditCycle}
            onPress={() => log({ signs: ["mittelschmerz"] }, "Logged: mittelschmerz today.")}
          />
        </View>
        <ErrorBox message={a.error} />
        {!!a.message && <Hint>{a.message}</Hint>}
      </Section>

      <CycleCalendar data={data} days={herDays} onOpen={setOpen} />

      <CycleTrendChart cycles={st.cycles} onSelectStart={setOpen} />

      <Section title="History">
        {st.cycles.length ? (
          <MenuGroup>
            {[...st.cycles].reverse().map((c) => (
              <NavigationRow
                key={c.start}
                icon="Droplet"
                title={formatDay(c.start)}
                subtitle={
                  c.periodDays +
                  " day period" +
                  (c.length ? " · " + c.length + " day cycle" : " · current") +
                  (c.ovulation ? " · ovulated " + formatDay(c.ovulation) : "")
                }
                onPress={() => setOpen(c.start)}
              />
            ))}
          </MenuGroup>
        ) : (
          <Hint>Cycle estimates appear once there’s enough period history.</Hint>
        )}
      </Section>

      <DaySheet day={open} data={data} onClose={() => setOpen(null)} reload={reload} />
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-h4">
        {title}
      </Text>
      {children}
    </View>
  );
}

function CycleCalendar({
  data,
  days,
  onOpen,
}: {
  data: FamilyData;
  days: Tables<"bm_cycle_days">[];
  onOpen: (day: string) => void;
}) {
  const { theme } = useTheme();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [width, setWidth] = useState(0);
  const st = data.status;
  const byDay = new Map(days.map((d) => [d.day, d]));
  const testDays = new Set(data.tests.map((t) => t.day));
  const between = (x: string, from: string, to: string) => !!from && !!to && x >= from && x <= to;
  const start = new Date(month);
  start.setDate(1 - start.getDay());
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const cell = width ? Math.floor(width / 7) : 0;
  const today = st.today || dayIso(new Date());
  const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  const flowOpacity = (flow: string | null) => {
    if (flow === "spotting") return 0.45;
    if (flow === "light") return 0.65;
    if (flow === "medium") return 0.85;
    return 1;
  };

  return (
    <Card>
      <View className="flex-row items-center justify-between gap-2">
        <SmallButton
          icon="ChevronLeft"
          label="Prev"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to current month"
          onPress={() => {
            const now = new Date();
            setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
          }}
        >
          <Text className="text-h4">
            {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </Text>
        </Pressable>
        <SmallButton
          icon="ChevronRight"
          label="Next"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        />
      </View>

      <View className="flex-row">
        {weekdays.map((w) => (
          <View key={w} className="flex-1 items-center pb-1">
            <Text className="text-[11px] text-muted-foreground">{w}</Text>
          </View>
        ))}
      </View>

      <View
        className="flex-row flex-wrap"
        onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}
      >
        {!!cell &&
          cells.map((d) => {
            const key = dayIso(d);
            const rec = byDay.get(key);
            const bleeding = !!rec && (!!rec.flow || rec.period_mark === "started");
            const predicted = !bleeding && key >= today && between(key, st.predictedStart, st.predictedEnd);
            const fertile = between(key, st.fertileFrom, st.fertileTo);
            const ovu = key === st.predictedOvulation || rec?.ovulation_test === "positive";
            const signs = !!rec && (rec.signs.length > 0 || rec.symptoms.length > 0);
            const tested = testDays.has(key) || !!rec?.ovulation_test;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={
                  formatDay(key) +
                  (bleeding ? ", period" : predicted ? ", predicted period" : "") +
                  (fertile ? ", fertile" : "") +
                  (ovu ? ", ovulation" : "") +
                  (signs ? ", signs logged" : "") +
                  (tested ? ", test" : "")
                }
                onPress={() => onOpen(key)}
                style={{ width: cell }}
                className="h-11 items-center justify-center p-0.5"
              >
                {fertile && !bleeding && (
                  <View className="absolute inset-x-0.5 top-1.5 bottom-1.5 rounded-xl bg-tertiary/15" />
                )}
                <View
                  style={
                    bleeding
                      ? { backgroundColor: theme.colors.primary, opacity: flowOpacity(rec?.flow ?? null) }
                      : undefined
                  }
                  className={
                    "h-9 w-9 items-center justify-center rounded-full " +
                    (predicted
                      ? "border border-dashed border-primary"
                      : "") +
                    (ovu ? " border-2 border-tertiary" : "") +
                    (key === today ? " border-2 border-foreground" : "")
                  }
                >
                  <Text
                    className={
                      "text-caption " +
                      (bleeding
                        ? "text-primary-foreground"
                        : d.getMonth() === month.getMonth()
                          ? "text-foreground"
                          : "text-muted-foreground")
                    }
                  >
                    {d.getDate()}
                  </Text>
                </View>
                {(signs || tested || (!!rec && !bleeding)) && (
                  <View className="absolute bottom-0 flex-row gap-0.5">
                    {signs && <View className="h-1.5 w-1.5 rounded-full bg-success" />}
                    {tested && <View className="h-1.5 w-1.5 rounded-sm bg-primary" />}
                    {!signs && !tested && !!rec && !bleeding && (
                      <View className="h-1 w-1 rounded-full bg-tertiary" />
                    )}
                  </View>
                )}
              </Pressable>
            );
          })}
      </View>

      <View className="flex-row flex-wrap gap-2 pt-1">
        <Legend className="bg-primary" label="Period (light → heavy)" />
        <Legend className="border border-dashed border-primary" label="Predicted" />
        <Legend className="bg-tertiary/30" label="Fertile" />
        <Legend className="border-2 border-tertiary" label="Ovulation" />
        <Legend className="bg-success" label="Symptoms/Signs" />
        <Legend className="rounded-sm bg-primary" label="Test" />
      </View>
    </Card>
  );
}

const testResult = (r: string) =>
  r === "faint" ? "Faint line" : r.charAt(0).toUpperCase() + r.slice(1);

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-1">
      <View className={"h-2.5 w-2.5 rounded-full " + className} />
      <Text className="text-[11px] text-muted-foreground">{label}</Text>
    </View>
  );
}

/** Both partners can read the shared cycle day. The person it belongs to can edit it. */
function DaySheet({
  day,
  data,
  onClose,
  reload,
}: {
  day: string | null;
  data: FamilyData;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const bm = useBM();
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const canEditCycle = !!wifeId && uid === wifeId;
  const rec = day ? data.days.find((d) => d.day === day && d.subject_id === wifeId) : undefined;
  const a = useAction();

  const [temp, setTemp] = useState("");
  const [notes, setNotes] = useState("");
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const [editDay, setEditDay] = useState<string | null>(null);
  const editing = canEditCycle && !!day && day === editDay;
  const currentKey = day ? `${day}:${rec?.id ?? "none"}:${rec?.notes ?? ""}:${rec?.temperature ?? ""}` : null;
  if (currentKey !== seenKey) {
    setSeenKey(currentKey);
    setTemp(rec?.temperature != null ? String(rec.temperature) : "");
    setNotes(rec?.notes ?? "");
  }

  const hist = useQuery({
    queryKey: dataKey(uid, rid, "cycleHistory:" + (rec?.id ?? "")),
    enabled: !!rec,
    queryFn: async () =>
      assertResult(
        await supabase
          .from("bm_cycle_day_history")
          .select("*")
          .eq("cycle_day_id", rec!.id)
          .order("changed_at", { ascending: false })
          .limit(20),
      ) ?? [],
  });

  const set = (changes: Record<string, unknown>, message?: string) => {
    if (!day || !editing) return;
    void a.run(async () => {
      await call(supabase.rpc("bm_cycle_log", { day, changes: changes as Json, source: "family_planning" }));
      await reload();
      if (message) a.setMessage(message);
    });
  };

  const toggleArr = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const fields: [string, string][] = rec
    ? ([
        ["Period", rec.period_mark ? (rec.period_mark === "started" ? "Started" : rec.period_mark === "ended" ? "Ended" : "None") : ""],
        ["Flow", rec.flow ? (CYCLE_LABELS[rec.flow] ?? rec.flow) : ""],
        ["Symptoms", rec.symptoms.map((x) => CYCLE_LABELS[x] ?? x).join(", ")],
        ["Pain", rec.pain !== null ? rec.pain + "/10" : ""],
        ["Cervical mucus", rec.mucus ? (CYCLE_LABELS[rec.mucus] ?? rec.mucus) : ""],
        ["Basal temperature", rec.temperature !== null ? rec.temperature + " °C" : ""],
        ["Ovulation test", rec.ovulation_test ? (rec.ovulation_test === "positive" ? "Positive" : "Negative") : ""],
        ["Signs", rec.signs.map((x) => CYCLE_LABELS[x] ?? x).join(", ")],
        ["Notes", rec.notes],
      ] as [string, string][]).filter(([, v]) => !!v)
    : [];

  return (
    <Sheet
      open={!!day}
      onClose={() => {
        setEditDay(null);
        a.clear();
        onClose();
      }}
      eyebrow="Cycle day"
      title={day ? formatDay(day) : ""}
    >
      {!rec ? (
        <Hint>Nothing logged for this day yet.</Hint>
      ) : (
        <View className="gap-2 rounded-2xl border border-border bg-card p-4">
          {fields.map(([k, v]) => (
            <View key={k} className="gap-0.5">
              <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">{k}</Text>
              <Text className="text-body">{v}</Text>
            </View>
          ))}
        </View>
      )}
      {!!rec?.test_photo && validPhotoPath(rec.test_photo, rid) && (
        <View className="gap-1">
          <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">Ovulation test photo</Text>
          <PhotoView path={rec.test_photo} />
        </View>
      )}
      {day ? (
        <View className="gap-2">
          <SmallButton
            icon={editing ? "Check" : "Pencil"}
            label={editing ? "Done editing" : "Edit day"}
            disabled={!canEditCycle || a.busy}
            onPress={() => setEditDay(editing ? null : day)}
          />
          {!canEditCycle ? <Hint>{wifeTitle(bm.relationship) + " can edit this day."}</Hint> : null}
        </View>
      ) : null}
      {editing ? (
        <View className="gap-4">
          <Choice
            label="Flow"
            choices={[...FLOW_OPTIONS]}
            value={rec?.flow ?? "none"}
            onChange={(v) => set({ flow: v === "none" ? null : v })}
            display={(v) => (v === "none" ? "No flow" : (CYCLE_LABELS[v] ?? v))}
          />
          <View className="flex-row flex-wrap gap-2">
            <SmallButton icon="Droplet" label="Mark start" disabled={a.busy} onPress={() => set({ period_mark: "started" })} />
            <SmallButton icon="CircleOff" label="Mark end" disabled={a.busy} onPress={() => set({ period_mark: "ended" })} />
            {!!rec?.period_mark && (
              <SmallButton icon="X" label="Clear mark" disabled={a.busy} onPress={() => set({ period_mark: null })} />
            )}
          </View>

          <View className="gap-2">
            <Text className="text-h6">Symptoms</Text>
            <View className="flex-row flex-wrap gap-2">
              {SYMPTOM_OPTIONS.map((key) => {
                const on = (rec?.symptoms ?? []).includes(key);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    disabled={a.busy}
                    onPress={() => set({ symptoms: toggleArr(rec?.symptoms ?? [], key) })}
                    className={
                      "h-9 flex-row items-center gap-1.5 rounded-full border px-3.5 " +
                      (on ? "border-primary bg-primary" : "border-border bg-card")
                    }
                  >
                    {on && <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />}
                    <Text className={"text-caption " + (on ? "text-primary-foreground" : "text-foreground")}>
                      {CYCLE_LABELS[key] ?? key}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Choice
            label="Pain · 0 none, 10 worst"
            choices={PAIN_OPTIONS}
            value={rec?.pain !== null && rec?.pain !== undefined ? String(rec.pain) : "none"}
            onChange={(v) => set({ pain: v === "none" ? null : Number(v) })}
            display={(v) => (v === "none" ? "Not shared" : v)}
          />

          <Choice
            label="Cervical mucus"
            choices={[...MUCUS_OPTIONS]}
            value={rec?.mucus ?? "none"}
            onChange={(v) => set({ mucus: v === "none" ? null : v })}
            display={(v) => (v === "none" ? "Not shared" : (CYCLE_LABELS[v] ?? v))}
          />

          <Choice
            label="Ovulation test"
            choices={["none", "positive", "negative"]}
            value={rec?.ovulation_test ?? "none"}
            onChange={(v) => set({ ovulation_test: v === "none" ? null : v })}
            display={(v) => (v === "none" ? "Not shared" : v === "positive" ? "Positive" : "Negative")}
          />

          <View className="gap-2">
            <Text className="text-h6">Fertility signs</Text>
            <View className="flex-row flex-wrap gap-2">
              {SIGN_OPTIONS.map((key) => {
                const on = (rec?.signs ?? []).includes(key);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    disabled={a.busy}
                    onPress={() => set({ signs: toggleArr(rec?.signs ?? [], key) })}
                    className={
                      "h-9 flex-row items-center gap-1.5 rounded-full border px-3.5 " +
                      (on ? "border-tertiary bg-tertiary" : "border-border bg-card")
                    }
                  >
                    {on && <LucideIcon name="Check" className="h-3.5 w-3.5 text-tertiary-foreground" />}
                    <Text className={"text-caption " + (on ? "text-tertiary-foreground" : "text-foreground")}>
                      {CYCLE_LABELS[key] ?? key}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Field
            label="Basal temperature (°C)"
            value={temp}
            onChange={(v) => setTemp(v.replace(/[^0-9.,]/g, "").slice(0, 5))}
            keyboard="numeric"
            maxLength={5}
            placeholder="36.6"
          />
          <Field
            label="Day notes"
            value={notes}
            onChange={setNotes}
            multiline
            maxLength={1000}
            placeholder="How she feels, energy, or notes for today…"
          />
          <Action
            icon="Check"
            label={a.busy ? "Saving…" : "Save temp & notes"}
            disabled={a.busy}
            onPress={() => {
              const cleaned = temp.trim().replace(",", ".");
              if (cleaned && !Number.isFinite(Number(cleaned))) {
                a.setMessage("");
                return;
              }
              set(
                {
                  temperature: cleaned ? Number(cleaned) : null,
                  notes: notes.trim(),
                },
                "Saved day details.",
              );
            }}
          />
          <ErrorBox message={a.error} />
          {!!a.message && <Hint>{a.message}</Hint>}
        </View>
      ) : null}
      {!!rec && (hist.data?.length ?? 0) > 0 && (
        <View className="gap-1 pt-2">
          <Text className="text-caption uppercase tracking-[1.2px] text-tertiary">Edit history</Text>
          {hist.data!.map((h) => (
            <Text key={h.id} className="text-caption text-muted-foreground">
              {formatWhen(h.changed_at) + " · " + memberName(bm.relationship, h.changed_by)}
            </Text>
          ))}
        </View>
      )}
    </Sheet>
  );
}

/* ───────────────────────────── Contraception ───────────────────────────── */

const METHOD_LABEL = (k: string) => METHODS.find((m) => m.key === k)?.label ?? k;

function ContraceptionTab({ data, reload }: { data: FamilyData; reload: () => Promise<void> }) {
  const bm = useBM();
  const me = bm.session?.user.id;
  const a = useAction();
  const [edit, setEdit] = useState<Tables<"bm_contraception_methods"> | "new" | null>(null);
  const today = dayIso(new Date());
  const logged = (id: string) => data.adherence.find((x) => x.method_id === id && x.day === today);

  const logAdherence = (
    methodId: string,
    day: string,
    status: "on_time" | "late" | "missed" | "backup_used",
  ) =>
    void a.run(async () => {
      await call(
        supabase.rpc("bm_contraception_log", {
          method_id: methodId,
          day,
          status,
        }),
      );
      await reload();
    });

  return (
    <View className="gap-5">
      <MenuGroup>
        <NavigationRow
          icon="ShieldCheck"
          title="Our agreed plan"
          subtitle="Propose and review your shared contraception plan together"
          onPress={() => router.push(R.contraception)}
        />
      </MenuGroup>

      <Section title="Method cards">
        {data.methods.length ? (
          data.methods.map((m) => {
            const mine = m.owner_id === me;
            const done = logged(m.id);
            const daysUntilDue = m.next_due
              ? Math.round(
                  (new Date(m.next_due + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) /
                    864e5,
                )
              : null;
            return (
              <Card key={m.id}>
                <View className="flex-row items-start gap-3">
                  <View className="flex-1 gap-0.5">
                    <Text className="text-h5">{METHOD_LABEL(m.method)}</Text>
                    <Text className="text-caption text-muted-foreground">
                      {(mine ? "Yours" : memberName(bm.relationship, m.owner_id) + "’s") +
                        " · " +
                        (m.status === "active" ? "In use" : m.status === "proposed" ? "Proposed" : "Stopped")}
                    </Text>
                  </View>
                  <SmallButton icon="Pencil" label="Edit" disabled={!mine} onPress={() => setEdit(m)} />
                </View>

                <View className="flex-row flex-wrap gap-2">
                  {!!m.pill_time && <Meta icon="Clock" text={"Daily at " + m.pill_time} />}
                  {!!m.next_due && (
                    <Meta
                      icon="CalendarClock"
                      tone={daysUntilDue !== null && daysUntilDue <= 3 ? "gold" : undefined}
                      text={
                        daysUntilDue === 0
                          ? "Due today"
                          : daysUntilDue !== null && daysUntilDue > 0
                            ? `Due in ${daysUntilDue}d (${formatDay(m.next_due)})`
                            : "Next due " + formatDay(m.next_due)
                      }
                    />
                  )}
                  {!!m.interval_days && <Meta icon="Repeat" text={"Every " + m.interval_days + " days"} />}
                </View>

                {!!m.notes && <Text className="text-body leading-6 text-muted-foreground">{m.notes}</Text>}

                {m.status === "active" && (
                  <View className="gap-2">
                    <Text className="text-caption text-muted-foreground">
                      {done ? "Today: " + done.status.replace(/_/g, " ") : "Quick log · today:"}
                    </Text>
                    <View className="flex-row flex-wrap gap-2">
                      {(
                        [
                          ["on_time", "On time", "Check"],
                          ["late", "Late", "Clock"],
                          ["missed", "Missed", "X"],
                          ["backup_used", "Backup used", "Shield"],
                        ] as const
                      ).map(([k, label, icon]) => (
                        <SmallButton
                          key={k}
                          icon={icon}
                          label={label}
                          disabled={a.busy || !mine}
                          onPress={() => logAdherence(m.id, today, k)}
                        />
                      ))}
                    </View>
                  </View>
                )}
                {!mine ? <Hint>Only the owner can edit or log this method.</Hint> : null}
              </Card>
            );
          })
        ) : (
          <Hint>No method cards yet. Add one — a pill time or due date sets your reminder.</Hint>
        )}
        <ErrorBox message={a.error} />
        <Action icon="Plus" label="Add method card" onPress={() => setEdit("new")} />
        <Hint>These are your shared notes. The app gives no medical advice.</Hint>
      </Section>

      <MethodSheet
        method={edit === "new" ? null : edit}
        open={!!edit}
        onClose={() => setEdit(null)}
        reload={reload}
      />
    </View>
  );
}

function MethodSheet({
  method,
  open,
  onClose,
  reload,
}: {
  method: Tables<"bm_contraception_methods"> | null;
  open: boolean;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const a = useAction();
  const [key, setKey] = useState(method?.method ?? "combined_pill");
  const [status, setStatus] = useState(method?.status ?? "active");
  const [pill, setPill] = useState(method?.pill_time ?? "");
  const [due, setDue] = useState(method?.next_due ?? "");
  const [every, setEvery] = useState(method?.interval_days ? String(method.interval_days) : "");
  const [notes, setNotes] = useState(method?.notes ?? "");
  const [seen, setSeen] = useState<string | null>(null);
  const id = open ? (method?.id ?? "new") : null;
  if (id !== seen) {
    setSeen(id);
    setKey(method?.method ?? "combined_pill");
    setStatus(method?.status ?? "active");
    setPill(method?.pill_time ?? "");
    setDue(method?.next_due ?? "");
    setEvery(method?.interval_days ? String(method.interval_days) : "");
    setNotes(method?.notes ?? "");
  }
  return (
    <Sheet open={open} onClose={onClose} eyebrow="Contraception" title={method ? "Edit method" : "Add method"}>
      <Choice label="Method" choices={METHODS.map((m) => m.key)} value={key} onChange={setKey} display={METHOD_LABEL} />
      <Choice
        label="Status"
        choices={["active", "proposed", "stopped"]}
        value={status}
        onChange={setStatus}
        display={(v) => ({ active: "In use", proposed: "Proposed", stopped: "Stopped" })[v] ?? v}
      />
      <Field label="Daily time (HH:MM) · optional" value={pill} onChange={setPill} maxLength={5} placeholder="21:00" />
      <Field label="Next due (YYYY-MM-DD) · optional" value={due} onChange={setDue} maxLength={10} placeholder="2026-11-20" />
      <Field
        label="Repeats every (days) · optional"
        value={every}
        onChange={(v) => setEvery(v.replace(/\D/g, ""))}
        keyboard="numeric"
        maxLength={4}
      />
      <Field label="Notes · optional" value={notes} onChange={setNotes} multiline maxLength={1000} />
      <ErrorBox message={a.error} />
      <Action
        icon="Check"
        label={a.busy ? "Saving…" : "Save"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            if (pill && !/^([01]\d|2[0-3]):[0-5]\d$/.test(pill)) throw new Error("Write the time like 21:00.");
            if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error("Write the date like 2026-11-20.");
            await call(
              supabase.rpc("bm_contraception_method_save", {
                method_id: (method?.id ?? null) as string,
                method: key,
                status,
                pill_time: pill || undefined,
                next_due: due || undefined,
                interval_days: every ? Number(every) : undefined,
                notes: notes.trim(),
              }),
            );
            await reload();
            onClose();
          })
        }
      />
    </Sheet>
  );
}

/* ───────────────────────────── Pregnancy ───────────────────────────── */

function PregnancyTab({ data, reload }: { data: FamilyData; reload: () => Promise<void> }) {
  const bm = useBM();
  const a = useAction();
  const t = useAction();
  const [lastPeriod, setLastPeriod] = useState(data.status.lastStart || "");
  const [offer, setOffer] = useState<string | null>(null);
  const [openTest, setOpenTest] = useState<Tables<"bm_pregnancy_tests"> | null>(null);
  const [openPast, setOpenPast] = useState<Tables<"bm_pregnancies"> | null>(null);
  const tracking = data.pregnancies.find((p) => p.status !== "ended");
  const today = dayIso(new Date());
  const week = tracking
    ? Math.max(1, Math.floor((Date.now() - new Date(tracking.last_period + "T12:00:00").getTime()) / (7 * 864e5)) + 1)
    : 0;
  const logTest = (result: string) =>
    void t.run(async () => {
      const row = await call(supabase.rpc("bm_pregnancy_test_log", { day: today, result }));
      await reload();
      if (result !== "negative" && !tracking && row) setOffer((row as { id: string }).id);
      t.setMessage(result === "negative" ? "Logged: negative." : "Logged: " + result + ".");
    });
  return (
    <View className="gap-5">
      <MenuGroup>
        <NavigationRow
          icon="Baby"
          title="Get Pregnant"
          subtitle="Private choices — shared only when you both say yes"
          onPress={() => router.push(R.getPregnant)}
        />
      </MenuGroup>

      <Card>
        <View className="flex-row items-center gap-3">
          <View className="flex-1 gap-0.5">
            <Text className="text-h5">Trying mode</Text>
            <Text className="text-caption text-muted-foreground">
              {data.trying
                ? "On — fertile days are highlighted for you both."
                : "Opens once you’ve both said yes in Get Pregnant."}
            </Text>
          </View>
          <Toggle
            value={data.trying}
            label="Trying mode"
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await call(supabase.rpc("bm_trying_set", { active: !data.trying }));
                await reload();
              })
            }
          />
        </View>
        <ErrorBox message={a.error} />
      </Card>

      <Section title="Tests">
        <View className="flex-row flex-wrap gap-2">
          <SmallButton icon="Minus" label="Negative today" disabled={t.busy} onPress={() => logTest("negative")} />
          <SmallButton icon="Plus" label="Positive today" disabled={t.busy} onPress={() => logTest("positive")} />
          <SmallButton icon="CircleDashed" label="Faint today" disabled={t.busy} onPress={() => logTest("faint")} />
        </View>
        <ErrorBox message={t.error} />
        {!!t.message && <Hint>{t.message}</Hint>}
        {!!offer && (
          <Card glow>
            <Text className="text-h4">Start pregnancy tracking?</Text>
            <Hint>Only if you want to — nothing starts on its own.</Hint>
            <Field
              label="First day of the last period (YYYY-MM-DD)"
              value={lastPeriod}
              onChange={setLastPeriod}
              maxLength={10}
            />
            <Action
              icon="Heart"
              label={t.busy ? "Starting…" : "Start tracking"}
              disabled={t.busy}
              onPress={() =>
                void t.run(async () => {
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastPeriod)) throw new Error("Write the date like 2026-09-30.");
                  await call(supabase.rpc("bm_pregnancy_start", { test_id: offer, last_period: lastPeriod }));
                  setOffer(null);
                  await reload();
                })
              }
            />
            <Action secondary label="Not now" onPress={() => setOffer(null)} />
          </Card>
        )}
        {data.tests.length > 0 && (
          <MenuGroup>
            {data.tests.slice(0, 8).map((x, i) => (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityLabel={"Test on " + formatDay(x.day) + ", " + testResult(x.result)}
                onPress={() => setOpenTest(x)}
                className={
                  "flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted" +
                  (i ? " border-t border-border" : "")
                }
              >
                <TestStripVisual result={x.result} />
                <Text className="flex-1 text-h6">{formatDay(x.day)}</Text>
                <Text className="text-caption text-muted-foreground">{testResult(x.result)}</Text>
                <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
              </Pressable>
            ))}
          </MenuGroup>
        )}
      </Section>

      {!!tracking && (
        <Tracking
          p={tracking}
          week={week}
          items={data.items.filter((i) => i.pregnancy_id === tracking.id)}
          reload={reload}
        />
      )}

      {data.pregnancies.some((p) => p.status === "ended") && (
        <Section title="Earlier tracking">
          <MenuGroup>
            {data.pregnancies
              .filter((p) => p.status === "ended")
              .map((p, i) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityLabel={"Tracking from " + formatDay(p.last_period)}
                  onPress={() => setOpenPast(p)}
                  className={
                    "flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted" +
                    (i ? " border-t border-border" : "")
                  }
                >
                  <View className="flex-1">
                    <Text className="text-h6">{"From " + formatDay(p.last_period)}</Text>
                    <Text className="text-caption text-muted-foreground">
                      {"Due " + formatDay(p.due_date) + " · ended"}
                    </Text>
                  </View>
                  <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
                </Pressable>
              ))}
          </MenuGroup>
        </Section>
      )}

      <Hint>Shared between the two of you and no one else. Your notes, not medical advice.</Hint>

      <Sheet
        open={!!openTest}
        onClose={() => setOpenTest(null)}
        eyebrow="Pregnancy test"
        title={openTest ? formatDay(openTest.day) : ""}
      >
        {!!openTest && (
          <View className="gap-3">
            <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-4">
              <TestStripVisual result={openTest.result} />
              <View className="flex-1">
                <Text className="text-h5">{testResult(openTest.result)}</Text>
                <Text className="text-caption text-muted-foreground">
                  {"Logged by " + memberName(bm.relationship, openTest.logged_by)}
                </Text>
              </View>
            </View>
            <Meta icon="Clock" text={"Logged " + formatWhen(openTest.created_at)} />
            {openTest.result !== "negative" && !tracking && (
              <Action
                label="Start pregnancy tracking"
                onPress={() => {
                  setOffer(openTest.id);
                  setOpenTest(null);
                }}
              />
            )}
            <Action secondary label="Close" onPress={() => setOpenTest(null)} />
          </View>
        )}
      </Sheet>

      <Sheet
        open={!!openPast}
        onClose={() => setOpenPast(null)}
        eyebrow="Earlier tracking"
        title={openPast ? "From " + formatDay(openPast.last_period) : ""}
      >
        {!!openPast && (
          <View className="gap-3">
            <Meta icon="CalendarHeart" text={"Due " + formatDay(openPast.due_date) + " · ended"} />
            {data.items.filter((i) => i.pregnancy_id === openPast.id).length ? (
              <MenuGroup>
                {data.items
                  .filter((i) => i.pregnancy_id === openPast.id)
                  .map((i, n) => (
                    <View key={i.id} className={"gap-0.5 px-4 py-3" + (n ? " border-t border-border" : "")}>
                      <Text className="text-h6">{(i.week ? "Week " + i.week + " · " : "") + (i.label || i.kind)}</Text>
                      {!!i.body && <Text className="text-caption text-muted-foreground">{i.body}</Text>}
                      {!!i.done_at && <Text className="text-caption text-success">{"Done " + formatWhen(i.done_at)}</Text>}
                    </View>
                  ))}
              </MenuGroup>
            ) : (
              <Hint>No notes or appointments were kept for this one.</Hint>
            )}
            <Action secondary label="Close" onPress={() => setOpenPast(null)} />
          </View>
        )}
      </Sheet>
    </View>
  );
}

function Tracking({
  p,
  week,
  items,
  reload,
}: {
  p: Tables<"bm_pregnancies">;
  week: number;
  items: Tables<"bm_pregnancy_items">[];
  reload: () => Promise<void>;
}) {
  const a = useAction();
  const [kind, setKind] = useState("week_note");
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");
  const [due, setDue] = useState(p.due_date);

  return (
    <Section title={"Pregnancy · Week " + week}>
      <PregnancyArc week={week} dueDate={p.due_date} status={p.status} />

      <Card>
        <View className="flex-row flex-wrap gap-2">
          <Meta icon="CalendarHeart" text={"Due " + formatDay(p.due_date)} />
          <Meta icon="Flag" text={p.status === "paused" ? "Paused" : "Tracking"} />
        </View>
        <Field label="Due date (YYYY-MM-DD)" value={due} onChange={setDue} maxLength={10} />
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="Check"
            label="Save due date"
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await call(supabase.rpc("bm_pregnancy_update", { pregnancy_id: p.id, due_date: due }));
                await reload();
              })
            }
          />
          <SmallButton
            icon={p.status === "paused" ? "Play" : "Pause"}
            label={p.status === "paused" ? "Resume" : "Pause"}
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await call(
                  supabase.rpc("bm_pregnancy_update", {
                    pregnancy_id: p.id,
                    status: p.status === "paused" ? "active" : "paused",
                  }),
                );
                await reload();
              })
            }
          />
          <SmallButton
            icon="Square"
            label="End tracking"
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await call(supabase.rpc("bm_pregnancy_update", { pregnancy_id: p.id, status: "ended" }));
                await reload();
              })
            }
          />
        </View>
      </Card>

      {items.map((i) => {
        const done = !!i.done_at;
        return (
          <Pressable
            key={i.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done }}
            accessibilityLabel={(i.label || "Item") + (done ? ", done" : ", tap to mark done")}
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await call(
                  supabase.rpc("bm_pregnancy_item_save", {
                    item_id: i.id,
                    pregnancy_id: p.id,
                    kind: i.kind,
                    week: i.week ?? undefined,
                    label: i.label,
                    body: i.body,
                    done: !done,
                  }),
                );
                await reload();
              })
            }
            className="flex-row items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3 active:bg-muted web:hover:bg-muted"
          >
            <View
              className={
                "mt-0.5 h-6 w-6 items-center justify-center rounded-full border " +
                (done ? "border-success bg-success" : "border-border bg-background")
              }
            >
              {done ? (
                <LucideIcon name="Check" className="h-3.5 w-3.5 text-success-foreground" />
              ) : (
                <LucideIcon
                  name={i.kind === "week_note" ? "NotebookPen" : i.kind === "appointment" ? "Stethoscope" : "ListChecks"}
                  className="h-3.5 w-3.5 text-tertiary"
                />
              )}
            </View>
            <View className="flex-1 gap-0.5">
              <Text className={"text-h6 " + (done ? "line-through text-muted-foreground" : "text-foreground")}>
                {(i.week ? "Week " + i.week + " · " : "") + (i.label || "Note")}
              </Text>
              {!!i.body && <Text className="text-caption leading-5 text-muted-foreground">{i.body}</Text>}
              {!!i.done_at && <Text className="text-[11px] text-success">{"Done " + formatWhen(i.done_at)}</Text>}
            </View>
          </Pressable>
        );
      })}

      <Card>
        <Choice
          label="Add"
          choices={["week_note", "appointment", "milestone"]}
          value={kind}
          onChange={setKind}
          display={(v) => ({ week_note: "Week note", appointment: "Appointment", milestone: "Checklist item" })[v] ?? v}
        />
        <Field label="Title" value={label} onChange={setLabel} maxLength={200} />
        <Field label="Notes · optional" value={body} onChange={setBody} multiline maxLength={4000} />
        <ErrorBox message={a.error} />
        <Action
          icon="Plus"
          label={a.busy ? "Adding…" : "Add it"}
          disabled={a.busy || !label.trim()}
          onPress={() =>
            void a.run(async () => {
              await call(
                supabase.rpc("bm_pregnancy_item_save", {
                  item_id: null as unknown as string,
                  pregnancy_id: p.id,
                  kind,
                  week,
                  label: label.trim(),
                  body: body.trim(),
                }),
              );
              setLabel("");
              setBody("");
              await reload();
            })
          }
        />
      </Card>
    </Section>
  );
}
