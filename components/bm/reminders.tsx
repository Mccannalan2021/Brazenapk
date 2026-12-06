import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Field,
  Heading,
  Hint,
  Loading,
  MenuGroup,
  Meta,
  NavigationRow,
  Page,
  Section,
  Sheet,
  SmallButton,
  Text,
  DoneFold,
  Toggle,
  useAction,
} from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import {
  DETAIL_IDEAS,
  REMINDER_DETAILS_MAX,
  REMINDER_TITLE_MAX,
  REPEATS,
  type Prompt,
  type ReminderCtx,
  type ReminderDraft,
  type ReminderRow,
  type Repeat,
  type TodayItem,
  LINKED_TASKS,
  POINT_CHOICES,
  payOf,
  PROMPT_SETS,
  autoDone,
  tasksFor,
  isLinked,
  linkedTask,
  shownTitle,
  type ApprovalStatus,
  type Standing,
  awarded,
  keepReminders,
  linkHref,
  reminderPrompts,
  repeatLabel,
  scheduledOn,
  timeLabel,
  todayList,
  useReminders,
} from "~/lib/bm/reminders";
import { alarmsOn, alarmsSupported, setAlarms, syncAlarms } from "~/lib/bm/reminder-alarms";
import { dayKey } from "~/lib/bm/calendar";
import { useBM } from "~/lib/bm/provider";
import { keepHisTasks, useFavours } from "~/lib/bm/favours";
import { R } from "~/lib/bm/routes";
import { useItemParam } from "~/lib/bm/approvals";
import { FocusBar } from "./assignments-shared";

/** Locked reminders pay Pet Tokens, not points (contract B12). */
const payText = (n: number) => n + (n === 1 ? " token" : " tokens");

export const QUICK_TIMES = ["", "09:00", "12:30", "18:00", "21:00", "22:30"];
const blank: ReminderDraft = { title: "", details: "", time: "", repeat: "daily" };

