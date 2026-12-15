import React from "react";
import { View } from "react-native";
import { ErrorBox, Eyebrow, SmallButton, Text, useAction } from "./ui";
import { LevelSlider } from "./good-girl";
import { useBM } from "~/lib/bm/provider";
import { useDesire, patchDesireAnswers } from "~/lib/bm/desire";
import { checkInKey } from "~/lib/bm/check-in";

export function HusbandCheckIn({ desire }: { desire: ReturnType<typeof useDesire> }) {
  const bm = useBM();
  const a = useAction();
  const rid = bm.relationship?.relationship_id ?? "";
  const husband = bm.relationship?.role === "husband";
  const wife = bm.relationship?.role === "wife";
  const key = checkInKey(rid) + "/husband_deprivation_level";
  const raw = (husband ? desire.mine : desire.theirs)?.answers?.[key];
  const parsed = Number(raw);
  const saved = Number.isInteger(parsed) && parsed >= 1 && parsed <= 100 ? parsed : null;
  const [draft, setDraft] = React.useState<number | null>(null);
  const [hidden, setHidden] = React.useState(false);
  React.useEffect(() => { setDraft(null); setHidden(false); }, [rid, desire.me]);
  const shown = husband ? draft ?? saved : saved;
  const value = shown ?? 1;
  const face = value <= 10 ? "😌" : value <= 25 ? "😐" : value <= 40 ? "😕" : value <= 55 ? "😟" : value <= 70 ? "😰" : value <= 85 ? "😣" : value <= 95 ? "😫" : "😩";
  const disabled = a.busy || desire.loading || desire.unavailable || !!desire.error;
  const save = (next: number | null) => void a.run(async () => {
    if (!husband || !desire.me || !rid || disabled) return;
    await patchDesireAnswers(desire.me, { [key]: next === null ? null : String(Math.max(1, Math.min(100, Math.round(next)))) });
    await desire.reload();
    setDraft(null);
  });
  if (!rid || !bm.relationship?.partner_joined || (!husband && !wife) || !desire.ready || desire.unavailable || desire.error) return null;
  if (wife && hidden) return (
    <View className="self-start">
      <SmallButton icon="Heart" label="Show husband’s check-in" onPress={() => setHidden(false)} />
    </View>
  );
  return (
    <View className="gap-3 rounded-3xl border border-border bg-card p-4">
      <Eyebrow>{husband ? "My deprivation level" : "How deprived is your husband?"}</Eyebrow>
      <View className="flex-row items-center justify-between">
        <Text className="text-h3">{shown === null ? "Not shared" : face}</Text>
        <Text className="text-h3">{shown === null ? "—" : shown + "/100"}</Text>
      </View>
      {husband ? (
        <>
          <LevelSlider min={1} step={1} value={value} label="My self-reported level" onDrag={setDraft} onCommit={setDraft} />
          <View className="flex-row flex-wrap gap-2">
            <SmallButton icon="Check" label="Share level" disabled={disabled} onPress={() => save(value)} />
            <SmallButton icon="X" label="Clear" disabled={disabled || (saved === null && draft === null)} onPress={() => save(null)} />
          </View>
        </>
      ) : (
        <>
          {shown !== null && <View className="h-3 overflow-hidden rounded-full bg-muted" accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 100, now: value }}>
            <View className="h-full rounded-full bg-tertiary" style={{ width: `${value}%` }} />
          </View>}
          <View className="self-start"><SmallButton icon="X" label="Hide for now" onPress={() => setHidden(true)} /></View>
        </>
      )}
      <Text className="text-caption text-muted-foreground">
        {husband ? "Set and share your own feeling whenever you choose." : "Self-reported by your husband. No response is expected."}
        {" "}This does not change either switch or anyone’s boundaries.
      </Text>
      <ErrorBox message={a.error} />
    </View>
  );
}
