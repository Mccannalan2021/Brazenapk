import React, { useState } from "react";
import { ScrollView, TextInput, View, Pressable, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Page, Heading, Text, Card, Section, Hint, ErrorBox, Action, Eyebrow } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { supabase } from "~/lib/bm/client";

type Preview = { generated_voice_id: string; audio_base_64?: string; media_type?: string };
export function VoiceLabsScreen() {
  const bm = useBM();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sample, setSample] = useState("Hello. I'm here with you. Let's make tonight feel a little more special.");
  const [language, setLanguage] = useState("en");
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";

  const design = async () => {
    setError(""); setNotice(""); setPreviews([]); setSelected("");
    if (!rid || !uid) return setError("Connect your partner account before creating shared characters.");
    if (description.trim().length < 20) return setError("Describe the character's voice in at least 20 characters.");
    if (sample.trim().length < 100 || sample.trim().length > 1000) return setError("The preview line must be between 100 and 1,000 characters.");
    if (!language.trim()) return setError("Enter the language code, such as en, fr or es.");
    setBusy(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("design-character-voice", {
        body: { relationshipId: rid, voiceDescription: description.trim(), previewText: sample.trim(), language: language.trim().toLowerCase() },
      });
      if (fnError) throw fnError;
      if (!Array.isArray(data?.previews) || data.previews.length === 0) throw new Error(data?.error || "No voice previews were returned.");
      setPreviews(data.previews);
      setSelected(data.previews[0].generated_voice_id);
      setNotice("Three voice concepts are ready. Choose one to save to your shared Voice Labs library.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not design the voice."); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("save-character-voice", {
        body: { relationshipId: rid, generatedVoiceId: selected, name: name.trim() || "New character", description: description.trim(), language },
      });
      if (fnError) throw fnError;
      if (!data?.savedVoiceId) throw new Error(data?.error || "The voice could not be saved.");
      setNotice(`Saved “${data.name}” to your shared Voice Labs library.`);
      setPreviews([]); setSelected(""); setName(""); setDescription("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the voice."); }
    finally { setBusy(false); }
  };

  return (
    <Page>
      <SafeAreaView className="flex-1">
        <ScrollView contentContainerClassName="gap-5 px-4 pb-12">
          <Heading eyebrow="US · CREATIVE STUDIO" title="Voice Labs" subtitle="Design AI characters, keep your partner voices private, and choose which voice speaks in each Brazen experience." />
          {error ? <ErrorBox message={error} /> : null}
          {notice ? <Card><Text className="text-body">{notice}</Text></Card> : null}
          <Section title="Create an AI character">
            <Card className="gap-3">
              <Eyebrow>CHARACTER PROFILE</Eyebrow>
              <Text className="text-caption text-muted-foreground">Give the character a name and describe the voice, not a real person's identity. You can create fictional narrators, hosts and characters.</Text>
              <TextInput value={name} onChangeText={setName} placeholder="Character name (e.g. Nova)" placeholderTextColor="#888" className="rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <TextInput value={description} onChangeText={setDescription} multiline maxLength={1000} placeholder="Describe the sound: adult, warm low voice, relaxed pace, playful confidence, clear Canadian English accent…" placeholderTextColor="#888" className="min-h-24 rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Text className="text-caption text-muted-foreground">Preview language (ISO code)</Text>
              <TextInput value={language} onChangeText={setLanguage} autoCapitalize="none" placeholder="en" className="rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Text className="text-caption text-muted-foreground">The line the voice will speak (100–1,000 characters)</Text>
              <TextInput value={sample} onChangeText={setSample} multiline maxLength={1000} className="min-h-28 rounded-xl border border-border bg-background px-3 py-3 text-foreground" />
              <Action label={busy ? "Creating previews…" : "Design 3 voice concepts"} icon="WandSparkles" disabled={busy} onPress={() => void design()} />
              {busy ? <ActivityIndicator /> : null}
            </Card>
          </Section>
          {previews.length ? <Section title="Choose your character voice">
            <Card className="gap-3">
              {previews.map((p, i) => <Pressable key={p.generated_voice_id} onPress={() => setSelected(p.generated_voice_id)} className={`rounded-xl border p-4 ${selected === p.generated_voice_id ? "border-primary bg-primary/10" : "border-border"}`}>
                <Text className="text-body font-semibold">Voice concept {i + 1}</Text>
                <Text className="text-caption text-muted-foreground">{selected === p.generated_voice_id ? "Selected" : "Tap to select this voice"}</Text>
              </Pressable>)}
              <Action label={busy ? "Saving…" : "Save selected character voice"} icon="Save" disabled={busy || !selected} onPress={() => void save()} />
              <Hint>Generating previews uses ElevenLabs credits. Saving keeps one selected voice; unused previews are discarded.</Hint>
            </Card>
          </Section> : null}
          <Section title="Your private voices">
            <Card className="gap-2">
              <Text className="text-body font-medium">Husband and wife voice profiles</Text>
              <Text className="text-caption text-muted-foreground">Each partner uploads and approves only their own recording in Live Play & controls. Voice Labs does not let one partner clone the other's voice without their own approval.</Text>
              <Action label="Open partner voice setup" icon="Mic" secondary onPress={() => { const { router } = require("expo-router"); router.push("/experience"); }} />
            </Card>
          </Section>
          <Hint>Character voices are fictional. Do not use a real person's identity or voice without their permission. The app will keep voice IDs and settings within your linked relationship; ElevenLabs processes generation on its service.</Hint>
        </ScrollView>
      </SafeAreaView>
    </Page>
  );
}
