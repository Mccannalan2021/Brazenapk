import React, { useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { router, usePathname } from "expo-router";
import { Action, Card, ErrorBox, Eyebrow, Hint, Sheet, Text, formatWhen, useAction } from "./ui";
import { useBM, memberName } from "~/lib/bm/provider";
import { useDesire } from "~/lib/bm/desire";
import { TITLES_CHOSEN_KEY } from "~/lib/bm/title-prompt";
import {
  type MediaProgress,
  POPUP_EVERY_MS,
  dutyState,
  saveOptOut,
  savePromise,
  useMediaProgress,
} from "~/lib/bm/media-duty";
import LucideIcon from "~/lib/icons/LucideIcon";
import { R } from "~/lib/bm/routes";

function ProgressBar({ p, label }: { p: MediaProgress; label: string }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <View className="gap-1.5">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-caption text-muted-foreground">{label}</Text>
        <Text className="text-caption text-secondary-foreground" style={{ fontVariant: ["tabular-nums"] }}>
          {p.done + " of " + p.total + " parts"}
        </Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: pct }}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <View className="h-full rounded-full bg-tertiary" style={{ width: `${pct}%` }} />
      </View>
    </View>
  );
}

const hoursLeft = (due: number) => {
  const h = Math.round((due - Date.now()) / 3600000);
  return h <= 0 ? "less than an hour" : h === 1 ? "1 hour" : h + " hours";
};

/** One line about a person's promise, e.g. "Promised · due Tomorrow 9:30 PM (20 hours left)". */
function promiseLine(answers: Record<string, string> | undefined, rid: string) {
  const s = dutyState(answers, rid);
  if (s.optout) return "Not comfortable sharing body media right now";
  if (!s.due) return "No promise yet";
  const when = formatWhen(new Date(s.due).toISOString());
  return s.overdue ? "Promise overdue — was due " + when : "Promised · due " + when + " (" + hoursLeft(s.due) + " left)";
}

/**
 * The pop-up. Mounted once in the tabs layout. While the signed-in partner's body media
 * collection is incomplete (and they haven't said they're not comfortable), it opens on every app
 * open / return to the app and every 10 minutes, except while they're on the media screen.
 * It can't be dismissed without choosing: promise within 24 hours, go there now, or opt out.
 */
