import React from "react";
import { View } from "react-native";
import { ErrorBox, Eyebrow, Sheet, SmallButton, Text, Toggle, useAction } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { useDesire } from "~/lib/bm/desire";
import { parseFreeUse, saveFreeUse, parseNoSex, saveNoSex, hasPlayRecommendation, recommendPlay, parseSwitchStats, saveSwitchTracking } from "~/lib/bm/free-use";
import { formatSwitchDuration, summarizeSwitch, type SwitchCount } from "~/lib/bm/switch-stats";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import LucideIcon from "~/lib/icons/LucideIcon";
import { HusbandCheckIn } from "./husband-check-in";

/**
 * Free use: only the Wife can switch it on or off (it's saved on her own profile row, which
 * RLS keeps partner-readable but not partner-writable). The Husband sees her current status.
 */
/**
 * Her free-use status. The switch lives only on the Lair (her copy); everywhere else passes
 * `readOnly` and shows the state.
 */
export function FreeUseCard({
  desire,
  readOnly = false,
}: {
  desire: ReturnType<typeof useDesire>;
  readOnly?: boolean;
}) {
  const bm = useBM(),
    a = useAction();
  const rid = bm.relationship?.relationship_id ?? "";
  const wife = bm.relationship?.role === "wife";
  const husband = bm.relationship?.role === "husband";
  const [goonerOpen, setGoonerOpen] = React.useState(false);
  const joined = !!bm.relationship?.partner_joined;
  const answers = (wife ? desire.mine : desire.theirs)?.answers;
  const status = parseFreeUse(answers, rid);
  const noSex = parseNoSex(answers, rid);
  const noSexOn = joined && noSex.on;
  const stats = parseSwitchStats(answers, rid);
  const [now, setNow] = React.useState(Date.now);
  const ticking = !!stats && (status.on || noSex.on);
  React.useEffect(() => {
    setNow(Date.now());
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [ticking, status.updated, noSex.updated, rid]);
  const [statsSettingsOpen, setStatsSettingsOpen] = React.useState(false);
  React.useEffect(() => setStatsSettingsOpen(false), [rid]);
  const recommended = hasPlayRecommendation(answers, rid);
  const menuAvailable = husband && noSexOn && desire.ready && !desire.unavailable && !desire.error;
  React.useEffect(() => {
    if (!menuAvailable) setGoonerOpen(false);
  }, [menuAvailable, rid, noSex.updated]);
  const her = wifeTitle(bm.relationship),
    him = husbandTitle(bm.relationship);
  const on = joined && status.on;
  const disabled =
    !wife || !joined || a.busy || desire.loading || desire.unavailable || !!desire.error;
  const toggle = () =>
    void a.run(async () => {
      if (!desire.me || !rid) throw new Error("Sign in again to change your free use status.");
      if (noSex.on) throw new Error("Turn off NO SEX yourself before changing Free use.");
      await saveFreeUse(desire.me, rid, !status.on);
      await desire.reload();
      a.setMessage(
        !status.on
          ? him + " can now see you’re open for free use."
          : "Free use is off. " + him + " can see that too.",
      );
    });
  const toggleNoSex = () =>
    void a.run(async () => {
      if (!wife || readOnly || !desire.me || !rid) throw new Error("Only you can change your NO SEX status.");
      await saveNoSex(desire.me, rid, !noSex.on);
      await desire.reload();
      a.setMessage(!noSex.on ? "NO SEX is on. Your husband’s Gooner menu is open. You can recommend play if you want." : "NO SEX is off. Free use remains off.");
    });
  const sendRecommendation = () =>
    void a.run(async () => {
      if (!wife || readOnly || !desire.me || !noSexOn) return;
      await recommendPlay(desire.me, rid, noSex);
      await desire.reload();
      a.setMessage("Recommendation sent. It is entirely optional.");
    });
  const canSwitch = wife && !readOnly;
  const changeTracking = (enabled: boolean) =>
    void a.run(async () => {
      if (!canSwitch || !desire.me || !rid) return;
      await saveSwitchTracking(desire.me, rid, enabled);
      await desire.reload();
      setStatsSettingsOpen(false);
    });
  const hint = noSexOn
    ? "NO SEX is on. Free use is unavailable while this boundary is active."
    : !joined
    ? "Once you’re linked, " +
      (wife ? him + " sees whenever you switch this on." : "you’ll see when she switches this on.")
    : wife && readOnly
      ? "Switch it on or off from the Lair, any time."
      : wife
        ? on
          ? "Only you can switch this off — any time, no reason needed. Your hard nos and ask-first limits still stand."
          : "Switch it on to let " + him + " know you’re open for free use. Only you control it."
        : on
          ? "Only she controls this and can switch it off any time. Her hard nos and ask-first limits still stand — check in if you’re unsure."
          : "Only she can switch this on. Until she does, ask first.";
  // Until her saved status has loaded, hold the space instead of flashing "off".
  if (!desire.ready)
    return (
      <View className="gap-2">
        <View className="h-20 rounded-2xl border border-border bg-card" />
        <View className="h-20 rounded-2xl border border-border bg-card" />
      </View>
    );
  return (
    <View className="gap-2">
    <View
      className={
        "gap-2 rounded-3xl border px-4 py-3 " +
        (on ? "border-primary/50 bg-secondary" : "border-border bg-card")
      }
    >
      <View className="flex-row items-center gap-3">
        <View
          className={
            "h-10 w-10 items-center justify-center rounded-full " + (on ? "bg-primary" : "bg-muted")
          }
        >
          <LucideIcon
            name="Flame"
            className={on ? "h-5 w-5 text-primary-foreground" : "h-5 w-5 text-muted-foreground"}
          />
        </View>
        <View className="flex-1 gap-0.5">
          <Eyebrow>Free use</Eyebrow>
          <Text className="text-h5">
            {wife
              ? on
                ? "You’re his for the taking"
                : "Free use is off"
              : on
                ? "Your " + her + " is open for free use"
                : "Your " + her + " hasn’t switched it on"}
          </Text>
        </View>
        {canSwitch && (
          <Toggle label="Free use" value={status.on} disabled={disabled || noSexOn} onPress={toggle} />
        )}
      </View>
      <Text className="text-caption leading-5 text-muted-foreground">
        {hint}
        {joined && !!status.updated && (
          <Text className="text-caption leading-5 text-secondary-foreground">
            {(status.on ? " Switched on " : " Switched off ") + shortDate(status.updated) + "."}
          </Text>
        )}
      </Text>
      {!readOnly && joined && stats && !desire.error && !desire.unavailable && (
        <SwitchStatistics count={stats.free} now={now} active={status.on} />
      )}
      {canSwitch && desire.unavailable && (
        <Text className="text-caption leading-5 text-muted-foreground">
          Free use is being connected. Saving is unavailable for now.
        </Text>
      )}
    </View>
    <View
      className={
        "gap-2 rounded-3xl border px-4 py-3 " +
        (noSexOn ? "border-primary/50 bg-secondary" : "border-border bg-card")
      }
    >
      <View className="flex-row items-center gap-3">
        <View
          className={
            "h-10 w-10 items-center justify-center rounded-full " + (noSexOn ? "bg-primary" : "bg-muted")
          }
        >
          <LucideIcon
            name="Flame"
            className={noSexOn ? "h-5 w-5 text-primary-foreground" : "h-5 w-5 text-muted-foreground"}
          />
        </View>
        <View className="flex-1 gap-0.5">
          <Eyebrow>NO SEX</Eyebrow>
          <Text className="text-h5">{noSexOn ? "NO SEX is on" : "NO SEX is off"}</Text>
        </View>
        {canSwitch && (
          <Toggle label="NO SEX" value={noSex.on} disabled={disabled} onPress={toggleNoSex} />
        )}
      </View>
      <Text className="text-caption leading-5 text-muted-foreground">
        no 4 play no external or internal play
      </Text>
      <Text className="text-caption leading-5 text-muted-foreground">
        {noSexOn
          ? "Free use is off. This boundary must be respected."
          : "Only she controls this status. Consent is always required."}
        {joined && !!noSex.updated && (
          <Text className="text-caption leading-5 text-secondary-foreground">
            {(noSex.on ? " Switched on " : " Switched off ") + shortDate(noSex.updated) + "."}
          </Text>
        )}
      </Text>
      {!readOnly && joined && stats && !desire.error && !desire.unavailable && (
        <SwitchStatistics count={stats.noSex} now={now} active={noSex.on} />
      )}
      {!readOnly && canSwitch && joined && (
        <View className="gap-2 rounded-2xl border border-border bg-card p-3">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1">
              <Text className="text-h6">Share switch statistics</Text>
              <Text className="text-caption text-muted-foreground">
                Track switch duration and frequency in both Lairs. Optional; not a measure of consent or an obligation.
              </Text>
            </View>
            <Toggle label="Share switch statistics" value={!!stats} disabled={disabled}
              onPress={() => setStatsSettingsOpen(true)} />
          </View>
          {!!stats && (
            <Text className="text-caption text-muted-foreground">
              Tracking since {shortDate(new Date(stats.since).toISOString())}. Includes time tracked after enabling.
            </Text>
          )}
          <Sheet open={statsSettingsOpen && canSwitch} onClose={() => setStatsSettingsOpen(false)}
            title={stats ? "Stop sharing statistics?" : "Share switch statistics?"}>
            <Text className="text-caption leading-5 text-muted-foreground">
              {stats
                ? "This stops tracking and clears the saved counters for both partners. Your switches stay unchanged."
                : "Both partners will see how often each switch is on and for how long. Tracking starts now. You can stop sharing and clear the counters at any time. Both phones should use the updated app."}
            </Text>
            <View className="self-start">
              <SmallButton icon="Check" label={stats ? "Stop and clear" : "Start tracking"}
                disabled={disabled} onPress={() => changeTracking(!stats)} />
            </View>
          </Sheet>
        </View>
      )}
      {wife && noSexOn && (
        <View className="gap-2 rounded-2xl border border-border bg-card p-3">
          <Text className="text-h6">Your husband’s Gooner menu is open.</Text>
          <Text className="text-caption text-muted-foreground">
            You can recommend play if you want. Your NO SEX boundary remains in effect.
          </Text>
          {canSwitch && (
            <View className="self-start">
              <SmallButton
                icon="Flame"
                label={recommended ? "Play recommended" : "Recommend play"}
                disabled={disabled || recommended}
                onPress={sendRecommendation}
              />
            </View>
          )}
        </View>
      )}
      {menuAvailable && (
        <View className="gap-2">
          <View className="self-start">
            <SmallButton icon="Flame" label="Gooner" onPress={() => setGoonerOpen(true)} />
          </View>
          <Sheet
            open={goonerOpen && !!menuAvailable}
            onClose={() => setGoonerOpen(false)}
            title="Gooner"
            eyebrow="NO SEX is active"
          >
            <Text className="text-caption leading-5 text-muted-foreground">
              Her NO SEX boundary remains in effect. Any personal activity is optional and your own choice.
            </Text>
            <View className="gap-2 rounded-2xl border border-border bg-card p-4">
              <Eyebrow>Recommendations</Eyebrow>
              <Text className="text-h6">
                {recommended ? "Your wife recommended play." : "No recommendation yet."}
              </Text>
              <Text className="text-caption text-muted-foreground">
                A recommendation is not a requirement or a change to her boundary.
              </Text>
            </View>
          </Sheet>
        </View>
      )}
      <ErrorBox message={a.error} />
      {!!a.message && (
        <Text className="text-caption leading-5 text-secondary-foreground">{a.message}</Text>
      )}
    </View>
    {!readOnly && joined && <HusbandCheckIn desire={desire} />}
    </View>
  );
}

function SwitchStatistics({ count, now, active }: { count: SwitchCount; now: number; active: boolean }) {
  // Do not display a stale running interval if an older client changed the switch.
  const consistent = (count.startedAt !== null) === active;
  const summary = summarizeSwitch(count, now);
  return (
    <View className="gap-2 rounded-2xl border border-border bg-card p-3">
      <Eyebrow>Switch statistics</Eyebrow>
      {consistent ? (
        <>
          <Text className="text-h5">{active ? formatSwitchDuration(summary.currentMs) + " on now" : "Not active"}</Text>
          <View className="flex-row flex-wrap gap-3">
            <View className="flex-1">
              <Text className="text-h6">{summary.count}</Text>
              <Text className="text-caption text-muted-foreground">Times on</Text>
            </View>
            <View className="flex-1">
              <Text className="text-h6">{formatSwitchDuration(summary.totalMs)}</Text>
              <Text className="text-caption text-muted-foreground">Total on</Text>
            </View>
            <View className="flex-1">
              <Text className="text-h6">{formatSwitchDuration(summary.averageMs)}</Text>
              <Text className="text-caption text-muted-foreground">Average</Text>
            </View>
          </View>
        </>
      ) : (
        <Text className="text-caption text-muted-foreground">Counters are out of sync. Use the updated app on both phones, or restart tracking.</Text>
      )}
    </View>
  );
}

/** "Oct 9, 9:41 PM" — short enough for the eyebrow line. */
function shortDate(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
