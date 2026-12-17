import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { useInvalidate } from "~/lib/bm/data";
import { appInFront, usePoll } from "~/lib/bm/poll";
import { type Claim, startRewardTimer } from "~/lib/bm/reward-claims";
import { durationMinutes, rewardCountdown } from "~/lib/bm/reward-timer";
import { taskRewardLabel } from "~/lib/bm/task-reward";
import {
  Action,
  ErrorBox,
  Field,
  Hint,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import { Chip } from "./review";
import { InitiateButton } from "./initiate";

const presets = [
  [30, "30 min"],
  [60, "1 hour"],
  [360, "6 hours"],
  [720, "12 hours"],
  [1440, "24 hours"],
  [0, "Custom"],
] as const;

function Countdown({ deadline, refunded }: { deadline: string; refunded: boolean }) {
  const [now, setNow] = useState(Date.now);
  const poll = usePoll(1000, () => setNow(Date.now()));
  const timer = rewardCountdown(deadline, now);
  const running = !!timer;
  useEffect(() => {
    if (!running || !poll) return;
    const id = setInterval(() => {
      if (appInFront()) setNow(Date.now());
    }, poll());
    return () => clearInterval(id);
  }, [running, poll]);
  if (!timer) return <Hint>Grace period ended. Waiting for the server to confirm penance.</Hint>;
  return (
    <View className="gap-1 rounded-xl bg-background p-3">
      <Text className="text-h6 text-tertiary">
        {timer.grace ? "Grace period" : "Time left"} · {timer.remaining}
      </Text>
      <Text className="text-caption text-muted-foreground">
        {timer.grace
          ? (refunded ? "Refunded. " : "Refund pending. ") + "No penance until "
          : "Mark done before "}
        {formatWhen(new Date(timer.end).toISOString())}
      </Text>
    </View>
  );
}

export function RewardTimer({
  claim,
  title,
  mine,
}: {
  claim: Claim;
  title: string;
  mine: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState(60);
  const [days, setDays] = useState("");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const invalidate = useInvalidate();
  const action = useAction();
  if (claim.status !== "claimed") return null;
  // Older servers don't advertise timer columns. Keep their existing partner alert.
  const supported = "timer_due_at" in claim;
  const total = preset || durationMinutes(days, hours, minutes);
  const start = () => {
    if (!total || action.busy) return;
    void action.run(async () => {
      await startRewardTimer(claim.id, total);
      setOpen(false);
      await invalidate("rewards", "activity", "notifications");
    });
  };
  return (
    <View className="gap-2">
      {!!claim.timer_due_at && (
        <Countdown deadline={claim.timer_due_at} refunded={!!claim.timer_refunded_at} />
      )}
      {mine && supported && !claim.timer_due_at && (
        <>
          <View className="flex-row">
            <SmallButton
              icon="Hourglass"
              label="Initiate"
              accessibilityLabel={"Initiate timer for " + title}
              disabled={action.busy}
              onPress={() => {
                action.clear();
                setOpen(true);
              }}
            />
          </View>
          <Sheet
            open={open}
            title={title}
            eyebrow="Initiate reward"
            onClose={() => {
              if (!action.busy) setOpen(false);
            }}
          >
            <Hint>
              Choose how long you have to mark it done. Once started, the timer can’t be reset.
            </Hint>
            <View className="flex-row flex-wrap gap-2">
              {presets.map(([value, label]) => (
                <Chip
                  key={value}
                  label={label}
                  selected={value === preset}
                  onPress={() => setPreset(value)}
                />
              ))}
            </View>
            {preset === 0 && (
              <>
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <Field
                      label="Days"
                      value={days}
                      onChange={setDays}
                      keyboard="numeric"
                      placeholder="0"
                      maxLength={3}
                    />
                  </View>
                  <View className="flex-1">
                    <Field
                      label="Hours"
                      value={hours}
                      onChange={setHours}
                      keyboard="numeric"
                      placeholder="0"
                      maxLength={2}
                    />
                  </View>
                  <View className="flex-1">
                    <Field
                      label="Minutes"
                      value={minutes}
                      onChange={setMinutes}
                      keyboard="numeric"
                      placeholder="0"
                      maxLength={2}
                    />
                  </View>
                </View>
                {!total && (
                  <Hint>
                    Enter at least one minute. Use 0–999 days, 0–23 hours and 0–59 minutes.
                  </Hint>
                )}
              </>
            )}
            <Hint>
              If time runs out, you get {taskRewardLabel(claim.cost, claim.currency)} back. You’ll
              have another 24 hours to mark it done before your partner receives full penance.
            </Hint>
            <ErrorBox message={action.error} />
            <Action
              label={action.busy ? "Starting…" : "Start timer"}
              disabled={!total || action.busy}
              onPress={start}
            />
          </Sheet>
        </>
      )}
      {mine && (
        <InitiateButton type="claim" itemId={claim.id} title={title} alertOnly={supported} />
      )}
    </View>
  );
}