export function MediaDutyHost() {
  const bm = useBM();
  const pathname = usePathname();
  const desire = useDesire();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const members = (bm.relationship?.members ?? []).filter((m) => !!m.user_id);
  const { progress, reload } = useMediaProgress(rid, members);
  const [open, setOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const a = useAction();
  const wantOpen = useRef(true);

  // A trigger: app open (mount), coming back to the app, and every 10 minutes.
  useEffect(() => {
    const fire = () => {
      wantOpen.current = true;
      void reload();
      void desire.reload();
    };
    const timer = setInterval(fire, POPUP_EVERY_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") fire();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [reload]);

  const mine = progress?.[me];
  const answers = desire.mine?.answers;
  const state = dutyState(answers, rid);
  const role = bm.relationship?.role;
  // Let the Wife's mandatory title prompt go first.
  const titlesPending = role === "wife" && desire.ready && !answers?.[TITLES_CHOSEN_KEY];
  // Not over the media screen itself, nor during a live session.
  const onMedia = /^\/(media|live|toy-control)/.test(pathname);
  const needed = !!rid && desire.ready && !!mine && !mine.complete && !state.optout;

  useEffect(() => {
    if (!needed) {
      setOpen(false);
      return;
    }
    if (wantOpen.current && !onMedia && !titlesPending) {
      wantOpen.current = false;
      setConfirmOut(false);
      setOpen(true);
    }
  }, [needed, onMedia, titlesPending, progress, desire.mine]);
  useEffect(() => {
    if (onMedia) setOpen(false);
  }, [onMedia]);

  if (!needed || !mine) return null;
  const partner = members.find((m) => m.user_id !== me);
  const theirs = partner ? progress?.[partner.user_id] : undefined;
  const missing = mine.missing.slice(0, 6).map((p) => p.label);
  const more = mine.missing.length - missing.length;
  const partnerName = partner ? memberName(bm.relationship, partner.user_id) : "";

  const promise = (go: boolean) =>
    void a.run(async () => {
      // Keep an active promise's deadline; only a missing or broken promise gets a new one.
      if (!state.due || state.overdue) await savePromise(me, rid);
      await desire.reload();
      setOpen(false);
      if (go) router.push(R.media);
    });

  return (
    <Sheet open={open} onClose={() => {}} locked eyebrow="Body media" title="Your collection isn’t finished">
      {confirmOut ? (
        <View className="gap-4">
          <Text className="text-h5">Not comfortable sharing these?</Text>
          <Hint>
            {"That’s allowed — sharing intimate photos is always your choice. The pop-ups stop and " +
              (partnerName || "your partner") +
              " will see that you’re not comfortable right now. You can change your mind any time on the media screen."}
          </Hint>
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Yes, I’m not comfortable"}
            secondary
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await saveOptOut(me, rid, true);
                await desire.reload();
                setOpen(false);
              })
            }
          />
          <Action label="Go back" icon="ArrowLeft" onPress={() => setConfirmOut(false)} />
        </View>
      ) : (
        <View className="gap-4">
          <ProgressBar p={mine} label="Your body media" />
          {state.overdue ? (
            <View className="flex-row items-start gap-2 rounded-2xl bg-destructive/15 p-3">
              <LucideIcon name="TriangleAlert" className="mt-0.5 h-4 w-4 text-destructive" />
              <Text className="flex-1 text-caption leading-5 text-destructive">
                {"You promised to work on it by " +
                  formatWhen(new Date(state.due!).toISOString()) +
                  ". Time to keep your word."}
              </Text>
            </View>
          ) : state.due ? (
            <Hint>{"You promised to work on it by " + formatWhen(new Date(state.due).toISOString()) + " (" + hoursLeft(state.due) + " left)."}</Hint>
          ) : (
            <Hint>
              Every part on your body list needs at least one photo or video. Parts you marked
              “Strictly off limits” don’t count.
            </Hint>
          )}
          <View className="gap-1.5">
            <Eyebrow>Still missing</Eyebrow>
            <Text className="text-caption leading-5 text-secondary-foreground">
              {missing.join(" · ") + (more > 0 ? " · and " + more + " more" : "")}
            </Text>
          </View>
          {!!partner && !!theirs && (
            <Card>
              <ProgressBar p={theirs} label={partnerName + "’s body media"} />
              <Text className="text-caption text-muted-foreground">
                {theirs.complete ? partnerName + " has finished theirs." : promiseLine(desire.theirs?.answers, rid)}
              </Text>
            </Card>
          )}
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Take me there now"}
            icon="Camera"
            disabled={a.busy}
            onPress={() => promise(true)}
          />
          <Action
            label={
              state.due && !state.overdue
                ? "I’m on it — by " + formatWhen(new Date(state.due).toISOString())
                : "I promise — within 24 hours"
            }
            icon="HeartHandshake"
            secondary
            disabled={a.busy}
            onPress={() => promise(false)}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmOut(true)}
            className="items-center py-1"
          >
            <Text className="text-caption text-muted-foreground underline">
              I’m not comfortable sharing these
            </Text>
          </Pressable>
        </View>
      )}
    </Sheet>
  );
}

/** Top-of-screen status on the media screen: both partners' progress and promises. */
export function MediaDutyCard({ version }: { version: string }) {
  const bm = useBM();
  const desire = useDesire();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const members = (bm.relationship?.members ?? []).filter((m) => !!m.user_id);
  const { progress, reload } = useMediaProgress(rid, members);
  const a = useAction();
  useEffect(() => {
    void reload();
  }, [version, reload]);
  if (!progress?.[me]) return null;
  const mineState = dutyState(desire.mine?.answers, rid);
  const partner = members.find((m) => m.user_id !== me);
  const theirs = partner ? progress[partner.user_id] : undefined;
  const partnerName = partner ? memberName(bm.relationship, partner.user_id) : "";
  return (
    <Card glow>
      <ProgressBar p={progress[me]} label="Your collection" />
      <Text className="text-caption text-muted-foreground">
        {progress[me].complete ? "All done. Thank you." : promiseLine(desire.mine?.answers, rid)}
      </Text>
      {!!mineState.optout && !progress[me].complete && (
        <Action
          label={a.busy ? "Saving…" : "I’m ready to share again"}
          secondary
          disabled={a.busy}
          onPress={() =>
            void a.run(async () => {
              await saveOptOut(me, rid, false);
              await desire.reload();
            })
          }
        />
      )}
      {!!theirs && (
        <>
          <ProgressBar p={theirs} label={partnerName + "’s collection"} />
          <Text className="text-caption text-muted-foreground">
            {theirs.complete ? "All done." : promiseLine(desire.theirs?.answers, rid)}
          </Text>
        </>
      )}
      <ErrorBox message={a.error} />
    </Card>
  );
}
