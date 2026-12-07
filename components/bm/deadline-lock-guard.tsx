import React, { useCallback, useEffect, useRef, useState } from "react";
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
  const checking = useRef(false);
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const contextKey = role === "wife" && uid && rid ? `${rid}:${uid}` : "";
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;

  const check = useCallback(async () => {
    const uid = bm.session?.user.id ?? "";
    const rid = bm.relationship?.relationship_id ?? "";
    if (role !== "wife" || !uid || !rid) {
      setLock(null); setCode(""); setMessage("");
      return;
    }
    if (checking.current) return;
    const activeContext = `${rid}:${uid}`;
    const isCurrentContext = () => contextRef.current === activeContext;
    checking.current = true;
    const cacheKey = `deadline-active-lock:${rid}:${uid}`;
    const respectEmergencyBypass = async (current: DeadlineLock) => {
      const bypassKey = `deadline-emergency-bypass:${current.id}`;
      const bypass = await SecureStore.getItemAsync(bypassKey);
      if (!isCurrentContext()) return true;
      if (!bypass) return false;
      setLock(null);
      try {
        await emergencyDeadlineExit();
        await SecureStore.deleteItemAsync(bypassKey);
        await SecureStore.deleteItemAsync(cacheKey);
      } catch { /* Keep the local bypass until the server can record it. */ }
      return true;
    };
    try {
      const current = await syncDeadlineLock();
      if (!isCurrentContext()) return;
      if (current) {
        if (await respectEmergencyBypass(current)) return;
        if (!isCurrentContext()) return;
        await SecureStore.setItemAsync(cacheKey, JSON.stringify(current));
      } else {
        await SecureStore.deleteItemAsync(cacheKey);
      }
      if (isCurrentContext()) setLock(current);
    } catch {
      // Preserve a previously active lock across a temporary outage or app restart.
      // A fresh server response of null clears it; emergency exit remains independently available.
      if (!isCurrentContext()) return;
      try {
        const saved = await SecureStore.getItemAsync(cacheKey);
        if (!isCurrentContext()) return;
        const cached = saved ? JSON.parse(saved) as DeadlineLock : null;
        if (cached && typeof cached.id === "string" && typeof cached.task_title === "string") {
          if (await respectEmergencyBypass(cached)) return;
          setLock(cached);
        }
      } catch { /* No trusted cached lock is available. */ }
    } finally {
      checking.current = false;
    }
  }, [role, bm.session?.user.id, bm.relationship?.relationship_id]);

  useEffect(() => {
    setLock(null); setCode(""); setMessage("");
  }, [contextKey]);

  useEffect(() => {
    void check();
    // The foreground check and immediate resume check retain their existing timing.
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void check();
    }, 5000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => { clearInterval(timer); sub.remove(); };
  }, [check]);

  const verify = async () => {
    if (code.length !== 6 || busy || !contextRef.current) return;
    const verifyContext = contextRef.current;
    setBusy(true); setMessage("");
    try {
      const ok = await verifyDeadlineCode(code);
      if (contextRef.current !== verifyContext) return;
      if (ok) {
        setLock(null); setCode("");
        const rid = bm.relationship?.relationship_id, uid = bm.session?.user.id;
        if (rid && uid) await SecureStore.deleteItemAsync(`deadline-active-lock:${rid}:${uid}`);
      }
      else { setCode(""); setMessage("That code is invalid, expired, or already used."); }
    } catch (e) {
      if (contextRef.current !== verifyContext) return;
      setMessage(e instanceof Error ? e.message : "Could not verify the code.");
    } finally { setBusy(false); }
  };
  const emergency = async () => {
    if (!lock || !contextRef.current) return;
    const emergencyContext = contextRef.current;
    const bypassKey = `deadline-emergency-bypass:${lock.id}`;
    const rid = bm.relationship?.relationship_id, uid = bm.session?.user.id;
    setBusy(true);
    try { await SecureStore.setItemAsync(bypassKey, "1"); } catch { /* Server-side exit remains available. */ }
    if (rid && uid) {
      try { await SecureStore.deleteItemAsync(`deadline-active-lock:${rid}:${uid}`); } catch { /* The guard will re-check server state. */ }
    }
    setLock(null); setCode(""); setMessage("");
    try {
      if (contextRef.current === emergencyContext) {
        await emergencyDeadlineExit();
        await SecureStore.deleteItemAsync(bypassKey);
      }
    } catch { /* Local safety exit persists until the server can record it. */ }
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