export function RemindersScreen() {
  // Ideas read most of the app; the ledger says which locked reminders already paid today.
  const r = useReminders([...PROMPT_SETS, "reminderPayouts"]);
  // His tasks (set by her, on /favours) live apart from his reminders; she gets a link to them.
  const fav = useFavours();
  const params = useLocalSearchParams<{ add?: string }>();
  const [editing, setEditing] = useState<{ id: string | null; draft: ReminderDraft } | null>(null);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);
  const [lockedRow, setLockedRow] = useState<ReminderRow | null>(null);
  const act = useAction();
  const prompts = useMemo(() => reminderPrompts(r.ctx), [r.ctx]);
  const mine = todayList(r.rows, r.ctx, r.me, r.approvals, r.wifeId);
  const partnerCtx = { ...r.ctx, me: r.partnerId, partnerId: r.me, husband: !r.ctx.husband };
  const theirs = r.partnerId
    ? todayList(r.rows, partnerCtx, r.partnerId, r.approvals, r.wifeId)
    : [];
  const husband = r.ctx.husband;
  const [herRow, setHerRow] = useState<TodayItem | null>(null);
  // `?item=<reminder id>` (from Needs you): just her request and his approval card.
  const { item, clear: clearItem } = useItemParam();
  const linked = item
    ? r.rows.find((x) => x.note.id === item || x.twins?.some((t) => t.note.id === item))
    : undefined;
  const focus = !item
    ? null
    : !linked
      ? "missing"
      : husband &&
          linked.note.author_id === r.wifeId &&
          linked.data.status === "active" &&
          r.standing(linked).state === "pending"
        ? "one"
        : "handled";
  // Re-render every minute so the list restarts at midnight without a reload.
  const [, setMinute] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setMinute((m) => m + 1), 60000);
    return () => clearInterval(t);
  }, []);
  const today = dayKey(new Date());
  // Her reminders waiting for His decision (any day, not just today).
  const requests = husband
    ? r.rows.filter(
        (x) =>
          x.note.author_id === r.wifeId &&
          x.data.status === "active" &&
          r.standing(x).state === "pending",
      )
    : [];
  const others = r.rows.filter(
    (x) => x.note.author_id === r.me && x.data.status === "active" && !scheduledOn(x.data, today),
  );
  // Progress counts what's live today: His own list, or her approved (locked) reminders.
  const live = mine.filter((x) => x.standing.state === "own" || x.standing.state === "approved");
  const done = live.filter((x) => x.checked).length;
  // Hide prompts already on today's list (same app link, or same wording).
  const taken = new Set(mine.flatMap((x) => [x.data.auto ?? "", x.data.title.toLowerCase()]));
  const fresh = prompts.filter(
    (p) =>
      p.group === "today" && !taken.has(p.title.toLowerCase()) && !(p.auto && taken.has(p.auto)),
  );

  // Keep this phone's alarms in step with the list (no-op unless switched on).
  const myActive = r.rows.filter((x) => x.note.author_id === r.me).map((x) => x.data);
  const signature = JSON.stringify(
    myActive.map((x) => [x.title, x.time, x.repeat, x.date, x.status]),
  );
  useEffect(() => {
    // Never from a list that hasn't loaded yet: that would clear every alarm.
    if (r.loaded) void syncAlarms(myActive).catch(() => undefined);
  }, [signature, r.loaded]);

  useEffect(() => {
    if (params.add) setEditing({ id: null, draft: blank });
  }, [params.add]);

  const open = (row?: ReminderRow) =>
    row && r.standing(row).state === "approved"
      ? setLockedRow(row)
      : setEditing(
          row
            ? {
                id: row.note.id,
                draft: {
                  title: row.data.title,
                  details: row.data.details,
                  time: row.data.time,
                  repeat: row.data.repeat,
                  auto: row.data.auto,
                  link: row.data.link,
                },
              }
            : { id: null, draft: blank },
        );
  const fromPrompt = (p: Prompt) =>
    setEditing({
      id: null,
      draft: {
        title: p.title.slice(0, REMINDER_TITLE_MAX),
        details: p.details,
        time: p.time ?? "",
        repeat: p.group === "today" ? "once" : "daily",
        auto: p.auto,
        link: p.link,
      },
    });

  const pointsOf = (row: ReminderRow | null) => {
    const st = row ? r.standing(row) : null;
    return st && st.state === "approved" ? payOf(st.approval.data) : 0;
  };
  const paidToday = (item: TodayItem) =>
    item.standing.state === "approved" && item.checked && awarded(r.payouts, item.note.id, today);

  if (!r.loaded || !fav.loaded)
    return (
      <Page>
        <Loading
          error={r.error || fav.error}
          onRetry={async () => {
            await Promise.all([r.retry(), fav.retry()]);
          }}
        />
      </Page>
    );

  if (focus === "one" && linked)
    return (
      <Page>
        <Heading eyebrow="Daily reminders" title={r.ctx.hers + " is asking"} />
        <FocusBar state="one" onClear={clearItem} />
        <ApprovalCard
          key={linked.note.id + ":" + linked.data.rev}
          row={linked}
          his={r.ctx.his}
          previous={r.standing(linked)}
          onDecide={(status, points, note) => r.decide(linked, status, points, note)}
        />
      </Page>
    );

  return (
    <Page>
      <Heading
        eyebrow="Every day"
        title="Daily reminders"
        subtitle={
          husband
            ? "Your own list, and " + r.ctx.hers + "’s to approve. You set what each one is worth."
            : "Pick your reminders and send them to " +
              r.ctx.his +
              ". Once he approves, they’re locked and stay red until you tick them off. They restart at midnight."
        }
      />
      {!!focus && <FocusBar state={focus} onClear={clearItem} />}
      {requests.length > 0 && (
        <Section title={r.ctx.hers + " is asking"}>
          {requests.map((x) => (
            <ApprovalCard
              key={x.note.id + ":" + x.data.rev}
              row={x}
              his={r.ctx.his}
              previous={r.standing(x)}
              onDecide={(status, points, note) => r.decide(x, status, points, note)}
            />
          ))}
        </Section>
      )}
      <Card glow>
        <View className="flex-row items-center justify-between gap-3">
          <Text className="text-h4">Today</Text>
          <Text className="text-caption text-muted-foreground">
            {live.length ? done + " of " + live.length + " done" : "Nothing yet"}
          </Text>
        </View>
        {!!live.length && (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Today’s reminders done"
            accessibilityValue={{ min: 0, max: live.length, now: done }}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <View
              className="h-full rounded-full bg-tertiary"
              style={{ width: `${Math.round((done / live.length) * 100)}%` }}
            />
          </View>
        )}
        {mine.length ? (
          <View className="gap-2">
            {/* Done ones fold away so the list only shows what's left to do. */}
            {mine
              .filter((item) => !item.checked)
              .map((item) => (
                <TaskBox
                  key={item.note.id}
                  item={item}
                  his={r.ctx.his}
                  paid={paidToday(item)}
                  busy={act.busy}
                  onToggle={() => act.run(() => r.toggle(item, !item.checked))}
                  onClaim={() => act.run(() => r.toggle(item, true, true))}
                  onEdit={() => open(item)}
                />
              ))}
            {mine.every((item) => item.checked) && (
              <Hint>All done for today. Good girl.</Hint>
            )}
            <DoneFold
              label="Done today"
              count={mine.filter((item) => item.checked).length}
              open={doneOpen}
              onToggle={() => setDoneOpen((v) => !v)}
            >
              {mine
                .filter((item) => item.checked)
                .map((item) => (
                  <TaskBox
                    key={item.note.id}
                    item={item}
                    his={r.ctx.his}
                    paid={paidToday(item)}
                    busy={act.busy}
                    onToggle={() => act.run(() => r.toggle(item, !item.checked))}
                    onClaim={() => act.run(() => r.toggle(item, true, true))}
                    onEdit={() => open(item)}
                  />
                ))}
            </DoneFold>
          </View>
        ) : (
          <Hint>Add your first reminder, or pick one prompted by today below.</Hint>
        )}
        <ErrorBox message={act.error} />
        <Action
          icon="Plus"
          label={husband ? "Add a reminder" : "Add a reminder for " + r.ctx.his + " to approve"}
          onPress={() => open()}
        />
      </Card>

      <MenuGroup>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: promptsOpen }}
          onPress={() => setPromptsOpen((v) => !v)}
          className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
        >
          <View className="h-9 w-9 items-center justify-center rounded-full border border-tertiary/40 bg-secondary">
            <LucideIcon name="Lightbulb" className="h-4 w-4 text-tertiary" />
          </View>
          <View className="flex-1">
            <Text className="text-h6">Prompted by today</Text>
            <Text className="text-caption text-muted-foreground">
              {fresh.length
                ? fresh.length + " from what you’ve logged in the app"
                : "Ideas to add — nothing new logged yet"}
            </Text>
          </View>
          <LucideIcon
            name={promptsOpen ? "ChevronUp" : "ChevronDown"}
            className="h-5 w-5 text-muted-foreground"
          />
        </Pressable>
        {promptsOpen &&
          (fresh.length ? fresh : prompts.filter((p) => p.group === "idea")).map((p) => (
            <PromptLine key={p.key} prompt={p} onPick={() => fromPrompt(p)} />
          ))}
      </MenuGroup>

      {!!others.length && (
        <MenuGroup>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: othersOpen }}
            onPress={() => setOthersOpen((v) => !v)}
            className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
          >
            <Text className="flex-1 text-h6">{"Other days · " + others.length}</Text>
            <LucideIcon
              name={othersOpen ? "ChevronUp" : "ChevronDown"}
              className="h-5 w-5 text-muted-foreground"
            />
          </Pressable>
          {othersOpen &&
            others.map((x) => (
              <Pressable
                key={x.note.id}
                accessibilityRole="button"
                accessibilityLabel={"Edit " + shownTitle(x.data.title)}
                onPress={() => open(x)}
                className="flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
              >
                <View className="flex-1 gap-0.5">
                  <Text className="text-h6">{shownTitle(x.data.title)}</Text>
                  <Text className="text-caption text-muted-foreground">
                    {repeatLabel(x.data.repeat) + " · " + timeLabel(x.data.time)}
                  </Text>
                </View>
                <LucideIcon name="Pencil" className="h-4 w-4 text-muted-foreground" />
              </Pressable>
            ))}
        </MenuGroup>
      )}

      <AlarmRow rows={myActive} />

      {!!r.partnerId && (
        <Section title={r.ctx.partner + "’s reminders"}>
          {theirs.length ? (
            <View className="gap-2">
              {theirs.map((x) => (
                <TaskBox
                  key={x.note.id}
                  item={x}
                  his={r.ctx.his}
                  paid={paidToday(x)}
                  readOnly
                  decider={husband}
                  onEdit={husband ? () => setHerRow(x) : undefined}
                />
              ))}
            </View>
          ) : (
            <Hint>{r.ctx.partner + " has no reminders today."}</Hint>
          )}
          {!husband && (
            <MenuGroup>
              <NavigationRow
                icon="Gem"
                title={
                  r.ctx.partner +
                  "’s tasks today · " +
                  (fav.todayTasks.length
                    ? fav.todayTasks.filter((t) => t.done).length +
                      "/" +
                      fav.todayTasks.length +
                      " done"
                    : "none")
                }
                subtitle="The tasks you set him, on His rewards"
                onPress={() => router.push(R.favours)}
              />
            </MenuGroup>
          )}
        </Section>
      )}

      <Sheet
        open={!!lockedRow}
        onClose={() => setLockedRow(null)}
        eyebrow={"Locked by " + r.ctx.his}
        title={shownTitle(lockedRow?.data.title ?? "")}
      >
        {!!lockedRow?.data.details && <Hint>{lockedRow.data.details}</Hint>}
        <View className="flex-row flex-wrap gap-1.5">
          <Meta icon="Clock" text={timeLabel(lockedRow?.data.time ?? "")} />
          <Meta icon="Repeat" text={repeatLabel(lockedRow?.data.repeat ?? "daily")} />
          <Meta icon="Coins" text={payText(pointsOf(lockedRow)) + " a day"} tone="gold" />
        </View>
        <Hint>
          {"This one is set. If it needs to change, ask " +
            r.ctx.his +
            " to unlock it — then you can edit it and send it back to him."}
        </Hint>
        <Action secondary label="Got it" onPress={() => setLockedRow(null)} />
      </Sheet>
      <HerSheet
        item={herRow}
        hers={r.ctx.hers}
        onClose={() => setHerRow(null)}
        onDecide={async (status, points, note) => {
          if (herRow) await r.decide(herRow, status, points, note);
          setHerRow(null);
        }}
      />
      <ReminderSheet
        editing={editing}
        saveLabel={husband ? "Save reminder" : "Send to " + r.ctx.his}
        ctx={r.ctx}
        prompts={prompts}
        onClose={() => setEditing(null)}
        onSave={async (id, draft) => {
          await r.save(id, draft);
          setEditing(null);
        }}
        onArchive={async (id) => {
          const row = r.rows.find((x) => x.note.id === id);
          if (row) await r.archive(row);
          setEditing(null);
        }}
      />
    </Page>
  );
}

