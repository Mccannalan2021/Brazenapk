import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import * as Notifications from "expo-notifications";
import { Action, Field, Hint, Sheet, SmallButton, Text, formatWhen, useAction } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { buzz } from "~/lib/bm/haptics";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type InitiateAnswer,
  type InitiateType,
  type Initiation,
  answerInitiation,
  initiate,
  latestFor,
  createOpenInitiation,
} from "~/lib/bm/initiate";
import type { Tables } from "~/lib/bm-database";
import { R } from "~/lib/bm/routes";

/** A second tap this soon is folded into the first by the server, so the button rests. */
const RESEND_AFTER_MS = 2 * 60 * 1000;

function usePartnerTitle() {
  const bm = useBM();
  return bm.relationship?.role === "husband"
    ? wifeTitle(bm.relationship)
    : husbandTitle(bm.relationship);
}

/**
 * "Initiate" on one of your own open items: one tap, no words needed, tells your partner you're
 * going to do it now. Their Yes / Not now shows here when it arrives.
 */
export function InitiateButton({
  type,
  itemId,
  title,
}: {
  type: InitiateType;
  itemId: string;
  title: string;
}) {
  const bm = useBM();
  const d = useData("initiations");
  const invalidate = useInvalidate();
  const a = useAction();
  const partner = usePartnerTitle();
  const last = d.ready ? latestFor(d.initiations, itemId, bm.session?.user.id) : null;
  const waiting = !!last && !last.answer;
  const restLeft = waiting ? RESEND_AFTER_MS - (Date.now() - Date.parse(last.created_at)) : 0;
  const resting = restLeft > 0;
  // Wake the button once the rest is over.
  const [, wake] = useState(0);
  useEffect(() => {
    if (!resting) return;
    const t = setTimeout(() => wake((x) => x + 1), restLeft + 500);
    return () => clearTimeout(t);
  }, [resting, last?.id]);
  const label = a.busy ? "Sending…" : resting ? "Sent" : last ? "Initiate again" : "Initiate";
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
        <SmallButton
          icon="Flame"
          label={label}
          accessibilityLabel={"Initiate: tell " + partner + " you’re doing “" + title + "” now"}
          disabled={a.busy || !d.ready || resting}
          onPress={() =>
            void a.run(async () => {
              await initiate(type, itemId);
              buzz("success");
              await invalidate("initiations");
            })
          }
        />
        {!last && !a.error && (
          <Text className="flex-1 text-caption text-muted-foreground">
            {"One tap tells " + partner + " you’re doing it now."}
          </Text>
        )}
      </View>
      {!!last && <InitiationStatus initiation={last} partner={partner} />}
      {!!a.error && <Text className="text-caption leading-5 text-destructive">{a.error}</Text>}
    </View>
  );
}

/** Where my latest tap stands: waiting, yes or not now. */
function InitiationStatus({ initiation: n, partner }: { initiation: Initiation; partner: string }) {
  const yes = n.answer === "yes";
  const text = !n.answer
    ? "Sent " + formatWhen(n.created_at) + ". Waiting for " + partner + "’s answer…"
    : yes
      ? partner + " said yes. Go on, then."
      : partner + " said not now. Hold that thought.";
  return (
    <View
      className={
        "flex-row items-start gap-2 rounded-2xl border p-3 " +
        (yes ? "border-success/40 bg-success/10" : "border-tertiary/40 bg-tertiary/10")
      }
    >
      <LucideIcon
        name={!n.answer ? "Hourglass" : yes ? "CircleCheck" : "Moon"}
        className={"mt-0.5 h-4 w-4 " + (yes ? "text-success" : "text-tertiary")}
      />
      <Text className="flex-1 text-caption leading-5 text-foreground">{text}</Text>
    </View>
  );
}

/**
 * On an `initiate` inbox item: Yes / Not now while it waits for you, then what you said (you can
 * still change your mind). Answering also marks the item read.
 */
