import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, Pressable, TextInput, View } from "react-native";
import { useNavigation } from "expo-router";
import { promptOrder } from "~/lib/bm/prompt-order";
import { Action, Card, Eyebrow, Hint, NavigationRow, Text } from "./ui";

const MidnightStudio = React.lazy(() => import("./midnight-studio").then(m=>({default:m.MidnightStudio})));

const experiences = [
  { name: "Morning Spark", emoji: "☀️", detail: "Start the day together", minutes: 10, cues: ["Share one thing you are looking forward to today.", "Make your partner a cup of their favorite drink.", "Choose a little moment to reconnect later."] },
  { name: "Midday Connection", emoji: "💌", detail: "A quick moment for two", minutes: 5, cues: ["Send each other a thoughtful compliment.", "Share a favorite memory from this week.", "Ask what would make the rest of the day easier."] },
  { name: "Flirt & Play", emoji: "✨", detail: "Lighthearted surprises", minutes: 15, cues: ["Invent a silly nickname for each other.", "Choose a song that reminds you of your partner.", "Take turns asking a playful question."] },
  { name: "Date Night", emoji: "🌹", detail: "Make the evening yours", minutes: 30, cues: ["Plan your perfect imaginary date together.", "Take turns sharing a favorite memory.", "Pick a song and dance together if you both want to."] },
  { name: "Slow Connection", emoji: "🕯️", detail: "Unhurried time together", minutes: 20, cues: ["Check in about what feels comfortable today.", "Sit together quietly for a moment.", "Share one thing you appreciate about each other."] },
  { name: "Mystery Box", emoji: "🎲", detail: "Random shared challenges", minutes: 15, cues: ["Choose a mystery song for your partner.", "Try a two-minute drawing challenge.", "Each choose a small surprise for the other."] },
  { name: "Midnight Ritual", emoji: "🌙", detail: "A private evening ritual", minutes: 30, cues: ["Dim the lights if you both prefer.", "Share something you have been meaning to say.", "Choose how you would both like to spend this time."] },
  { name: "Wind Down", emoji: "🤍", detail: "Rest and reconnect", minutes: 10, cues: ["Take a water break together.", "Ask what would help your partner feel cared for.", "Share a good moment and settle in for the night."] },
] as const;
const CUSTOM = experiences.length;
const soloCues = [
  ["Choose one thing to look forward to today.", "Make yourself a favorite drink.", "Choose a small goal for today."],
  ["Write down something you appreciate about yourself.", "Take a water break.", "Choose one thing that could make your day easier."],
  ["Invent a funny nickname for today.", "Pick a song that matches your mood.", "Try a quick creative challenge."],
  ["Plan an evening just for you.", "Recall a favorite memory.", "Pick a song and enjoy it."],
  ["Check in with how you feel.", "Sit quietly for a moment.", "Write down something you appreciate."],
  ["Choose a mystery song.", "Try a two-minute drawing challenge.", "Choose a small surprise for yourself."],
  ["Make your space comfortable.", "Write down a thought you've been meaning to explore.", "Choose how you want to spend your time."],
  ["Take a water break.", "Choose something that helps you feel rested.", "Recall a good moment from today."],
] as const;
const music = [
  { name: "Spotify", url: "https://open.spotify.com/" },
  { name: "Apple Music", url: "https://music.apple.com/" },
  { name: "YouTube Music", url: "https://music.youtube.com/" },
] as const;
const styles = ["Gentle", "Playful", "Direct"] as const;
type GuideStyle = typeof styles[number];
function suggestedIndex() {
  const hour = new Date().getHours();
  return hour < 6 ? 6 : hour < 11 ? 0 : hour < 16 ? 1 : hour < 19 ? 2 : hour < 22 ? 3 : 7;
}