/** Small status chips for reminders that aren't live yet (waiting / declined / unlocked). */
function StandingMeta({ item, his, decider }: { item: TodayItem; his: string; decider?: boolean }) {
  const st = item.standing;
  if (st.state === "pending")
    return (
      <Meta
        icon="Hourglass"
        text={decider ? "Waiting for your answer" : "Waiting for " + his}
        tone="gold"
      />
    );
  if (st.state === "declined") return <Meta icon="X" text={his + " said not this one"} />;
  if (st.state === "unlocked") return <Meta icon="LockOpen" text={"Unlocked by " + his} />;
  return null;
}

/** Chip inside a red/green task box: translucent dark pill, white text. */
function BoxChip({ icon, text, done }: { icon: IconName; text: string; done: boolean }) {
  const fg = done ? "text-taskDone-foreground" : "text-taskOpen-foreground";
  return (
    <View className="flex-row items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1">
      <LucideIcon name={icon} className={"h-3.5 w-3.5 " + fg} />
      <Text className={"text-caption " + fg}>{text}</Text>
    </View>
  );
}

/**
 * One reminder for today. Live reminders (his own, or hers once he approved) are a solid red box
 * with white text until done, then green. Tasks linked to an app feature turn green on their own
 * once it's used (tapping opens that feature); "I did it" claims one that didn't.
 */