export function InitiateAnswerPanel({
  notice,
  initiations,
}: {
  notice: Tables<"bm_notifications">;
  initiations: readonly Initiation[];
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const n = initiations.find((x) => x.id === notice.item_id);
  if (notice.kind !== "initiate" || !n || n.author_id === bm.session?.user.id) return null;
  const answer = (value: InitiateAnswer) =>
    void a.run(async () => {
      await answerInitiation(n.id, value);
      buzz("success");
      await invalidate("initiations", "notifications", "unread");
    });
  return (
    <View className="gap-2 pl-5">
      {n.item_type === "custom" && (
        <View className="gap-1 rounded-xl border border-border bg-card p-3">
          <Text className="text-body leading-6 text-foreground">{n.item_details || n.item_title}</Text>
          {!!n.planned_at && (
            <Text className="text-caption text-muted-foreground">Suggested time: {formatWhen(n.planned_at)}</Text>
          )}
        </View>
      )}
      {n.answer ? (
        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
          <View className="flex-row items-center gap-1.5">
            <LucideIcon
              name={n.answer === "yes" ? "CircleCheck" : "Moon"}
              className={
                "h-4 w-4 " + (n.answer === "yes" ? "text-success" : "text-muted-foreground")
              }
            />
            <Text
              className={
                "text-caption " +
                (n.answer === "yes" ? "text-success" : "text-muted-foreground")
              }
            >
              {n.answer === "yes" ? "You said yes" : "You said not now"}
            </Text>
          </View>
          <SmallButton
            icon={n.answer === "yes" ? "Moon" : "Heart"}
            label={n.answer === "yes" ? "Make it not now" : "Say yes after all"}
            disabled={a.busy}
            onPress={() => answer(n.answer === "yes" ? "not_now" : "yes")}
          />
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="Heart"
            label="Yes"
            accessibilityLabel={"Yes to “" + n.item_title + "”"}
            disabled={a.busy}
            onPress={() => answer("yes")}
          />
          <SmallButton
            icon="Moon"
            label="Not now"
            accessibilityLabel={"Not now to “" + n.item_title + "”"}
            disabled={a.busy}
            onPress={() => answer("not_now")}
          />
        </View>
      )}
      {!!a.error && <Text className="text-caption leading-5 text-destructive">{a.error}</Text>}
    </View>
  );
}


/** Free-form invitation: say exactly what you'd like to suggest, with an optional rough time. */
export function OpenInitiationComposer() {
  const bm = useBM();
  const invalidate = useInvalidate();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [alarm, setAlarm] = useState(true);
  const [alarmNote, setAlarmNote] = useState("");

  const send = () => void action.run(async () => {
    const clean = details.trim();
    if (!clean) throw new Error("Write what you'd like to suggest first.");
    if (!!date !== !!time) throw new Error("Add both a date and a time, or leave both blank.");
    let plannedAt: string | null = null;
    if (date && time) {
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) || !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(time))
        throw new Error("Use a date like 2026-12-04 and a time like 19:30.");
      const planned = new Date(date + "T" + time + ":00");
      if (!Number.isFinite(planned.getTime()) || planned.getTime() <= Date.now())
        throw new Error("Choose an approximate time in the future.");
      if (planned.getTime() > Date.now() + 90 * 24 * 60 * 60 * 1000)
        throw new Error("Keep the suggested time within the next 90 days.");
      plannedAt = planned.toISOString();
    }
    await createOpenInitiation(clean, plannedAt);
    await invalidate("initiations", "notifications", "unread");
    setOpen(false);
    setDetails("");
    setDate("");
    setTime("");
    setAlarmNote("");
    if (plannedAt && alarm) {
      try {
        let permission = await Notifications.getPermissionsAsync();
        if (permission.status !== "granted")
          permission = await Notifications.requestPermissionsAsync();
        if (permission.status !== "granted") {
          setAlarmNote("Invitation sent. Notifications are off, so this phone could not set its alarm.");
          return;
        }
        if (Platform.OS === "android") {
          await Notifications.setNotificationChannelAsync("initiation-deadlines", {
            name: "Plan reminders",
            importance: Notifications.AndroidImportance.MAX,
            sound: "default",
            vibrationPattern: [0, 300, 150, 300],
          });
        }
        await Notifications.scheduleNotificationAsync({
          content: {
            title: "Your planned time is coming up",
            body: "A reminder you set for a shared plan.",
            sound: "default",
            data: { url: R.notifications },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(plannedAt),
            ...(Platform.OS === "android" ? { channelId: "initiation-deadlines" } : {}),
          },
        });
        setAlarmNote("Invitation sent and this phone has an alarm set.");
      } catch {
        setAlarmNote("Invitation sent, but this phone couldn't schedule the alarm. Check notification permissions.");
      }
    }
  });

  if (!bm.relationship?.partner_joined) return null;
  return (
    <View className="gap-2">
      <Action label="Write an open-ended invitation" icon="Send" secondary onPress={() => setOpen(true)} />
      {!!alarmNote && <Hint>{alarmNote}</Hint>}
      <Sheet open={open} onClose={() => setOpen(false)} eyebrow="A new idea, together" title="What would you like to suggest?">
        <View className="gap-4">
          <Hint>Write it in your own words. Your partner gets the full message and can say Yes or Not now. A suggested time is only a rough plan, never pressure or automatic consent.</Hint>
          <Field
            label="Your invitation"
            value={details}
            onChange={setDetails}
            multiline
            maxLength={2000}
            placeholder="Tell your partner exactly what you'd like to try or do together…"
          />
          <View className="gap-2">
            <Text className="text-h6 text-foreground">Approximate time (optional)</Text>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Field label="Date" value={date} onChange={setDate} maxLength={10} placeholder="YYYY-MM-DD" />
              </View>
              <View className="flex-1">
                <Field label="Time" value={time} onChange={setTime} maxLength={5} placeholder="HH:MM" />
              </View>
            </View>
            <Hint>Use your local time. Leave both blank if you'd rather keep it open.</Hint>
          </View>
          {!!date && !!time && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: alarm }}
              onPress={() => setAlarm(!alarm)}
              className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-3"
            >
              <LucideIcon name={alarm ? "CheckSquare" : "Square"} className="h-5 w-5 text-primary" />
              <View className="flex-1 gap-0.5">
                <Text className="text-body text-foreground">Set an alarm on this phone</Text>
                <Text className="text-caption text-muted-foreground">A sound reminder at the suggested time. You can dismiss it.</Text>
              </View>
            </Pressable>
          )}
          {!!action.error && <Text className="text-caption text-destructive">{action.error}</Text>}
          <View className="flex-row flex-wrap gap-2">
            <Action label={action.busy ? "Sending…" : "Send to my partner"} icon="Send" disabled={action.busy || !details.trim()} onPress={send} />
            <Action label="Cancel" secondary disabled={action.busy} onPress={() => setOpen(false)} />
          </View>
        </View>
      </Sheet>
    </View>
  );
}
