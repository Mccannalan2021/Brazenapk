import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  ErrorBox,
  Glow,
  Heading,
  Hint,
  Loading,
  Section,
  Sheet,
  Text,
  useAction,
  BackBar,
  Meta,
  formatDay,
} from "./ui";
import { PhotoView } from "./photo";
import { DiaryEntryV2 } from "./diary-entry";
import LucideIcon from "~/lib/icons/LucideIcon";
import { memberName, useBM } from "~/lib/bm/provider";
import { useData } from "~/lib/bm/data";
import { validPhotoPath } from "~/lib/bm/photos";
import { calendarData, dayKey } from "~/lib/bm/calendar";
import { useDesire } from "~/lib/bm/desire";
import { parseFreeUse, parseNoSex, parseSwitchStats, parseSwitchHistory } from "~/lib/bm/free-use";
import { calendarSwitchIntervals, switchDayStats, formatSwitchDuration } from "~/lib/bm/switch-stats";

/** The intimate details, tucked behind "More details" so the form stays short. */
const DETAIL_FIELDS: {
  key: "positions" | "toys" | "acts" | "orgasm" | "liked" | "disliked";
  label: string;
  placeholder: string;
}[] = [
  { key: "positions", label: "Positions", placeholder: "Your own notes" },
  { key: "toys", label: "Toys used", placeholder: "What you used, if any" },
  { key: "acts", label: "Acts & experiences", placeholder: "What you tried together" },
  { key: "orgasm", label: "Orgasm notes", placeholder: "Anything you want to remember" },
  { key: "liked", label: "Things I liked", placeholder: "What felt good for you" },
  { key: "disliked", label: "Things I didn’t like", placeholder: "What you’d change or avoid" },
];
/** Sunday-first, matching the grid. Two-letter forms are used only when a column is very narrow. */
const WEEKDAYS = [
  { short: "Sun", tiny: "Su", long: "Sunday" },
  { short: "Mon", tiny: "Mo", long: "Monday" },
  { short: "Tue", tiny: "Tu", long: "Tuesday" },
  { short: "Wed", tiny: "We", long: "Wednesday" },
  { short: "Thu", tiny: "Th", long: "Thursday" },
  { short: "Fri", tiny: "Fr", long: "Friday" },
  { short: "Sat", tiny: "Sa", long: "Saturday" },
];

/**
 * One person's own entry for one day: create or edit. Mount it only while it's visible (and key it
 * by date) so it always starts from the latest saved entry.
 */
export function CalendarEntryForm(props: { date: string; onSaved: (message: string) => void }) {
  // What Is It?, multi-select period and ovulation, one save (contract B5).
  return <DiaryEntryV2 {...props} />;
}

const INTRO = "Little moments, honest check-ins, and both sides of the story.";

/**
 * The shared calendar. With `header` (inside the Diary) the header renders first in the list and
 * the screen's own big title gives way to its one-line intro.
 */