export function TaskBox({
  item,
  his,
  paid,
  busy = false,
  readOnly = false,
  decider = false,
  onToggle,
  onClaim,
  onEdit,
}: {
  item: TodayItem;
  his: string;
  paid: boolean;
  busy?: boolean;
  /** He is the one viewing her reminder (approval is his to give). */
  decider?: boolean;
  /** Partner's view or the Lair: no ticking; tap opens the reminders screen. */
  readOnly?: boolean;
  onToggle?: () => void;
  /** Tick a linked reminder by hand when it didn't turn green on its own. */
  onClaim?: () => void;
  onEdit?: () => void;
}) {
  const d = item.data;
  const st = item.standing;
  const live = st.state === "own" || st.state === "approved";
  const done = item.checked;
  const points = st.state === "approved" ? payOf(st.approval.data) : 0;
  const decision = st.state !== "own" ? st.approval?.data.note : "";

  if (!live)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={shownTitle(d.title)}
        onPress={onEdit}
        disabled={!onEdit}
        className="gap-1.5 rounded-2xl border border-border bg-card px-4 py-3 active:opacity-80"
      >
        <Text className="text-h6">{shownTitle(d.title)}</Text>
        <View className="flex-row flex-wrap gap-1.5">
          <Meta icon="Clock" text={timeLabel(d.time)} />
          <StandingMeta item={item} his={his} decider={decider} />
        </View>
        {st.state === "declined" && !!decision && (
          <Text className="text-caption leading-5 text-muted-foreground">
            {his +
              ": “" +
              decision +
              "”" +
              (readOnly ? "" : " — tap to change it and send it again.")}
          </Text>
        )}
      </Pressable>
    );

  // Hand ticks only for unlinked reminders that aren't done-and-locked.
  return (
    <TaskBoxView
      title={shownTitle(d.title)}
      details={d.details}
      time={d.time}
      repeat={d.repeat}
      auto={d.auto}
      link={d.link}
      done={done}
      busy={busy}
      readOnly={readOnly}
      lockedWhenDone={st.state === "approved"}
      chip={
        st.state === "approved"
          ? {
              icon: done ? "Coins" : "Lock",
              text: done
                ? "+" + payText(points) + (paid ? "" : " · on the way")
                : "Locked · " + payText(points),
            }
          : undefined
      }
      onToggle={onToggle}
      onClaim={onClaim}
      onEdit={onEdit}
    />
  );
}

/**
 * The red/green box itself, shared by her reminders and the tasks she sets Him. Solid red with
 * white text until done, then green. Linked tasks turn green on their own once their feature is
 * used (tapping opens it); with `onClaim` they also offer "I did it" for when they don't.
 */
