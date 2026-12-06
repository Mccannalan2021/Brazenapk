import React, { useEffect, useState } from "react";
import { router } from "expo-router";
import { Alert, Pressable, ScrollView, Switch, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as Notifications from "expo-notifications";
import { SafeAreaView } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import { Page, Heading, Text, Card, Section, Hint, ErrorBox, Action, Eyebrow } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { createVoiceProfile, deleteOwnVoiceProfile, generateDeadlineCode, loadCoupleSettings, manuallyLockPartnerApp, saveCoupleSettings, uploadVoiceSample } from "~/lib/bm/couple-experience";

const STAGES = [
  { id: "romantic_build_up", label: "Romantic build-up and flirting", group: "Build-up" },
  { id: "kissing_affection", label: "Kissing and affection", group: "Build-up" },
  { id: "touch_intimacy", label: "Touch and intimacy", group: "Play" },
  { id: "position_discovery", label: "Position discovery", group: "Play" },
  { id: "pacing_speed", label: "Pacing and speed changes", group: "Peak / anticipation" },
  { id: "edging_anticipation", label: "Edging and anticipation", group: "Peak / anticipation" },
  { id: "intimate_suggestions", label: "Intimate activity suggestions", group: "Play" },
  { id: "relaxation_aftercare", label: "Relaxation and aftercare", group: "Wind-down" },
] as const;
type Settings = {
  stages: string[];
  stageOrder: "manual" | "random";
  sessionMinutes: number;
  deadlineWarnings: number[];
  deadlineWarningsEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  deadlineLockEnabled: boolean;
  voiceGreetingEnabled: boolean;
  voiceSamplePath: string;
};
const DEFAULTS: Settings = {
  stages: STAGES.map((s) => s.id),
  stageOrder: "manual",
  sessionMinutes: 30,
  deadlineWarnings: [180, 120, 60, 0],
  deadlineWarningsEnabled: true,
  quietStart: "22:00",
  quietEnd: "07:00",
  deadlineLockEnabled: false,
  voiceGreetingEnabled: false,
  voiceSamplePath: "",
};

function ToggleRow({ label, value, onChange, detail }: { label: string; value: boolean; onChange: (v: boolean) => void; detail?: string }) {
  return (
    <View className="flex-row items-center gap-3 border-b border-border py-3">
      <View className="flex-1 gap-0.5">
        <Text className="text-body font-medium">{label}</Text>
        {!!detail && <Text className="text-caption text-muted-foreground">{detail}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} />
    </View>
  );
}

export function CoupleExperienceScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const role = bm.relationship?.role === "husband" ? "husband" : "wife";
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [deadlineCode, setDeadlineCode] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [manualLockBusy, setManualLockBusy] = useState(false);
  const [voiceCloneConsent, setVoiceCloneConsent] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [voiceDeleteBusy, setVoiceDeleteBusy] = useState(false);

  useEffect(() => {
    if (!uid || !rid) return;
    let live = true;
    void loadCoupleSettings(rid, uid)
      .then((settingsData) => {
        if (!live) return;
        if (settingsData && typeof settingsData === "object") {
          const x = settingsData as Partial<Settings>;
          setSettings({
            ...DEFAULTS, ...x,
            stages: Array.isArray(x.stages) ? x.stages.filter((v): v is string => typeof v === "string" && STAGES.some(s => s.id === v)) : DEFAULTS.stages,
          });
        }
      }).catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not load your preferences."); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [uid, rid]);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    setSaved(false);
  };
  const toggleStage = (id: string) => {
    const next = settings.stages.includes(id) ? settings.stages.filter(x => x !== id) : [...settings.stages, id];
    update("stages", next);
  };
  const save = async () => {
    if (!uid || !rid) return;
    setSaving(true); setError(""); setSaved(false);
    try {
      await saveCoupleSettings(rid, uid, settings as unknown as import("~/lib/bm-database").Json);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save preferences.");
    } finally { setSaving(false); }
  };

  const uploadVoice = async () => {
    if (!uid || !rid) return;
    const picked = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true, multiple: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    if (asset.size && asset.size > 25 * 1024 * 1024) {
      setError("Choose an audio sample smaller than 25 MB.");
      return;
    }
    setError("");
    try {
      const response = await fetch(asset.uri);
      const bytes = await response.arrayBuffer();
      const ext = (asset.name.split(".").pop() || "m4a").replace(/[^a-z0-9]/gi, "").toLowerCase() || "m4a";
      const path = `${rid}/${uid}/${randomUUID()}.${ext}`;
      await uploadVoiceSample(rid, uid, path, bytes, asset.mimeType || "audio/mp4");
      const nextSettings = { ...settings, voiceSamplePath: path };
      setSettings(nextSettings);
      await saveCoupleSettings(rid, uid, nextSettings as unknown as import("~/lib/bm-database").Json);
      if (voiceCloneConsent) {
        const result = await createVoiceProfile(rid, path);
        setVoiceStatus(result.message);
        Alert.alert("Voice setup", result.message);
      } else {
        setVoiceStatus("Private sample uploaded. Voice cloning is not active until you approve it here.");
        Alert.alert("Voice sample uploaded", "Your sample is private. No voice clone was created because you have not approved cloning.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Voice sample upload failed.");
    }
  };

  const previewGreeting = role === "husband" ? "Hello, wife." : "Hello, husband.";
  const deleteVoice = async () => {
    setVoiceDeleteBusy(true); setError("");
    try {
      await deleteOwnVoiceProfile(rid);
      update("voiceSamplePath", "");
      setVoiceStatus("Your voice profile and private sample were deleted.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not delete your voice profile."); }
    finally { setVoiceDeleteBusy(false); }
  };

  const manuallyLock = async () => {
    setManualLockBusy(true); setError("");
    try {
      await manuallyLockPartnerApp();
      Alert.alert("App lockdown activated", "The partner app will show its full-screen keypad the next time it checks in. The phone itself is not locked.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not activate app lockdown.");
    } finally { setManualLockBusy(false); }
  };

  const createUnlockCode = async () => {
    setCodeBusy(true); setError(""); setDeadlineCode("");
    try { const code = await generateDeadlineCode(); if (!code) throw new Error("No active deadline lock was found."); setDeadlineCode(code); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not generate an unlock code."); }
    finally { setCodeBusy(false); }
  };

  const scheduleTest = async () => {
    const permission = await Notifications.requestPermissionsAsync();
    if (permission.status !== "granted") {
      setError("Allow notifications in your phone settings to test a reminder.");
      return;
    }
    await Notifications.scheduleNotificationAsync({
      content: { title: "Brazen · Deadline test", body: "Your deadline reminder settings are ready to configure.", sound: true },
      trigger: null,
    });
  };

  return (
    <Page>
      <SafeAreaView className="flex-1">
        <ScrollView contentContainerClassName="gap-5 px-4 pb-12">
          <Heading eyebrow="US · SHARED EXPERIENCE" title="Live Play & controls" subtitle="Build the experience together. Every stage is optional, and either partner can pause or stop at any time." />
          {error ? <ErrorBox message={error} /> : null}
          <Section title="Live Play journey">
            <Card>
              <Eyebrow>CHOOSE YOUR STAGES</Eyebrow>
              {STAGES.map((stage) => (
                <ToggleRow key={stage.id} label={stage.label} detail={stage.group} value={settings.stages.includes(stage.id)} onChange={() => toggleStage(stage.id)} />
              ))}
              <Hint>Choose any combination. A climax or orgasm is never required. Prompts remain non-graphic and partner-led.</Hint>
              <View className="flex-row flex-wrap gap-2">
                <Pressable onPress={() => update("stageOrder", "manual")} className={`rounded-full px-4 py-2 ${settings.stageOrder === "manual" ? "bg-primary" : "bg-muted"}`}><Text>Manual order</Text></Pressable>
                <Pressable onPress={() => update("stageOrder", "random")} className={`rounded-full px-4 py-2 ${settings.stageOrder === "random" ? "bg-primary" : "bg-muted"}`}><Text>Random order</Text></Pressable>
              </View>
              <Text className="text-caption text-muted-foreground">Session length: {settings.sessionMinutes} minutes</Text>
              <View className="flex-row gap-2">
                {[15, 30, 45, 60, 90].map((n) => <Pressable key={n} onPress={() => update("sessionMinutes", n)} className={`rounded-xl px-3 py-2 ${settings.sessionMinutes === n ? "bg-primary" : "bg-muted"}`}><Text>{n}m</Text></Pressable>)}
              </View>
            </Card>
          </Section>
          <Section title="Partner voice">
            <Card>
              <Text className="text-body">Greeting preview: “{previewGreeting}”</Text>
              <ToggleRow label="Play a partner greeting when the app opens" value={settings.voiceGreetingEnabled} onChange={(v) => update("voiceGreetingEnabled", v)} detail="Each person controls greetings on their own device." />
              <ToggleRow label="I confirm this is my own voice and approve cloning for private partner greetings" value={voiceCloneConsent} onChange={setVoiceCloneConsent} detail="This consent applies only to your own voice profile. Your partner must approve their own voice separately." />
              <Action label={settings.voiceSamplePath ? "Replace my voice sample" : "Upload my voice sample"} icon="Mic" secondary onPress={() => void uploadVoice()} />
              {settings.voiceSamplePath ? <Action label={voiceDeleteBusy ? "Deleting…" : "Delete my voice profile and sample"} icon="Trash2" danger disabled={voiceDeleteBusy} onPress={() => Alert.alert("Delete your voice profile?", "This permanently removes your voice clone and uploaded sample from the connected services.", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void deleteVoice() }])} /> : null}
              {voiceStatus ? <Text className="text-caption text-muted-foreground">{voiceStatus}</Text> : null}
              <Hint>Only upload your own voice. For a good Instant Voice Clone, use a clean 1–2 minute sample with no music, other speakers or background noise. Samples are stored privately. Provider verification may be required before a voice can be used.</Hint>
            </Card>
          </Section>
          <Section title="Notifications">
            <Card>
              <Text className="text-body">Notification categories are managed in Preferences, where each switch is connected to the existing backend delivery rules.</Text>
              <Text className="text-caption text-muted-foreground">Tasks also covers private role-play messages. Partner updates, Live Play, journals and family-planning notifications have their own existing category controls. Deadline warnings are configured separately below.</Text>
              <Action label="Open notification preferences" icon="Bell" secondary onPress={() => router.push("/preferences")} />
              <Action label="Send a test notification" icon="BellRing" secondary onPress={() => void scheduleTest()} />
            </Card>
          </Section>
          <Section title="Deadline Lockdown">
            <Card>
              <ToggleRow label="Enable app-only deadline keypad" value={settings.deadlineLockEnabled} onChange={(v) => update("deadlineLockEnabled", v)} detail="Requires both partners to opt in before a lock can activate." />
              <ToggleRow label="Send local deadline warnings" value={settings.deadlineWarningsEnabled} onChange={(v) => update("deadlineWarningsEnabled", v)} detail="Uses this phone's notification permission; does not send a partner push." />
              <Text className="text-caption text-muted-foreground">Local warning schedule: 3 hours, 2 hours, 1 hour and at the deadline. The full-screen keypad is an in-app gate only, never a device lock.</Text>
              <Text className="text-caption text-muted-foreground">Quiet hours (local time)</Text>
              <View className="flex-row gap-3">
                <TextInput value={settings.quietStart} onChangeText={(v) => update("quietStart", v)} placeholder="22:00" className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-foreground" />
                <TextInput value={settings.quietEnd} onChangeText={(v) => update("quietEnd", v)} placeholder="07:00" className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-foreground" />
              </View>
              <Hint>The husband’s one-time code expires after five minutes. The locked partner always has an independent emergency exit. Both partners must enable the keypad setting on their own accounts.</Hint>
              {role === "husband" ? <>
                <Action label={manualLockBusy ? "Activating…" : "Manually lock partner app now"} icon="Lock" danger disabled={manualLockBusy || !settings.deadlineLockEnabled} onPress={() => void manuallyLock()} />
                <Action label={codeBusy ? "Generating…" : "Generate wife's one-time unlock code"} icon="KeyRound" secondary disabled={codeBusy || !settings.deadlineLockEnabled} onPress={() => void createUnlockCode()} />
              </> : null}
              {deadlineCode ? <View className="items-center gap-2 rounded-2xl border border-primary/40 bg-background p-4"><Eyebrow>ONE-TIME CODE · 5 MINUTES</Eyebrow><Text className="text-h1 tracking-[8px]">{deadlineCode}</Text><Text className="text-caption text-muted-foreground">Share this privately with your partner. It works once and then expires.</Text></View> : null}
            </Card>
          </Section>
          <Action label={saving ? "Saving…" : saved ? "Saved" : "Save my settings"} icon="Save" disabled={saving || loading} onPress={() => void save()} />
          {saved ? <Text className="text-caption text-tertiary">Your settings are saved to your private partner profile.</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </Page>
  );
}
