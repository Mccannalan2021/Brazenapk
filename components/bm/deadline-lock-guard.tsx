import React, { useCallback, useEffect, useState } from "react";
import { AppState, Modal, Pressable, TextInput, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { Text, Eyebrow } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { emergencyDeadlineExit, syncDeadlineLock, verifyDeadlineCode, type DeadlineLock } from "~/lib/bm/couple-experience";

export function DeadlineLockGuard() {
  const bm = useBM();
  const role = bm.relationship?.role;
  const [lock, setLock] = useState<DeadlineLock | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const check = useCallback(async () => {
    if (role !== "wife" || !bm.session?.user.id) return;
    try {
      const current = await syncDeadlineLock();
      if (current) {
        const bypassKey = `deadline-emergency-bypass:${current.id}`;
        const bypassed = await SecureStore.getItemAsync(bypassKey);
        if (bypassed) {
          setLock(null);
          try { await emergencyDeadlineExit(); await SecureStore.deleteItemAsync(bypassKey); } catch { /* Keep the local bypass until the server can record it. */ }
          return;
        }
      }
      setLock(current);
    } catch { /* The app remains usable if the optional backend migration is not deployed. */ }
  }, [role, bm.session?.user.id]);

  useEffect(() => {
    void check();
    const timer = setInterval(() => void check(), 30000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => { clearInterval(timer); sub.remove(); };
  }, [check]);

  const verify = async () => {
    if (code.length !== 6 || busy) return;
    setBusy(true); setMessage("");
    try {
      const ok = await verifyDeadlineCode(code);
      if (ok) { setLock(null); setCode(""); }
      else { setCode(""); setMessage("That code is invalid, expired, or already used."); }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not verify the code.");
    } finally { setBusy(false); }
  };
  const emergency = async () => {
    setBusy(true);
    const bypassKey = lock ? `deadline-emergency-bypass:${lock.id}` : "";
    if (bypassKey) await SecureStore.setItemAsync(bypassKey, "1");
    setLock(null); setCode(""); setMessage("");
    try { await emergencyDeadlineExit(); if (bypassKey) await SecureStore.deleteItemAsync(bypassKey); }
    catch { /* Local safety exit persists until the server can record it. */ }
    finally { setBusy(false); }
  };

  return (
    <Modal visible={!!lock} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => undefined}>
      <View className="flex-1 items-center justify-center bg-[#050914] px-6">
        <View className="w-full max-w-md gap-6 rounded-[32px] border border-cyan-400/40 bg-[#0b1425] p-6">
          <View className="items-center gap-2">
            <View className="h-16 w-16 items-center justify-center rounded-2xl border border-cyan-300/60 bg-cyan-300/10">
              <Text className="text-3xl text-cyan-200">⌑</Text>
            </View>
            <Eyebrow>DEADLINE PROTOCOL · APP SCREEN</Eyebrow>
            <Text className="text-center text-h2 text-white">Focus lock active</Text>
            <Text className="text-center text-body text-slate-300">{lock?.task_title ?? "A deadline has passed"}</Text>
            <Text className="text-center text-caption text-slate-400">The app is paused until you enter the one-time code shared by your partner, or use your independent safety exit.</Text>
          </View>
          <TextInput
            accessibilityLabel="Six digit unlock code"
            value={code}
            onChangeText={(v) => setCode(v.replace(/[^0-9]/g, "").slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            maxLength={6}
            placeholder="••••••"
            placeholderTextColor="#64748b"
            className="rounded-2xl border border-cyan-300/40 bg-[#050914] px-4 py-5 text-center text-3xl tracking-[12px] text-white"
          />
          <Pressable disabled={busy || code.length !== 6} onPress={() => void verify()} className="items-center rounded-2xl bg-cyan-300 px-5 py-4 disabled:opacity-40">
            <Text className="font-bold text-slate-950">{busy ? "Checking…" : "Unlock app"}</Text>
          </Pressable>
          {!!message && <Text className="text-center text-sm text-rose-300">{message}</Text>}
          <Pressable disabled={busy} onPress={() => void emergency()} className="items-center rounded-2xl border border-rose-300/50 px-5 py-4">
            <Text className="font-semibold text-rose-200">Emergency safety exit</Text>
          </Pressable>
          <Text className="text-center text-xs text-slate-500">This is an app-only screen. Your phone, emergency calling, settings and accessibility remain available.</Text>
        </View>
      </View>
    </Modal>
  );
}