export function TaskBoxView({
  title,
  details,
  time,
  repeat,
  auto,
  link,
  done,
  busy = false,
  readOnly = false,
  lockedWhenDone = false,
  chip,
  chips = [],
  onToggle,
  onClaim,
  onEdit,
}: {
  title: string;
  details: string;
  time: string;
  repeat: Repeat;
  auto?: string;
  link?: string;
  done: boolean;
  busy?: boolean;
  readOnly?: boolean;
  /** Can't be unticked once done (points already earned). */
  lockedWhenDone?: boolean;
  chip?: { icon: IconName; text: string };
  /** More chips, shown before `chip` (e.g. "Overdue · Yesterday"). */
  chips?: { icon: IconName; text: string }[];
  onToggle?: () => void;
  /** Linked only: claim it by hand (two taps, so a stray tap claims nothing). */
  onClaim?: () => void;
  onEdit?: () => void;
}) {
  const linked = isLinked(auto);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  const claimable = linked && !done && !readOnly && !busy && !!onClaim;
  const task = linkedTask(auto);
  const d = { title, details, time, repeat, link };
  const fg = done ? "text-taskDone-foreground" : "text-taskOpen-foreground";
  const canTick = !readOnly && !linked && !busy && !(lockedWhenDone && done);
  // Tapping the words opens the linked feature, the editor, or (when there's nothing to edit)
  // ticks it — so the whole box works, not just the small circle.
  const open = () =>
    linked && !done && !readOnly
      ? router.push(linkHref(d.link ?? task?.link ?? R.home))
      : onEdit
        ? onEdit()
        : canTick
          ? onToggle?.()
          : undefined;
  return (
    <View
      className={
        "flex-row items-start gap-3 rounded-2xl px-3.5 py-3 " +
        (done ? "bg-taskDone" : "bg-taskOpen")
      }
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={d.title}
        accessibilityState={{ checked: done, disabled: !canTick }}
        disabled={!canTick}
        hitSlop={8}
        onPress={onToggle}
        className={
          "mt-0.5 h-7 w-7 items-center justify-center rounded-full border-2 " +
          (done
            ? "border-taskDone-foreground bg-taskDone-foreground/20"
            : "border-taskOpen-foreground")
        }
      >
        {done ? (
          <LucideIcon name="Check" className={"h-4 w-4 " + fg} />
        ) : linked ? (
          <LucideIcon name={task?.icon ?? "Link"} className={"h-3.5 w-3.5 " + fg} />
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={(linked && !done ? "Open: " : "") + d.title}
        onPress={open}
        disabled={!onEdit && !canTick && !(linked && !done && !readOnly)}
        className="flex-1 gap-1"
      >
        <Text className={"text-h6 " + fg + (done ? " line-through" : "")}>{d.title}</Text>
        {!!d.details && !done && (
          <Text numberOfLines={2} className={"text-caption leading-5 opacity-90 " + fg}>
            {d.details}
          </Text>
        )}
        <View className="flex-row flex-wrap gap-1.5 pt-0.5">
          {!!d.time && <BoxChip icon="Clock" text={timeLabel(d.time)} done={done} />}
          {d.repeat !== "daily" && (
            <BoxChip icon="Repeat" text={repeatLabel(d.repeat)} done={done} />
          )}
          {linked && !done && !d.details && (
            <BoxChip icon="Zap" text="Turns green when you do it" done={done} />
          )}
          {done && linked && <BoxChip icon="Sparkles" text="Done in the app" done={done} />}
          {chips.map((c) => (
            <BoxChip key={c.text} icon={c.icon} text={c.text} done={done} />
          ))}
          {!!chip && <BoxChip icon={chip.icon} text={chip.text} done={done} />}
        </View>
      </Pressable>
      {claimable && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={(armed ? "Tap again to claim: " : "I did it: ") + d.title}
          hitSlop={8}
          onPress={() => {
            if (!armed) return setArmed(true);
            setArmed(false);
            onClaim?.();
          }}
          className={
            "mt-0.5 h-8 flex-row items-center gap-1 rounded-full px-3 " +
            (armed ? "bg-black/45" : "bg-black/25")
          }
        >
          <LucideIcon name="Check" className={"h-3.5 w-3.5 " + fg} />
          <Text className={"text-caption " + fg}>{armed ? "Tap to claim" : "I did it"}</Text>
        </Pressable>
      )}
      {linked && !done && !readOnly && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={"Do it now: " + d.title}
          hitSlop={8}
          onPress={open}
          className="mt-0.5 h-8 flex-row items-center gap-1 rounded-full bg-black/25 px-3"
        >
          <Text className={"text-caption " + fg}>Go</Text>
          <LucideIcon name="ArrowRight" className={"h-3.5 w-3.5 " + fg} />
        </Pressable>
      )}
    </View>
  );
}
function PromptLine({ prompt, onPick }: { prompt: Prompt; onPick: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Add reminder: " + prompt.title}
      onPress={onPick}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted"
    >
      <LucideIcon name={prompt.icon} className="h-4 w-4 text-secondary-foreground" />
      <View className="flex-1 gap-0.5">
        <Text className="text-h6">{prompt.title}</Text>
        <Text numberOfLines={2} className="text-caption leading-5 text-muted-foreground">
          {prompt.details}
        </Text>
      </View>
      <LucideIcon name="Plus" className="h-4 w-4 text-tertiary" />
    </Pressable>
  );
}

/** Tap-to-open list under a field: pick a line to fill it, or keep typing your own. */
export function Dropdown({
  label,
  icon = "Lightbulb",
  open,
  onToggle,
  children,
}: {
  label: string;
  icon?: IconName;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <View className="overflow-hidden rounded-2xl border border-border bg-card">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        className="min-h-11 flex-row items-center gap-2 px-4 py-2.5 active:bg-muted web:hover:bg-muted"
      >
        <LucideIcon name={icon} className="h-4 w-4 text-tertiary" />
        <Text className="flex-1 text-h6 text-secondary-foreground">{label}</Text>
        <LucideIcon
          name={open ? "ChevronUp" : "ChevronDown"}
          className="h-4 w-4 text-muted-foreground"
        />
      </Pressable>
      {open && <View className="border-t border-border">{children}</View>}
    </View>
  );
}

export function DropItem({
  text,
  sub,
  icon,
  selected = false,
  onPress,
}: {
  text: string;
  sub?: string;
  icon?: IconName;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        "flex-row items-center gap-3 px-4 py-2.5 active:bg-muted web:hover:bg-muted " +
        (selected ? "bg-secondary" : "")
      }
    >
      {!!icon && <LucideIcon name={icon} className="h-4 w-4 text-secondary-foreground" />}
      <View className="flex-1">
        <Text className="text-body">{text}</Text>
        {!!sub && (
          <Text numberOfLines={1} className="text-caption text-muted-foreground">
            {sub}
          </Text>
        )}
      </View>
      {selected && <LucideIcon name="Check" className="h-4 w-4 text-tertiary" />}
    </Pressable>
  );
}