export function CalendarScreen({ header }: { header?: React.ReactNode } = {}) {
  const bm = useBM(),
    pull = useAction();
  const rec = useData("records");
  const desire = useDesire();
  const { reload: reloadDesire } = desire;
  const [switchNow, setSwitchNow] = useState(Date.now);
  const today = dayKey(new Date());
  const [selected, setSelected] = useState(today),
    [month, setMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [gridWidth, setGridWidth] = useState(0);
  const { refresh } = bm;
  const rid = bm.relationship?.relationship_id ?? "";
  const answers = (bm.relationship?.role === "wife" ? desire.mine : desire.theirs)?.answers;
  const switchStats = bm.relationship?.partner_joined && desire.ready && !desire.error && !desire.unavailable
    ? parseSwitchStats(answers, rid) : null;
  const freeOn = parseFreeUse(answers, rid).on;
  const noSexOn = parseNoSex(answers, rid).on;
  const switchIntervals = switchStats
    ? calendarSwitchIntervals(parseSwitchHistory(answers, rid), switchStats, freeOn, noSexOn, switchNow)
    : [];
  const selectedSwitch = switchDayStats(switchIntervals, new Date(selected + "T12:00:00"));
  useFocusEffect(
    useCallback(() => {
      void refresh();
      void reloadDesire();
      setSwitchNow(Date.now());
    }, [refresh, reloadDesire]),
  );
  useEffect(() => {
    if (!switchStats || !(freeOn || noSexOn)) return;
    const timer = setInterval(() => setSwitchNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [!!switchStats, freeOn, noSexOn]);
  const entries = rec.notes
    .filter((n) => calendarData(n.body)?.date === selected)
    .sort((x, y) => x.created_at.localeCompare(y.created_at));
  const marked = new Set(
    rec.notes.flatMap((n) => {
      const x = calendarData(n.body);
      return x ? [x.date] : [];
    }),
  );
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  start.setDate(start.getDate() - start.getDay());
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const own = entries.find((n) => n.author_id === bm.session?.user.id);
  // Whole-pixel columns: header and days share one width so all seven always fit and line up
  // (percentages can round past the row on some phones and push a column onto the next line).
  const cell = gridWidth ? Math.floor(gridWidth / 7) : 0;
  const column = cell ? { width: cell } : styles.day;
  const rowWidth = cell ? { width: cell * 7, alignSelf: "center" as const } : undefined;
  // "?add=today" (Diary deep links, or an old "/calendar?add=today" link) opens today's entry.
  const params = useLocalSearchParams<{ add?: string }>();
  const opened = useRef(false);
  useEffect(() => {
    if (params.add && !opened.current) {
      opened.current = true;
      setSelected(today);
      setOpen(true);
    }
  }, [params.add, today]);
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList
        data={rec.ready ? entries : []}
        keyExtractor={(n) => n.id}
        refreshing={pull.busy}
        onRefresh={() => void pull.run(async () => {
          await Promise.all([bm.refresh(), reloadDesire()]);
          setSwitchNow(Date.now());
        })}
        contentContainerClassName="px-5 pt-6 pb-12 gap-4 w-full max-w-2xl self-center"
        ListHeaderComponent={
          <View className="gap-4">
            {header ?? <Heading title="Our shared calendar" subtitle={INTRO} />}
            {!!header && <Hint>{INTRO}</Hint>}
            {/* No dots and no "blank page" until the days have arrived. */}
            {!rec.ready ? (
              <Loading error={rec.error} onRetry={rec.retry} rows={2} />
            ) : (
            <>
            <Card>
              <View className="flex-row items-center justify-between">
                <MonthButton
                  icon="ChevronLeft"
                  label="Previous month"
                  onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                />
                <Text accessibilityRole="header" className="flex-1 text-h3 text-center">
                  {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                </Text>
                <MonthButton
                  icon="ChevronRight"
                  label="Next month"
                  onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                />
              </View>
              <View onLayout={(e) => setGridWidth(Math.floor(e.nativeEvent.layout.width))}>
                <View className="flex-row" style={rowWidth}>
                  {WEEKDAYS.map((d, i) => (
                    <View
                      key={"weekday-" + i}
                      style={column}
                      className="items-center justify-center py-1"
                      accessible
                      accessibilityLabel={d.long}
                    >
                      <Text
                        className="text-center text-caption text-muted-foreground"
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.7}
                        maxFontSizeMultiplier={1.3}
                      >
                        {cell && cell < 30 ? d.tiny : d.short}
                      </Text>
                    </View>
                  ))}
                </View>
                <View className="flex-row flex-wrap" style={rowWidth}>
                  {days.map((d) => {
                    const key = dayKey(d),
                      active = key === selected;
                    const switchDay = switchDayStats(switchIntervals, d);
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityLabel={
                          d.toLocaleDateString(undefined, {
                            weekday: "long",
                            month: "long",
                            day: "numeric",
                            year: "numeric",
                          }) + (marked.has(key) ? ", has entries" : "") + (switchDay.freeMs > 0 ? ", Free use recorded" : "") + (switchDay.noSexMs > 0 ? ", NO SEX recorded" : "")
                        }
                        accessibilityState={{ selected: active }}
                        onPress={() => setSelected(key)}
                        className={
                          "min-h-12 items-center justify-center rounded-xl web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                          (active
                            ? "bg-primary"
                            : key === today
                              ? "border border-primary/50"
                              : "active:bg-muted web:hover:bg-muted")
                        }
                        style={column}
                      >
                        <Text
                          maxFontSizeMultiplier={1.3}
                          className={
                            active
                              ? "text-body text-primary-foreground"
                              : d.getMonth() === month.getMonth()
                                ? "text-body text-foreground"
                                : "text-body text-muted-foreground"
                          }
                        >
                          {d.getDate()}
                        </Text>
                        <View className="flex-row items-center justify-center gap-1">
                          {marked.has(key) && (
                            <View className={active ? "h-1 w-1 rounded-full bg-primary-foreground" : "h-1 w-1 rounded-full bg-primary"} />
                          )}
                          {switchDay.freeMs > 0 && (
                            <View style={{ backgroundColor: "#16a34a", width: 6, height: 6, borderRadius: 3 }} />
                          )}
                          {switchDay.noSexMs > 0 && (
                            <View style={{ backgroundColor: "#dc2626", width: 6, height: 6, borderRadius: 3 }} />
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Hint>A dot means someone wrote about that day.</Hint>
              {!!switchStats && (
                <View className="flex-row flex-wrap items-center gap-3">
                  <View className="flex-row items-center gap-1">
                    <View style={{ backgroundColor: "#16a34a", width: 8, height: 8, borderRadius: 4 }} />
                    <Text className="text-caption text-muted-foreground">Free use</Text>
                  </View>
                  <View className="flex-row items-center gap-1">
                    <View style={{ backgroundColor: "#dc2626", width: 8, height: 8, borderRadius: 4 }} />
                    <Text className="text-caption text-muted-foreground">NO SEX</Text>
                  </View>
                </View>
              )}
            </Card>
            <Section
              title={new Date(selected + "T12:00:00").toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            >
              {!!switchStats && (
                <Card>
                  <Text className="text-h6">Switch statistics for this day</Text>
                  <Text className="text-body">Free use: {formatSwitchDuration(selectedSwitch.freeMs)} ({selectedSwitch.freeCount} intervals)</Text>
                  <Text className="text-body">NO SEX: {formatSwitchDuration(selectedSwitch.noSexMs)} ({selectedSwitch.noSexCount} intervals)</Text>
                  <Hint>Latest 120 completed intervals and current status, shown in your local timezone. Switch status does not record activity or imply consent.</Hint>
                </Card>
              )}
              <Action
                label={own ? "Edit my entry" : "Add my entry"}
                icon={own ? "Pencil" : "Plus"}
                onPress={() => {
                  setNotice("");
                  setOpen(true);
                }}
              />
              <Hint>You each write your own entry. Both of you can read them.</Hint>
            </Section>
            <ErrorBox message={rec.error || bm.error} />
            {!!notice && (
              <View className="flex-row items-center gap-2">
                <LucideIcon name="CircleCheck" className="h-4 w-4 text-success" />
                <Text className="flex-1 text-body text-success">{notice}</Text>
              </View>
            )}
            </>
            )}
          </View>
        }
        ListEmptyComponent={
          !rec.ready ? null : (
          <Card>
            <Text className="text-h3">A blank page for this day.</Text>
            <Hint>
              Add your experiences, feelings or period notes. Your partner can add their own entry
              too.
            </Hint>
          </Card>
          )
        }
        renderItem={({ item }) => {
          const x = calendarData(item.body);
          if (!x) return null;
          const name =
            item.author_id === bm.session?.user.id
              ? "Your day"
              : memberName(bm.relationship, item.author_id) + "’s day";
          const where = "Calendar › " + formatDay(x.date);
          return (
            <Card>
              <Text className="text-h4">{name}</Text>
              {!!x.notes.trim() && (
                <Text quote={where} className="text-body leading-6 text-foreground">
                  {x.notes}
                </Text>
              )}
              {DETAIL_FIELDS.filter((f) => !!x[f.key].trim()).map((f) => (
                <View key={f.key} className="gap-1">
                  <Text className="text-h6">{f.label}</Text>
                  <Text
                    quote={where + " › " + f.label}
                    className="text-body leading-6 text-muted-foreground"
                  >
                    {x[f.key]}
                  </Text>
                </View>
              ))}
              {validPhotoPath(x.photo, rid) && <PhotoView path={x.photo} />}
              {(x.stress !== null || x.loved !== null || x.period !== "Not shared") && (
                <View className="flex-row flex-wrap gap-2">
                  {x.stress !== null && (
                    <Meta icon="Activity" text={"Stress " + x.stress + "/10"} />
                  )}
                  {x.loved !== null && (
                    <Meta icon="Heart" tone="gold" text={"Felt loved " + x.loved + "/10"} />
                  )}
                  {x.period !== "Not shared" && <Meta icon="Droplet" text={x.period} />}
                </View>
              )}
            </Card>
          );
        }}
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        eyebrow={formatDay(selected)}
        title={own ? "Your day, revisited" : "Your day, in your words"}
      >
        {open && (
          <CalendarEntryForm
            key={selected}
            date={selected}
            onSaved={(message) => {
              setOpen(false);
              setNotice(message);
            }}
          />
        )}
      </Sheet>
    </SafeAreaView>
  );
}
function MonthButton({
  icon,
  label,
  onPress,
}: {
  icon: "ChevronLeft" | "ChevronRight";
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center rounded-full border border-border active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <LucideIcon name={icon} className="h-5 w-5 text-foreground" />
    </Pressable>
  );
}
const styles = StyleSheet.create({ day: { width: "14.2857%" } });
