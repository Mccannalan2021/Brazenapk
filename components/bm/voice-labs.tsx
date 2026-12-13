import React, { useEffect, useState } from "react";
import { ScrollView, TextInput, View, Pressable, ActivityIndicator } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { VideoView, useVideoPlayer } from "expo-video";
import { Page, Heading, Text, Card, Section, Hint, ErrorBox, Action, Eyebrow } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { supabase } from "~/lib/bm/client";
import { loadCoupleSettings } from "~/lib/bm/couple-experience";

type Preview = { generated_voice_id: string; preview_url: string; media_type?: string };
type SavedVoice = { voiceId: string; name: string; description: string; language: string; createdAt?: string; createdBy: string };

let activePreviewPlayer: { pause: () => void } | null = null;

function AudioPreview({ uri, label = "Play voice preview" }: { uri: string; label?: string }) {
  const player = useVideoPlayer(uri, (instance) => { instance.loop = false; });
  useEffect(() => () => {
    player.pause();
    if (activePreviewPlayer === player) activePreviewPlayer = null;
  }, [player]);
  const play = () => {
    if (activePreviewPlayer && activePreviewPlayer !== player) activePreviewPlayer.pause();
    activePreviewPlayer = player;
    player.currentTime = 0;
    player.play();
  };
  const stop = () => {
    player.pause();
    if (activePreviewPlayer === player) activePreviewPlayer = null;
  };
  return (
    <View className="flex-row items-center gap-2">
      <VideoView player={player} style={{ width: 1, height: 1, opacity: 0 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={play}
        className="self-start rounded-xl border border-primary/40 px-3 py-2">
        <Text className="text-body font-semibold">{label}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Stop voice preview" onPress={stop}
        className="self-start rounded-xl border border-border px-3 py-2">
        <Text className="text-body font-semibold">Stop</Text>
      </Pressable>
    </View>
  );
}

export function VoiceLabsScreen() {
  const bm = useBM();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sample, setSample] = useState("Hello. I'm here with you. Let's make tonight feel a little more special.");
  const [language, setLanguage] = useState("en");
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [selected, setSelected] = useState("");
  const [savedVoices, setSavedVoices] = useState<SavedVoice[]>([]);
  const [savedPreviewUrls, setSavedPreviewUrls] = useState<Record<string, string>>({});
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";

  const refreshSavedVoices = async () => {
    if (!rid || !uid) return;
    const raw = await loadCoupleSettings(rid, uid);
    const settings = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const values = Array.isArray(settings.voiceLabCharacters) ? settings.voiceLabCharacters : [];
    setSavedVoices(values.filter((item): item is SavedVoice =>
      !!item && typeof item === "object" &&
      typeof (item as SavedVoice).voiceId === "string" &&
      typeof (item as SavedVoice).name === "string" &&
      typeof (item as SavedVoice).createdBy === "string" &&
      (item as SavedVoice).createdBy === uid
    ));
  };

  useEffect(() => {
    let alive = true;
    if (!rid || !uid) { setSavedVoices([]); return; }
    void loadCoupleSettings(rid, uid).then((raw) => {
      if (!alive) return;
      const settings = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const values = Array.isArray(settings.voiceLabCharacters) ? settings.voiceLabCharacters : [];
      setSavedVoices(values.filter((item): item is SavedVoice =>
        !!item && typeof item === "object" &&
        typeof (item as SavedVoice).voiceId === "string" &&
        typeof (item as SavedVoice).name === "string" &&
        typeof (item as SavedVoice).createdBy === "string" &&
        (item as SavedVoice).createdBy === uid
      ));
    }).catch(() => { if (alive) setSavedVoices([]); });
    return () => { alive = false; };
  }, [rid, uid]);

  const design = async () => {
    setError(""); setNotice(""); setPreviews([]); setSelected("");
    if (!rid || !uid) return setError("Connect your partner account before creating characters.");
    if (description.trim().length < 20) return setError("Describe the character's voice in at least 20 characters.");
    if (sample.trim().length < 100 || sample.trim().length > 1000) return setError("The preview line must be between 100 and 1,000 characters.");
    if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language.trim())) return setError("Use a language code such as en, fr or en-CA.");
    setBusy(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("design-character-voice", {
        body: { relationshipId: rid, voiceDescription: description.trim(), previewText: sample.trim(), language: language.trim() },
      });
      if (fnError) throw fnError;
      if (!Array.isArray(data?.previews) || data.previews.length === 0) throw new Error(data?.error || "No voice previews were returned.");
      const playable = data.previews.filter((p: Preview) => typeof p.generated_voice_id === "string" && typeof p.preview_url === "string");
      if (!playable.length) throw new Error("The voice previews could not be prepared for playback.");
      setPreviews(playable);
      setSelected(playable[0].generated_voice_id);
      setNotice("Three voice concepts are ready. Play each preview, then choose one to save.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not design the voice."); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("save-character-voice", {
        body: { relationshipId: rid, generatedVoiceId: selected, name: name.trim() || "New character", description: description.trim(), language: language.trim() },
      });
      if (fnError) throw fnError;
      if (!data?.savedVoiceId) throw new Error(data?.error || "The voice could not be saved.");
      await refreshSavedVoices();
      setNotice(`Saved “${data.name}” to your private Voice Labs library.`);
      setPreviews([]); setSelected(""); setName(""); setDescription("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the voice."); }
    finally { setBusy(false); }
  };

  const playSavedVoice = async (voice: SavedVoice) => {
    setError(""); setPreviewBusy(voice.voiceId);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("preview-character-voice", {
        body: { relationshipId: rid, voiceId: voice.voiceId },
      });
      if (fnError) throw fnError;
      if (typeof data?.url !== "string") throw new Error(data?.error || "The preview could not be created.");
      setSavedPreviewUrls((current) => ({ ...current, [voice.voiceId]: data.url }));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not preview the saved voice."); }
    finally { setPreviewBusy(null); }
  };

  return (
    <Page>
      <SafeAreaView className="flex-1">
        <ScrollView contentContainerClassName="gap-5 px-4 pb-12">
          <Heading eyebrow="US · CREATIVE STUDIO" title="Custom Voice Studio" subtitle="Design fictional AI character voices, preview them, and keep your partner's personal voice profile separate." />
          {error ? <ErrorBox message={error} /> : null}
          {notice ? <Card><Text className="text-body">{notice}</Text></Card> : null}
          <Section title="Create an AI character">
            <Card>
              <View className="gap-3 rounded-2xl border p-4" style={{backgroundColor:"#190e16",borderColor:"#654054"}}>
              <Text className="text-h3" style={{color:"#e8bd91"}}>Create your narrator</Text>
              <Eyebrow>CHARACTER PROFILE</Eyebrow>
              <Text className="text-caption text-muted-foreground">Create fictional narrators, hosts and characters. Do not imitate a real person's voice or identity without permission.</Text>
              <TextInput value={name} onChangeText={setName} placeholder="Character name (e.g. Nova)" placeholderTextColor="#888" className="rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <TextInput value={description} onChangeText={setDescription} multiline maxLength={1000} placeholder="Describe the sound: adult, warm low voice, relaxed pace, playful confidence, clear Canadian English accent…" placeholderTextColor="#888" className="min-h-24 rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Text className="text-caption text-muted-foreground">Preview language (ISO code)</Text>
              <TextInput value={language} onChangeText={setLanguage} autoCapitalize="none" placeholder="en" className="rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Text className="text-caption text-muted-foreground">The line the voice will speak (100–1,000 characters)</Text>
              <TextInput value={sample} onChangeText={setSample} multiline maxLength={1000} className="min-h-28 rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Action label={busy ? "Creating previews…" : "Design 3 voice concepts"} icon="WandSparkles" disabled={busy} onPress={() => void design()} />
              {busy ? <ActivityIndicator /> : null}
              </View>
            </Card>
          </Section>
          {previews.length ? <Section title="Listen and choose">
            <Card>
              {previews.map((preview, index) => (
                <View key={preview.generated_voice_id} className="gap-2 rounded-xl border border-border p-3">
                  <Pressable onPress={() => setSelected(preview.generated_voice_id)} className="flex-row items-center justify-between">
                    <Text className="text-body font-semibold">Voice concept {index + 1}</Text>
                    <Text className="text-caption text-muted-foreground">{selected === preview.generated_voice_id ? "Selected" : "Select"}</Text>
                  </Pressable>
                  <AudioPreview uri={preview.preview_url} />
                </View>
              ))}
              <Action label={busy ? "Saving…" : "Save selected character voice"} icon="Save" disabled={busy || !selected} onPress={() => void save()} />
              <Hint>Generating previews uses ElevenLabs credits. Preview links expire after five minutes.</Hint>
            </Card>
          </Section> : null}
          <Section title="Your saved character voices">
            <Card>
              {savedVoices.length ? savedVoices.map((voice) => (
                <View key={voice.voiceId} className="gap-2 border-b border-border py-3">
                  <Text className="text-body font-semibold">{voice.name}</Text>
                  <Text className="text-caption text-muted-foreground">{voice.description}</Text>
                  <Text className="text-caption text-muted-foreground">Language: {voice.language}</Text>
                  {savedPreviewUrls[voice.voiceId]
                    ? <AudioPreview uri={savedPreviewUrls[voice.voiceId]} label="Play saved voice" />
                    : <Action label={previewBusy === voice.voiceId ? "Preparing preview…" : "Preview saved voice"} icon="Play" secondary disabled={previewBusy !== null} onPress={() => void playSavedVoice(voice)} />}
                </View>
              )) : <Text className="text-caption text-muted-foreground">Your saved character voices will appear here.</Text>}
              <Hint>Saved characters are private to your account. A partner cannot edit or delete your character voices.</Hint>
            </Card>
          </Section>
          <Section title="Your private voices">
            <Card>
              <Text className="text-body font-medium">Husband and wife voice profiles</Text>
              <Text className="text-caption text-muted-foreground">Each partner uploads and approves only their own recording in Live Play & controls. Voice Labs does not let one partner clone the other's voice without their own approval.</Text>
              <Action label="Open partner voice setup" icon="Mic" secondary onPress={() => router.push("/experience")} />
            </Card>
          </Section>
          <Hint>ElevenLabs processes voice generation. Do not upload another person's voice unless they have explicitly approved it. Personal voice cloning always requires the voice owner's own consent.</Hint>
        </ScrollView>
      </SafeAreaView>
    </Page>
  );
}