function ReminderSheet({
  editing,
  saveLabel,
  prompts,
  ctx,
  onClose,
  onSave,
  onArchive,
}: {
  editing: { id: string | null; draft: ReminderDraft } | null;
  saveLabel: string;
  prompts: Prompt[];
  ctx: ReminderCtx;
  onClose: () => void;
  onSave: (id: string | null, draft: ReminderDraft) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ReminderDraft>(blank);
  const [drop, setDrop] = useState<"" | "task" | "title" | "details">("");
  const act = useAction();
  useEffect(() => {
    if (editing) setDraft(editing.draft);
    // New reminders open on the task menu; editing goes straight to the fields.
    setDrop(editing && !editing.id && !editing.draft.title ? "task" : "");
    act.clear();
  }, [editing]);
  const set = (patch: Partial<ReminderDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const fromApp = prompts.filter((p) => p.group === "today");
  const ideas = prompts.filter((p) => p.group === "idea");
  const detailIdeas = Array.from(
    new Set([...fromApp.map((p) => p.details), ...DETAIL_IDEAS].filter(Boolean)),
  ).slice(0, 12);
  const pick = (p: Prompt) => {
    set({
      title: p.title.slice(0, REMINDER_TITLE_MAX),
      details: draft.details.trim() ? draft.details : p.details,
      time: draft.time || p.time || "",
      auto: p.auto,
      link: p.link,
    });
    setDrop("");
  };
  const chosen = linkedTask(draft.auto);
  const pickTask = (key: string) => {
    const t = LINKED_TASKS.find((x) => x.key === key);
    if (!t) return;
    set({
      title: t.title(ctx).slice(0, REMINDER_TITLE_MAX),
      details: t.details,
      auto: t.key,
      link: t.link,
    });
    setDrop("");
  };
  const groups = ["For him", "Daily", "Us"] as const;
  const timeChoice = QUICK_TIMES.includes(draft.time) ? draft.time : "custom";

  return (
    <Sheet
      open={!!editing}
      onClose={onClose}
      eyebrow="Daily reminders"
      title={editing?.id ? "Edit reminder" : "New reminder"}
      maxHeight={0.9}
    >
      <Dropdown
        label={chosen ? "Task: " + chosen.title(ctx) : "Pick a task from the app"}
        icon={chosen?.icon ?? "ListChecks"}
        open={drop === "task"}
        onToggle={() => setDrop(drop === "task" ? "" : "task")}
      >
        {groups.map((g) => (
          <View key={g}>
            <Text className="px-4 pt-2 text-caption uppercase tracking-[1.5px] text-tertiary">
              {g === "For him" ? "For " + (ctx.husband ? ctx.hers : ctx.his) : g}
            </Text>
            {tasksFor(ctx.husband ? "husband" : "wife")
              .filter((t) => t.group === g)
              .map((t) => (
                <DropItem
                  key={t.key}
                  icon={t.icon}
                  text={t.title(ctx)}
                  sub={t.details}
                  selected={draft.auto === t.key}
                  onPress={() => pickTask(t.key)}
                />
              ))}
          </View>
        ))}
      </Dropdown>
      <Field
        label="Remind me to…"
        value={draft.title}
        onChange={(title) => set({ title })}
        placeholder="Pick a task above, or type your own"
        maxLength={REMINDER_TITLE_MAX}
      />
      <Dropdown
        label={fromApp.length ? "Prompts from today (" + fromApp.length + ")" : "Prompt ideas"}
        open={drop === "title"}
        onToggle={() => setDrop(drop === "title" ? "" : "title")}
      >
        {!!fromApp.length && (
          <Text className="px-4 pt-2 text-caption uppercase tracking-[1.5px] text-tertiary">
            From what you’ve logged
          </Text>
        )}
        {fromApp.map((p) => (
          <DropItem key={p.key} text={p.title} sub={p.details} onPress={() => pick(p)} />
        ))}
        <Text className="px-4 pt-2 text-caption uppercase tracking-[1.5px] text-tertiary">
          Ideas
        </Text>
        {ideas.map((p) => (
          <DropItem key={p.key} text={p.title} sub={p.details} onPress={() => pick(p)} />
        ))}
      </Dropdown>
      {!!draft.auto && (
        <View className="flex-row items-center gap-2 rounded-2xl bg-success/10 px-3 py-2">
          <LucideIcon name="Sparkles" className="h-4 w-4 text-success" />
          <Text className="flex-1 text-caption leading-5 text-success">
            Turns green on its own when you do it in the app — no ticking needed.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Make it a custom reminder I tick myself"
            hitSlop={8}
            onPress={() => set({ auto: undefined })}
          >
            <LucideIcon name="X" className="h-4 w-4 text-success" />
          </Pressable>
        </View>
      )}
      <Field
        label="Details (optional)"
        value={draft.details}
        onChange={(details) => set({ details })}
        multiline
        placeholder="Anything that helps — where, how, why it matters"
        maxLength={REMINDER_DETAILS_MAX}
      />
      <Dropdown
        label="Add a line"
        open={drop === "details"}
        onToggle={() => setDrop(drop === "details" ? "" : "details")}
      >
        {detailIdeas.map((line) => (
          <DropItem
            key={line}
            text={line}
            onPress={() => {
              const now = draft.details.trim();
              set({ details: (now ? now + " " : "") + line });
              setDrop("");
            }}
          />
        ))}
      </Dropdown>
      <Choice
        label="When"
        choices={[...QUICK_TIMES, "custom"]}
        value={timeChoice}
        onChange={(v) =>
          set({ time: v === "custom" ? (timeChoice === "custom" ? draft.time : "") : v })
        }
        display={(v) => (v === "custom" ? "Other time" : v ? timeLabel(v) : "Any time")}
      />
      {(timeChoice === "custom" || !QUICK_TIMES.includes(draft.time)) && (
        <Field
          label="Exact time (24-hour, e.g. 20:15)"
          value={draft.time}
          onChange={(time) => set({ time: time.replace(/[^\d:]/g, "").slice(0, 5) })}
          placeholder="20:15"
          maxLength={5}
        />
      )}
      <Choice
        label="Repeat"
        choices={REPEATS.map((x) => x.key)}
        value={draft.repeat}
        onChange={(v) => set({ repeat: v as Repeat })}
        display={(v) => repeatLabel(v as Repeat)}
      />
      <ErrorBox message={act.error} />
      <Action
        icon="Check"
        label={act.busy ? "Saving…" : saveLabel}
        disabled={act.busy}
        onPress={() => act.run(() => onSave(editing?.id ?? null, draft))}
      />
      {!!editing?.id && (
        <View className="flex-row justify-center">
          <SmallButton
            icon="Archive"
            label="Remove"
            disabled={act.busy}
            accessibilityLabel="Remove this reminder"
            onPress={() => act.run(() => onArchive(editing.id ?? ""))}
          />
        </View>
      )}
    </Sheet>
  );
}

function AlarmRow({ rows }: { rows: ReminderRow["data"][] }) {
  const [on, setOn] = useState(false);
  const act = useAction();
  useEffect(() => {
    void alarmsOn().then(setOn);
  }, []);
  if (!alarmsSupported)
    return (
      <Hint>
        {Platform.OS === "web"
          ? "Phone alarms at your reminder times work in the phone app, not in the browser."
          : "Phone alarms need a real phone."}
      </Hint>
    );
  return (
    <Card>
      <View className="flex-row items-center gap-3">
        <Text className="flex-1 text-h6">Buzz me at reminder times</Text>
        <Toggle
          label="Buzz me at reminder times"
          value={on}
          disabled={act.busy}
          onPress={() =>
            act.run(async () => {
              await setAlarms(!on, rows);
              setOn(!on);
            })
          }
        />
      </View>
      <Hint>
        Only on this phone. The alert just says “A little reminder” and the reminder text.
      </Hint>
      <ErrorBox message={act.error} />
    </Card>
  );
}

/** Points picker: quick chips plus a typed amount. */
export function PointsPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const chips = POINT_CHOICES.map(String);
  return (
    <View className="gap-2">
      <Choice
        label={label ?? "Pet Tokens each time she does it"}
        choices={[...chips, "other"]}
        value={chips.includes(value) ? value : "other"}
        onChange={(v) => onChange(v === "other" ? (chips.includes(value) ? "" : value) : v)}
        display={(v) => (v === "other" ? "Other" : payText(Number(v)))}
      />
      {!chips.includes(value) && (
        <Field
          label="Pet Tokens"
          value={value}
          onChange={(v) => onChange(v.replace(/\D/g, "").slice(0, 3))}
          keyboard="numeric"
          placeholder="20"
          maxLength={3}
        />
      )}
    </View>
  );
}

/** One of her requests: set points, then approve & lock, or decline with a reason. */
function ApprovalCard({
  row,
  his,
  previous,
  onDecide,
}: {
  row: ReminderRow;
  his: string;
  previous: Standing;
  onDecide: (status: ApprovalStatus, points: number, note: string) => Promise<void>;
}) {
  const before =
    previous.state !== "own" && previous.approval ? payOf(previous.approval.data) : undefined;
  const [points, setPoints] = useState(String(before || 10));
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const act = useAction();
  const d = row.data;
  return (
    <Card glow>
      <View className="gap-1">
        <Text className="text-h4">{shownTitle(d.title)}</Text>
        {!!d.details && <Hint>{d.details}</Hint>}
        <View className="flex-row flex-wrap gap-1.5 pt-1">
          <Meta icon="Clock" text={timeLabel(d.time)} />
          <Meta icon="Repeat" text={repeatLabel(d.repeat)} />
          {previous.state === "pending" && !!previous.approval && (
            <Meta icon="Pencil" text="Changed — asking again" tone="gold" />
          )}
        </View>
      </View>
      {declining ? (
        <Field
          label="Why not? (she’ll see this)"
          value={note}
          onChange={setNote}
          multiline
          maxLength={300}
          placeholder="Make it earlier, and every day"
        />
      ) : (
        <PointsPicker value={points} onChange={setPoints} />
      )}
      <ErrorBox message={act.error} />
      {declining ? (
        <View className="gap-2">
          <Action
            danger
            icon="X"
            label={act.busy ? "Sending…" : "Send it back"}
            disabled={act.busy}
            onPress={() => act.run(() => onDecide("declined", 0, note))}
          />
          <Action secondary label="Never mind" onPress={() => setDeclining(false)} />
        </View>
      ) : (
        <View className="gap-2">
          <Action
            icon="Lock"
            label={
              act.busy
                ? "Locking…"
                : "Approve & lock · " + payText(Number(points) || 0)
            }
            disabled={act.busy || points === ""}
            onPress={() => act.run(() => onDecide("approved", Number(points), ""))}
          />
          <View className="flex-row justify-center">
            <SmallButton icon="X" label="Not this one" onPress={() => setDeclining(true)} />
          </View>
        </View>
      )}
      <Text className="text-caption text-muted-foreground">
        {"Once locked she can’t change or remove it. You can unlock it any time, " + his + "."}
      </Text>
    </Card>
  );
}

/** His options for one of her reminders: change the points, unlock, or review a decision. */
function HerSheet({
  item,
  hers,
  onClose,
  onDecide,
}: {
  item: TodayItem | null;
  hers: string;
  onClose: () => void;
  onDecide: (status: ApprovalStatus, points: number, note: string) => Promise<void>;
}) {
  const st = item?.standing;
  const current = st && st.state !== "own" && st.approval ? payOf(st.approval.data) : undefined;
  const [points, setPoints] = useState("10");
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const act = useAction();
  useEffect(() => {
    setPoints(String(current || 10));
    setNote("");
    setDeclining(false);
    act.clear();
  }, [item?.note.id, current]);
  const approved = st?.state === "approved";
  // She has sent it (new or changed since His last decision) and it's waiting on Him.
  const pending = st?.state === "pending";
  return (
    <Sheet
      open={!!item}
      onClose={onClose}
      eyebrow={hers + "’s reminder"}
      title={shownTitle(item?.data.title ?? "")}
    >
      {!!item?.data.details && <Hint>{item.data.details}</Hint>}
      {!!item && (
        <View className="flex-row flex-wrap gap-1.5">
          <Meta icon="Clock" text={timeLabel(item.data.time)} />
          <Meta icon="Repeat" text={repeatLabel(item.data.repeat)} />
          <Meta
            icon={item.checked ? "CircleCheck" : "Circle"}
            text={item.checked ? "Done today" : "Not done yet"}
            tone={item.checked ? "success" : undefined}
          />
        </View>
      )}
      {pending && declining ? (
        <>
          <Field
            label="Why not? (she’ll see this)"
            value={note}
            onChange={setNote}
            multiline
            maxLength={300}
            placeholder="Make it earlier, and every day"
          />
          <ErrorBox message={act.error} />
          <Action
            danger
            icon="X"
            label={act.busy ? "Sending…" : "Send it back"}
            disabled={act.busy}
            onPress={() => act.run(() => onDecide("declined", 0, note))}
          />
          <Action secondary label="Never mind" onPress={() => setDeclining(false)} />
        </>
      ) : pending || approved || st?.state === "unlocked" || st?.state === "declined" ? (
        <>
          {pending && <Hint>{hers + " is waiting for your answer on this one."}</Hint>}
          <PointsPicker value={points} onChange={setPoints} />
          <ErrorBox message={act.error} />
          <Action
            icon="Lock"
            label={
              act.busy
                ? "Saving…"
                : approved
                  ? "Save tokens · " +
                    payText(Number(points) || 0)
                  : "Approve & lock · " + payText(Number(points) || 0)
            }
            disabled={act.busy || points === ""}
            onPress={() => act.run(() => onDecide("approved", Number(points), ""))}
          />
          {pending && (
            <View className="flex-row justify-center">
              <SmallButton icon="X" label="Not this one" onPress={() => setDeclining(true)} />
            </View>
          )}
          {approved && (
            <Action
              secondary
              icon="LockOpen"
              label="Unlock so she can change it"
              disabled={act.busy}
              onPress={() => act.run(() => onDecide("unlocked", 0, ""))}
            />
          )}
          <Hint>Points land in her balance each day she ticks it off.</Hint>
        </>
      ) : null}
    </Sheet>
  );
}

/**
 * Mounted once inside the tabs: on His device awards her points for ticked, approved reminders;
 * on hers saves ticks for approved reminders that ticked themselves (logged in the app).
 */
export function ReminderKeeper() {
  const bm = useBM();
  // Only the data the linked rules in play need (records plus, say, tasks or the inbox).
  const r = useReminders();
  const fav = useFavours({ keeper: true });
  const busy = useRef(new Set<string>()).current;
  const running = useRef(false);
  const role = bm.relationship?.role as "husband" | "wife" | undefined;
  const ready = r.loaded && fav.loaded;
  // Re-run whenever a reminder, a decision or a linked rule's answer changes, and at midnight.
  const signature = JSON.stringify([
    fav.todayTasks.map((t) => [t.id, t.state, t.autoDone]),
    r.allRows.map((x) => [
      x.note.id,
      x.data.rev,
      x.data.done.slice(-8),
      !!x.data.auto && ready && autoDone(x.data.auto, r.ctx),
    ]),
    r.approvals.map((a) => [a.note.id, a.data.rev, a.data.status, a.data.points]),
    dayKey(new Date()),
  ]);
  useEffect(() => {
    // Nothing is judged on half-loaded data (an empty inbox would read as "cleared").
    if (!ready || !bm.relationship || running.current) return;
    running.current = true;
    void keepReminders({
      role,
      rid: bm.relationship?.relationship_id,
      // Every stored reminder, hidden duplicates included: a locked twin still needs its auto-tick.
      rows: r.allRows,
      approvals: r.approvals,
      wifeId: r.wifeId,
      ctx: r.ctx,
      busy,
    })
      .then(async (changed) => {
        // His device also stores linked tasks She set him that completed themselves.
        const his =
          role === "husband"
            ? await keepHisTasks({
                rid: bm.relationship?.relationship_id,
                me: bm.session?.user.id,
                items: fav.todayTasks,
                busy,
              })
            : false;
        return changed || his ? bm.refresh() : undefined;
      })
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, [signature, ready]);
  return null;
}