export function GuidedExperiences() {
  const [selected, setSelected] = useState(suggestedIndex);
  const [minutes, setMinutes] = useState<number>(() => experiences[selected].minutes);
  const [timed, setTimed] = useState(true);
  const [random, setRandom] = useState(true);
  const [guide, setGuide] = useState<GuideStyle>("Gentle");
  const [musicChoice, setMusicChoice] = useState<number>(0);
  const navigation = useNavigation();
  const [solo, setSolo] = useState(false);
  const [firstReady, setFirstReady] = useState(false);
  const [secondReady, setSecondReady] = useState(false);
  const ready = firstReady && (solo || secondReady);
  const resetReady = useCallback(() => {
    setFirstReady(false);
    setSecondReady(false);
  }, []);
  const [phase, setPhase] = useState<"lobby" | "setup" | "active" | "paused" | "ended">("lobby");
  const [cue, setCue] = useState(0);
  const upcomingCues = useRef<number[]>([]);
  const pausedMs = useRef(0);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState("");
  const deadline = useRef<number | null>(null);
  const [customName, setCustomName] = useState("");
  const [customCategories, setCustomCategories] = useState<number[]>([]);
  const [customText, setCustomText] = useState("");
  const [customMinutes, setCustomMinutes] = useState("");
  const isCustom = selected === CUSTOM;
  const ownCues = customText.split("\n").map(line => line.trim()).filter(Boolean).slice(0, 30);
  const customCues = Array.from(new Set([...customCategories.flatMap(i => [...(solo ? soloCues[i] : experiences[i].cues)]), ...ownCues]));
  const preset = isCustom
    ? { name: customName.trim() || "Custom Studio", emoji: "🎛️", cues: customCues }
    : { ...experiences[selected], cues: solo ? soloCues[selected] : experiences[selected].cues };
  const effectiveMinutes = isCustom && customMinutes !== "" ? Number(customMinutes) : minutes;
  const validDuration = !timed || (Number.isInteger(effectiveMinutes) && effectiveMinutes >= 1 && effectiveMinutes <= 180);
  const canStart = preset.cues.length > 0 && validDuration;
  function toggleCategory(index: number) {
    setCustomCategories(prev => prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]);
    resetReady();
  }
  function moveCategory(index: number, direction: -1 | 1) {
    setCustomCategories(prev => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    resetReady();
  }
  const running = phase === "active" || phase === "paused";

  useEffect(() => {
    if (phase !== "active" || !timed) return;
    const tick = () => {
      if (deadline.current === null) return;
      const seconds = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) { deadline.current = null; setPhase("ended"); }
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [phase, timed]);

  const pause = useCallback(() => {
    resetReady();
    const end = deadline.current;
    if (end !== null) {
      pausedMs.current = Math.max(0, end - Date.now());
      setRemaining(Math.ceil(pausedMs.current / 1000));
      deadline.current = null;
    }
    const expired = end !== null && pausedMs.current === 0;
    setPhase(current => current === "active" ? (expired ? "ended" : "paused") : current);
  }, [resetReady]);

  useEffect(() => {
    const removeBlur = navigation.addListener("blur", pause);
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") pause();
    });
    return () => { removeBlur(); sub.remove(); };
  }, [navigation, pause]);

  function select(index: number) {
    setSelected(index); setMinutes(index === CUSTOM ? 30 : experiences[index].minutes); setCustomMinutes(""); resetReady();
  }
  function start() {
    if (!ready || !canStart) return;
    upcomingCues.current = promptOrder(preset.cues.length, random);
    setCue(upcomingCues.current.shift()!);
    setRemaining(timed ? effectiveMinutes * 60 : 0);
    pausedMs.current = 0;
    deadline.current = timed ? Date.now() + effectiveMinutes * 60000 : null;
    resetReady(); setPhase("active");
  }
  function resume() {
    if (!ready || phase !== "paused") return;
    if (timed && pausedMs.current <= 0) { setPhase("ended"); return; }
    deadline.current = timed ? Date.now() + pausedMs.current : null;
    resetReady(); setPhase("active");
  }
  function stop() {
    deadline.current = null; pausedMs.current = 0; resetReady(); setPhase("ended");
  }
  function nextCue() {
    const count = preset.cues.length;
    if (count <= 1) return;
    if (!upcomingCues.current.length) upcomingCues.current = promptOrder(count, random, cue);
    setCue(upcomingCues.current.shift()!);
  }
  async function openMusic() {
    setError("");
    resetReady();
    try { await Linking.openURL(music[musicChoice].url); }
    catch { setError("Could not open the music service."); }
  }
  async function openBluetoothSettings() {
    setError("");
    resetReady();
    if (Platform.OS !== "android") return;
    try {
      await Linking.sendIntent("android.settings.BLUETOOTH_SETTINGS");
    } catch {
      try { await Linking.sendIntent("android.settings.SETTINGS"); }
      catch { setError("Open your phone Settings and select Bluetooth manually."); }
    }
  }
  function chip(label: string, on: boolean, press: () => void, key = label) {
    return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press}
      className="rounded-full border px-4 py-2"
      style={{ borderColor: on ? "#E784A6" : "#654054", backgroundColor: on ? "#6E2445" : "#24151F" }}>
      <Text style={{ color: "#FFF0F3" }}>{label}</Text>
    </Pressable>;
  }
  const readinessControls = (
    <View className="flex-row flex-wrap gap-2">
      {chip(firstReady ? (solo ? "I am ready ✓" : "Partner 1 ready ✓") : (solo ? "I am ready" : "Partner 1 confirms"), firstReady, () => setFirstReady(v => !v), "first")}
      {!solo && chip(secondReady ? "Partner 2 ready ✓" : "Partner 2 confirms", secondReady, () => setSecondReady(v => !v), "second")}
    </View>
  );
  if (phase === "setup" && isCustom) return <React.Suspense fallback={<Card><Hint>Opening Custom Studio…</Hint></Card>}><MidnightStudio onClose={() => { select(0); setPhase("setup"); }} /></React.Suspense>;
  if (phase === "lobby") {
    return <Card><NavigationRow icon="Heart" title="Guided experiences"
      subtitle="Choose solo or shared-device prompts." onPress={() => setPhase("setup")} /></Card>;
  }
  return (
    <Card glow>
      <View className="gap-4 rounded-3xl p-4" style={{ backgroundColor: "#190F18", borderColor: "#82425C", borderWidth: 1 }}>
        <Eyebrow>LIVE PLAY · MIDNIGHT</Eyebrow>
        <Text className="text-h2" style={{ color: "#FFF0F3" }}>{solo ? "Time for yourself" : "Just the two of you"}</Text>
        <Text style={{ color: "#DEB9C7" }}>Eight ready-made experiences, or create your own. Choose your own pace.</Text>
        {!running && phase === "setup" && <>
          <Action secondary label="Back to Live lobby" onPress={() => { resetReady(); setPhase("lobby"); }} />
          <Text style={{ color: "#FFF0F3" }}>Participants</Text>
          <View className="flex-row flex-wrap gap-2">
            {chip("Together", !solo, () => { setSolo(false); resetReady(); })}
            {chip("Solo", solo, () => { setSolo(true); resetReady(); })}
          </View>
          <Text style={{ color: "#F4B9CC" }}>Suggested now: {experiences[suggestedIndex()].name}</Text>
          <View className="flex-row flex-wrap gap-2">
            {experiences.map((item, i) => <Pressable key={item.name} accessibilityRole="radio" accessibilityState={{ checked: selected === i }} onPress={() => select(i)}
              className="w-[48%] grow gap-2 rounded-2xl border p-3"
              style={{ borderColor: selected === i ? "#EA8FAF" : "#593344", backgroundColor: selected === i ? "#542039" : "#291A25" }}>
              <Text className="text-h3">{item.emoji}</Text>
              <Text className="text-h5" style={{ color: "#FFF0F3" }}>{item.name}</Text>
              <Text className="text-caption" style={{ color: "#DEB9C7" }}>{item.detail}</Text>
            </Pressable>)}
          </View>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: isCustom }} onPress={() => select(CUSTOM)}
            className="gap-2 rounded-2xl border p-4" style={{ borderColor: isCustom ? "#EA8FAF" : "#936B58", backgroundColor: isCustom ? "#542039" : "#2B1B23" }}>
            <Text className="text-h3" style={{ color: "#F2C6A6" }}>🎛️ Custom Studio</Text>
            <Text style={{ color: "#DEB9C7" }}>Mix categories, build your own prompt collection and choose the order.</Text>
          </Pressable>
          {isCustom && <>
            <Text style={{ color: "#FFF0F3" }}>Name your experience</Text>
            <TextInput accessibilityLabel="Experience name" value={customName} onChangeText={v => { setCustomName(v); resetReady(); }}
              maxLength={60} placeholder="Our night" placeholderTextColor="#B894A5" style={{ color: "#FFF0F3", borderColor: "#654054", borderWidth: 1, borderRadius: 12, padding: 12 }} />
            <Text style={{ color: "#FFF0F3" }}>Pick any combination of categories</Text>
            <View className="flex-row flex-wrap gap-2">{experiences.map((item, i) => chip(item.emoji + " " + item.name, customCategories.includes(i), () => toggleCategory(i)))}</View>
            {customCategories.length > 0 && <>
              <Text style={{ color: "#F4B9CC" }}>Category order</Text>
              {customCategories.map((id, i) => <View key={id} className="flex-row items-center gap-2">
                <Text className="flex-1" style={{ color: "#FFF0F3" }}>{i + 1}. {experiences[id].name}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={"Move " + experiences[id].name + " up"} accessibilityState={{ disabled: i === 0 }} disabled={i === 0} onPress={() => moveCategory(i, -1)} className="rounded-lg border border-border px-3 py-2"><Text style={{ color: "#FFF0F3", opacity: i === 0 ? 0.4 : 1 }}>↑</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={"Move " + experiences[id].name + " down"} accessibilityState={{ disabled: i === customCategories.length - 1 }} disabled={i === customCategories.length - 1} onPress={() => moveCategory(i, 1)} className="rounded-lg border border-border px-3 py-2"><Text style={{ color: "#FFF0F3", opacity: i === customCategories.length - 1 ? 0.4 : 1 }}>↓</Text></Pressable>
              </View>)}
            </>}
            <Text style={{ color: "#FFF0F3" }}>Your own prompts (one per line)</Text>
            <TextInput accessibilityLabel="Custom prompts" value={customText} onChangeText={v => { setCustomText(v); resetReady(); }} multiline maxLength={3000}
              placeholder="Add your own shared activities or conversation ideas" placeholderTextColor="#B894A5" style={{ color: "#FFF0F3", borderColor: "#654054", borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 100, textAlignVertical: "top" }} />
            <Hint>{customCues.length + " prompts ready. Your own prompts are displayed after the chosen categories in ordered mode. Custom text stays in this screen's memory and is not sent to a voice service or backend."}</Hint>
            {!customCues.length && <Hint>Select a category or add at least one prompt to begin.</Hint>}
          </>}
          <Text style={{ color: "#FFF0F3" }}>Session mode</Text>
          <View className="flex-row flex-wrap gap-2">{chip("Timed", timed, () => { setTimed(true); resetReady(); })}{chip("Open-ended", !timed, () => { setTimed(false); resetReady(); })}</View>
          {timed && <View className="flex-row flex-wrap gap-2">{[5, 10, 15, 20, 30, 45, 60].map(n => chip(n + " min", n === effectiveMinutes, () => { setMinutes(n); setCustomMinutes(""); resetReady(); }))}</View>}
          {timed && isCustom && <>
            <Text style={{ color: "#FFF0F3" }}>Or enter your own duration (1–180 minutes)</Text>
            <TextInput accessibilityLabel="Custom duration in minutes" value={customMinutes} onChangeText={v => { setCustomMinutes(v.replace(/[^0-9]/g, "")); resetReady(); }} keyboardType="number-pad" maxLength={3}
              placeholder={String(minutes)} placeholderTextColor="#B894A5" style={{ color: "#FFF0F3", borderColor: "#654054", borderWidth: 1, borderRadius: 12, padding: 12 }} />
            {!validDuration && <Hint>Enter a whole number from 1 to 180.</Hint>}
          </>}
          <View className="flex-row flex-wrap gap-2">{chip("Shuffle prompts", random, () => { setRandom(true); resetReady(); })}{chip("In order", !random, () => { setRandom(false); resetReady(); })}</View>
          <Text style={{ color: "#FFF0F3" }}>Text guide style</Text>
          <View className="flex-row flex-wrap gap-2">{styles.map(s => chip(s, guide === s, () => { setGuide(s); resetReady(); }))}</View>
          <Hint>Voice-agent playback is not connected in this version.</Hint>
          <View className="gap-2 rounded-2xl border p-3" style={{ borderColor: "#654054", backgroundColor: "#291A25" }}>
            <Text className="text-h5" style={{ color: "#FFF0F3" }}>🔊 Audio output</Text>
            <Text style={{ color: "#DEB9C7" }}>Use your phone speaker, Bluetooth speaker or headphones. Your device manages the actual audio route.</Text>
            {Platform.OS === "android" ? <>
              <Action secondary label="Pair or connect Bluetooth speaker" onPress={() => void openBluetoothSettings()} />
              <Hint>Pair your speaker in Bluetooth settings and enable Media audio if available. To switch output while music plays, use Media output in Quick Settings or your music app's media notification.</Hint>
            </> : Platform.OS === "ios" ? <Hint>Pair your speaker in Settings → Bluetooth, then choose it using the audio output picker in Control Center.</Hint> : <Hint>Choose your speaker using your computer or browser's sound settings.</Hint>}
            <Hint>Play a short piece of music to confirm your chosen output before beginning. Live Play cannot currently detect which speaker is connected. Check who can hear the audio before sharing private content.</Hint>
          </View>
          <Text style={{ color: "#FFF0F3" }}>Music</Text>
          <View className="flex-row flex-wrap gap-2">{music.map((m, i) => chip(m.name, musicChoice === i, () => setMusicChoice(i)))}</View>
          <Action secondary label="Open music service" onPress={() => void openMusic()} />
          {error ? <Text style={{ color: "#F4B9CC" }}>{error}</Text> : null}
          <Hint>Start your own playlist in the music app. Playback is not controlled by Live Play.</Hint>
          <Hint>{solo ? "This session is just for you. Nothing is sent to your partner." : "On this device, each partner taps their own ready button. Either partner can pause or stop."}</Hint>
          {readinessControls}
          <Action label="Begin experience" disabled={!ready || !canStart} onPress={start} />
        </>}
        {running && <>
          <Text className="text-h3" style={{ color: "#FFF0F3" }}>{preset.emoji + " " + preset.name}</Text>
          <Text className="text-h1" style={{ color: "#F1A1B8" }}>{timed ? Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0") : "Your pace"}</Text>
          {timed && <View className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: "#452A39" }}><View className="h-2 rounded-full" style={{ backgroundColor: "#DE7095", width: (remaining / (effectiveMinutes * 60) * 100) + "%" as `${number}%` }} /></View>}
          {phase === "active" ? <>
            <Text style={{ color: "#F4B9CC" }}>{guide === "Gentle" ? (solo ? "If you feel like it…" : "If you both feel like it…") : guide === "Playful" ? (solo ? "A little challenge for you!" : "A little challenge for two!") : "Your next optional prompt:"}</Text>
            <Text className="text-h5" style={{ color: "#FFF0F3" }}>{preset.cues[cue]}</Text>
            {preset.cues.length > 1 && <Action secondary label="Skip / next prompt" onPress={nextCue} />}
            <Action secondary label="Pause and check in" onPress={pause} />
          </> : <>
            <Text style={{ color: "#FFF0F3" }}>{solo ? "Paused. Continue whenever you are ready." : "Paused. Check in together before continuing."}</Text>
            {readinessControls}
            <Action label="Resume" disabled={!ready} onPress={resume} />
          </>}
          <Action danger label="Stop experience" onPress={stop} />
          {phase === "paused" && <>
            {Platform.OS === "android" && <Action secondary label="Bluetooth speaker settings" onPress={() => void openBluetoothSettings()} />}
            <Hint>If the speaker disconnects, keep the experience paused and check your device's audio output before resuming.</Hint>
            {error ? <Text style={{ color: "#F4B9CC" }}>{error}</Text> : null}
          </>}
        </>}
        {phase === "ended" && <>
          <Text className="text-h3" style={{ color: "#FFF0F3" }}>Session complete</Text>
          <Hint>Take a moment to check in. Nothing else is required.</Hint>
          <Action label="Back to experiences" onPress={() => { resetReady(); setPhase("setup"); }} />
        </>}
      </View>
    </Card>
  );
}
