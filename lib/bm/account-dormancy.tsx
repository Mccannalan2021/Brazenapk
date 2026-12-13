import React, { useEffect, useRef, useState } from "react";
import { AppState, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { supabase } from "./client";
import { appInFront } from "./poll";
import { UPDATES } from "./updates";
const newestFirst = [...UPDATES].sort((a, b) => b.date.localeCompare(a.date));
const newestDate = Date.parse(newestFirst[0]?.date ?? "");
const recentUpdates = newestFirst.filter(entry => Date.parse(entry.date) >= newestDate - 6 * 86400000);
const updateCount = recentUpdates.reduce((count, entry) => count + entry.items.length, 0);

type Gate = { uid: string; status: "checking" | "active" | "waking"; until: number };
const initial = (uid: string): Gate => ({ uid, status: "checking", until: 0 });

/** Server returns remaining seconds; repeated opens and devices share one wake deadline. */
export function useAccountDormancy(uid: string) {
  const [gate, setGate] = useState<Gate>(() => initial(uid));
  const [urgentUid, setUrgentUid] = useState("");
  const blockedRef = useRef(true);
  const current = gate.uid === uid ? gate : initial(uid);
  const blocked = !!uid && urgentUid !== uid && current.status !== "active";
  blockedRef.current = blocked;
  useEffect(() => {
    setUrgentUid("");
    setGate(initial(uid));
    if (!uid) return;
    let alive = true;
    let busy = false;
    let status: Gate["status"] = "checking";
    let until = 0;
    let lastAttempt = 0;
    const publish = (next: Gate["status"], deadline = 0) => {
      if (!alive) return;
      status = next;
      until = deadline;
      setGate({ uid, status: next, until: deadline });
      if (next === "active") setUrgentUid("");
    };
    const check = async () => {
      if (busy || !alive) return;
      busy = true;
      lastAttempt = Date.now();
      try {
        // Backend contract is staged independently; regenerate Database types when deployed.
        const { data, error } = await supabase.rpc("bm_account_activity_touch" as never);
        if (error || typeof data !== "number" || !Number.isInteger(data) || data < 0 || data > 300) {
          throw new Error("Dormancy status unavailable");
        }
        if (data > 0) publish("waking", Date.now() + data * 1000);
        else publish("active");
      } catch {
        // Never strand an unconfirmed account when the backend is unavailable.
        // A confirmed wake is retained and rechecked after its deadline.
        if (status !== "waking") publish("active");
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = setInterval(() => {
      if (!appInFront()) return;
      const now = Date.now();
      if (status === "waking") {
        if (now >= until && now - lastAttempt >= 15000) void check();
      } else if (now - lastAttempt >= 60000) {
        void check();
      }
    }, 1000);
    let wasFront = appInFront();
    const changed = () => {
      const front = appInFront();
      if (front === wasFront) return;
      wasFront = front;
      if (front || status === "active") void check();
    };
    const sub = AppState.addEventListener("change", changed);
    const doc = Platform.OS === "web" ? globalThis.document : undefined;
    doc?.addEventListener("visibilitychange", changed);
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
      doc?.removeEventListener("visibilitychange", changed);
    };
  }, [uid]);
  return {
    blocked,
    blockedRef,
    waking: !!uid && urgentUid !== uid && current.status === "waking",
    until: current.until,
    urgentAccess: () => setUrgentUid(uid),
  };
}

/** Normal app entry is held for the countdown; urgent access never depends on a timer. */
export function AccountDormancyScreen({ visible, until, urgentAccess }: {
  visible: boolean; until: number; urgentAccess: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [visible, until]);
  const seconds = Math.min(300, Math.max(0, Math.ceil((until - now) / 1000)));
  const clock = String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  return <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => {}}>
    <View className="flex-1 bg-background px-5 pt-12 pb-4 gap-3">
      <Text className="text-center text-muted-foreground text-sm tracking-widest">BRAZENMALICE</Text>
      <Text accessibilityRole="header" className="text-center text-foreground text-3xl font-semibold">Account paused</Text>
      <Text className="text-center text-muted-foreground text-base">Your account was inactive for 24 hours, so routine synchronization was paused to reduce database workload. Your data is safe.</Text>
      <View className="rounded-2xl border border-border bg-card p-4 gap-2">
        <Text className="text-center text-muted-foreground">Reactivating your account</Text>
        <Text accessibilityLabel={seconds + " seconds remaining"} className="text-center text-foreground text-5xl font-semibold" style={{fontVariant:["tabular-nums"]}}>{clock}</Text>
        <View className="h-2 rounded-full bg-muted overflow-hidden">
          <View className="h-2 bg-primary rounded-full" style={{width: ((300 - seconds) / 3) + "%" as `${number}%`}} />
        </View>
        <Text className="text-center text-muted-foreground">{seconds ? "You can close the app. Your countdown will continue." : "Confirming reactivation with the server…"}</Text>
      </View>
      <View className="flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-foreground text-xl font-semibold">What's new</Text>
        <Text className="text-muted-foreground text-xs">{updateCount} recent updates</Text>
      </View>
      <Text className="text-muted-foreground text-sm">Catch up while your account wakes up. Some changes require a compatible APK or backend release.</Text>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 12 }}>
        {recentUpdates.map(entry => <View key={entry.date} className="gap-2 mb-4">
          <Text accessibilityRole="header" className="text-primary font-semibold">{entry.date}</Text>
          {entry.items.map((item, index) => <View key={entry.date + ":" + index} className="flex-row gap-3 rounded-xl bg-card border border-border p-3">
            <Text className="text-primary">•</Text>
            <Text className="flex-1 text-foreground text-sm">{item}</Text>
          </View>)}
        </View>)}
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={urgentAccess} className="p-4">
        <Text className="text-center text-primary underline">Continue for urgent access</Text>
      </Pressable>
    </View>
  </Modal>;
}
