import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
// Deep imports on purpose: the package index also exports a Node-only connector that pulls in `ws`.
import { ButtplugClient } from "buttplug/dist/main/client/ButtplugClient";
import { ButtplugBrowserWebsocketClientConnector } from "buttplug/dist/main/client/ButtplugBrowserWebsocketClientConnector";
import { DeviceOutputCommand } from "buttplug/dist/main/client/ButtplugClientDeviceCommand";
import type { ButtplugClientDevice } from "buttplug/dist/main/client/ButtplugClientDevice";
import { OutputType } from "buttplug/dist/main/core/Messages";
import { supabase } from "./client";
import { authStorage } from "./storage";

/**
 * Bluetooth toy control for Live sessions.
 *
 * The wearer's phone connects to Intiface Central (buttplug.io), a free app that handles
 * Bluetooth for hundreds of toys. This module talks to it over a local WebSocket, so it works
 * in the browser and in native builds with no native code. The partner's taps travel over the
 * session's private Realtime broadcast channel `bm-live:{session_id}` (members-only RLS on the
 * backend) — nothing is written to the database. Safety: the wearer can pause any time, the toy
 * stops when the session ends, and it stops by itself if the partner's signal goes quiet.
 */
export const DEFAULT_TOY_URL = "ws://127.0.0.1:12345";
export const TOY_PATTERNS = ["steady", "pulse", "wave", "tease"] as const;
export type ToyPattern = (typeof TOY_PATTERNS)[number];
export const PATTERN_LABEL: Record<ToyPattern, string> = {
  steady: "Steady",
  pulse: "Pulse",
  wave: "Wave",
  tease: "Tease",
};
/** Toy levels shown as 11 segments, like the heat meter. */
export const TOY_STEPS = 10;

export type ToyDevice = { index: number; name: string };
export type ToyState = {
  status: "off" | "connecting" | "ready";
  error: string;
  notice: string;
  url: string;
  scanning: boolean;
  devices: ToyDevice[];
  deviceIndex: number | null;
  /** 0–TOY_STEPS target, set by the partner (or a local test buzz). */
  level: number;
  pattern: ToyPattern;
  paused: boolean;
};

const OUTPUTS = [OutputType.Vibrate, OutputType.Oscillate, OutputType.Rotate];
// The partner's app resends its setting every few seconds; silence longer than this stops the toy.
const REMOTE_TIMEOUT_MS = 12000;
const RESEND_MS = 4000;
const STATE_MS = 5000;

let state: ToyState = {
  status: "off",
  error: "",
  notice: "",
  url: DEFAULT_TOY_URL,
  scanning: false,
  devices: [],
  deviceIndex: null,
  level: 0,
  pattern: "steady",
  paused: false,
};
const listeners = new Set<() => void>();
let client: ButtplugClient | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let lastOutput = -1;
let lastRemoteAt = 0;
let remoteControlled = false;
let tick = 0;

function set(patch: Partial<ToyState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function useToy() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

function device(): ButtplugClientDevice | null {
  if (!client || state.deviceIndex === null) return null;
  return client.devices.get(state.deviceIndex) ?? null;
}
// Avoids the library's hasOutput(), which relies on iterator helpers that Hermes lacks.
function outputOf(d: ButtplugClientDevice) {
  const features = Array.from(d.features.values());
  return OUTPUTS.find((t) => features.some((f) => f.hasOutput(t))) ?? null;
}
function listDevices(): ToyDevice[] {
  if (!client) return [];
  return Array.from(client.devices.values())
    .filter((d) => outputOf(d) !== null)
    .map((d) => ({ index: d.index, name: d.displayName || d.name }));
}

/** Strength 0–1 for this moment of the pattern; ticks every 250 ms. */
function strength(level: number, pattern: ToyPattern, t: number) {
  const base = level / TOY_STEPS;
  if (base <= 0) return 0;
  if (pattern === "pulse") return Math.floor(t / 3) % 2 === 0 ? base : 0;
  if (pattern === "wave") return base * (0.25 + 0.75 * (0.5 + 0.5 * Math.sin((t / 16) * 2 * Math.PI)));
  if (pattern === "tease") {
    const step = Math.floor(t / 4);
    const r = Math.abs(Math.sin(step * 12.9898) * 43758.5453) % 1;
    return base * (0.2 + 0.8 * r);
  }
  return base;
}

async function output(value: number) {
  const d = device();
  if (!d) return;
  const v = Math.round(Math.max(0, Math.min(1, value)) * 20) / 20;
  if (v === lastOutput) return;
  lastOutput = v;
  try {
    if (v === 0) await d.stop();
    else {
      const t = outputOf(d);
      if (t) await d.runOutput(DeviceOutputCommand.createPercent(t, v));
    }
  } catch {
    lastOutput = -1;
  }
}

function drive() {
  if (remoteControlled && state.level > 0 && Date.now() - lastRemoteAt > REMOTE_TIMEOUT_MS) {
    remoteControlled = false;
    set({ level: 0, notice: "Lost your partner’s signal, so your toy stopped." });
  }
  const active = !state.paused && state.level > 0 && !!device();
  if (!active) {
    if (lastOutput !== 0) void output(0);
    if (ticker) clearInterval(ticker);
    ticker = null;
    return;
  }
  void output(strength(state.level, state.pattern, tick++));
  if (!ticker) ticker = setInterval(drive, 250);
}

function friendlyError(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  if (/version|spec|Cannot connect to server/i.test(msg))
    return "Intiface Central needs updating to its latest version, then try again.";
  return "Couldn’t reach Intiface Central. Open it, tap the big Start button, then try again.";
}

// Remembered on this device so the toy reconnects by itself next time Live opens.
const REMEMBER_KEY = "bm-toy-intiface-url";
const remember = (url: string | null) =>
  void (url ? authStorage.setItem(REMEMBER_KEY, url) : authStorage.removeItem(REMEMBER_KEY)).catch(
    () => undefined,
  );
let autoTried = false;
/** Quietly reconnects if this device connected a toy before. Errors stay in the toy sheet. */
export async function autoConnectToy() {
  if (autoTried || state.status !== "off") return;
  autoTried = true;
  const saved = await authStorage.getItem(REMEMBER_KEY).catch(() => null);
  if (saved && state.status === "off") await connectToy(saved, true);
}

export async function connectToy(url = state.url, quiet = false) {
  if (state.status === "connecting") return;
  set({ status: "connecting", error: "", notice: "", url });
  try {
    if (client?.connected) await client.disconnect().catch(() => undefined);
    const c = new ButtplugClient("Scott.AI");
    c.addListener("deviceadded", (d: ButtplugClientDevice) => {
      const devices = listDevices();
      const pick =
        state.deviceIndex !== null && devices.some((x) => x.index === state.deviceIndex)
          ? state.deviceIndex
          : outputOf(d) !== null
            ? d.index
            : state.deviceIndex;
      set({ devices, deviceIndex: pick, notice: pick !== null ? "" : state.notice });
    });
    c.addListener("deviceremoved", (d: ButtplugClientDevice) => {
      const devices = listDevices();
      const lost = d.index === state.deviceIndex;
      set({
        devices,
        deviceIndex: lost ? (devices[0]?.index ?? null) : state.deviceIndex,
        notice: lost ? "Your toy disconnected. Turn it on near your phone to reconnect." : "",
      });
      if (lost) lastOutput = -1;
    });
    c.addListener("scanningfinished", () => set({ scanning: false }));
    c.addListener("disconnect", () => {
      if (client !== c) return;
      client = null;
      lastOutput = -1;
      set({
        status: "off",
        scanning: false,
        devices: [],
        deviceIndex: null,
        level: 0,
        notice: "Intiface Central closed the connection, so your toy stopped.",
      });
    });
    await c.connect(new ButtplugBrowserWebsocketClientConnector(url));
    client = c;
    lastOutput = -1;
    remember(url);
    set({ status: "ready", devices: listDevices() });
    if (state.deviceIndex === null && state.devices.length > 0)
      set({ deviceIndex: state.devices[0].index });
    await scanToys();
  } catch (e) {
    client = null;
    set({ status: "off", error: quiet ? "" : friendlyError(e), scanning: false });
  }
}

export async function scanToys() {
  if (!client?.connected) return;
  try {
    set({ scanning: true, error: "" });
    await client.startScanning();
    // Most toys show up within a few seconds; stop so Bluetooth isn't left searching.
    setTimeout(() => {
      if (client?.connected && state.scanning)
        void client.stopScanning().catch(() => undefined);
      set({ scanning: false });
    }, 15000);
  } catch {
    set({ scanning: false, error: "Scanning didn’t start. Check Bluetooth is on and try again." });
  }
}

export async function disconnectToy() {
  remember(null);
  stopToy();
  await output(0);
  const c = client;
  client = null;
  set({ status: "off", devices: [], deviceIndex: null, scanning: false, notice: "" });
  await c?.disconnect().catch(() => undefined);
}

export function chooseToy(index: number) {
  void output(0);
  lastOutput = -1;
  set({ deviceIndex: index });
  drive();
}
/** Stops the toy now (safeword, session end, pause). */
export function stopToy() {
  remoteControlled = false;
  set({ level: 0 });
  drive();
}
export function setPaused(paused: boolean) {
  set({ paused, notice: "" });
  drive();
}
/** A short local buzz so the wearer can check the toy responds. */
export function testToy() {
  if (!device()) return;
  remoteControlled = false;
  set({ level: 4, pattern: "steady", paused: false, notice: "" });
  drive();
  setTimeout(() => {
    if (!remoteControlled) stopToy();
  }, 1500);
}
function applyRemote(level: number, pattern: ToyPattern) {
  remoteControlled = true;
  lastRemoteAt = Date.now();
  const lv = Math.max(0, Math.min(TOY_STEPS, Math.round(level)));
  if (lv !== state.level || pattern !== state.pattern || state.notice)
    set({ level: lv, pattern, notice: "" });
  drive();
}

export const toyReady = (s: ToyState) => s.status === "ready" && s.deviceIndex !== null;
export const toyName = (s: ToyState) =>
  s.devices.find((d) => d.index === s.deviceIndex)?.name ?? "";

/** What the other partner's phone reports about their toy. */
export type PartnerToy = {
  connected: boolean;
  name: string;
  level: number;
  pattern: ToyPattern;
  paused: boolean;
  at: number;
};
type ToyCmd = { to: string; level: number; pattern: ToyPattern };
type ToyReport = Omit<PartnerToy, "at"> & { from: string };

const isPattern = (p: unknown): p is ToyPattern =>
  typeof p === "string" && (TOY_PATTERNS as readonly string[]).includes(p);

/**
 * Links both phones during an active session: the wearer applies commands addressed to them
 * and reports their toy; the partner sees that report and sends commands. Leaving the session
 * (or the screen) stops the wearer's toy.
 */
export function useToyLink(sid: string | null, me: string, partnerId: string | null) {
  const toy = useToy();
  const [partner, setPartner] = useState<PartnerToy | null>(null);
  const [now, setNow] = useState(Date.now());
  const channel = useRef<RealtimeChannel | null>(null);
  const lastCmd = useRef<{ level: number; pattern: ToyPattern } | null>(null);
  const toyRef = useRef(toy);
  toyRef.current = toy;

  function stopControl() {
    channel.current = null;
    lastCmd.current = null;
    stopToy();
  }

  const report = () => {
    const s = toyRef.current;
    void channel.current?.send({
      type: "broadcast",
      event: "toy-state",
      payload: {
        from: me,
        connected: toyReady(s),
        name: toyName(s),
        level: s.level,
        pattern: s.pattern,
        paused: s.paused,
      } satisfies ToyReport,
    });
  };

  useEffect(() => {
    if (!sid || !me) return;
    const ch = supabase.channel("bm-live:" + sid, {
      config: { private: true, broadcast: { self: false } },
    });
    channel.current = ch;
    setPartner(null);
    ch.on("broadcast", { event: "toy-cmd" }, ({ payload }) => {
      if (channel.current !== ch) return;
      const p = payload as Partial<ToyCmd>;
      if (p?.to !== me || typeof p.level !== "number" || !isPattern(p.pattern)) return;
      applyRemote(p.level, p.pattern);
    })
      .on("broadcast", { event: "toy-state" }, ({ payload }) => {
        if (channel.current !== ch) return;
        const p = payload as Partial<ToyReport>;
        if (!p || p.from === me || (partnerId && p.from !== partnerId)) return;
        setPartner({
          connected: !!p.connected,
          name: typeof p.name === "string" ? p.name.slice(0, 60) : "",
          level: typeof p.level === "number" ? p.level : 0,
          pattern: isPattern(p.pattern) ? p.pattern : "steady",
          paused: !!p.paused,
          at: Date.now(),
        });
      })
      .on("broadcast", { event: "toy-hello" }, () => report())
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && channel.current === ch) {
          report();
          void ch.send({ type: "broadcast", event: "toy-hello", payload: {} });
        }
      });
    const t = setInterval(() => {
      if (channel.current !== ch) return;
      report();
      setNow(Date.now());
      const c = lastCmd.current;
      // Heartbeat: keeps the wearer's toy running; silence stops it on their side.
      if (c && c.level > 0 && partnerId)
        void ch.send({
          type: "broadcast",
          event: "toy-cmd",
          payload: { to: partnerId, ...c } satisfies ToyCmd,
        });
    }, Math.min(RESEND_MS, STATE_MS));
    return () => {
      clearInterval(t);
      stopControl();
      void supabase.removeChannel(ch);
    };
  }, [sid, me, partnerId]);

  // Report my toy whenever it changes so the partner's controls stay in sync.
  useEffect(() => {
    report();
  }, [toy.status, toy.deviceIndex, toy.level, toy.pattern, toy.paused, toy.devices.length]);

  const command = (level: number, pattern: ToyPattern) => {
    if (!partnerId || !channel.current) return;
    lastCmd.current = { level, pattern };
    setPartner((p) => (p ? { ...p, level, pattern } : p));
    void channel.current?.send({
      type: "broadcast",
      event: "toy-cmd",
      payload: { to: partnerId, level, pattern } satisfies ToyCmd,
    });
  };
  const fresh = !!partner && now - partner.at < STATE_MS * 3;
  return { partnerToy: sid && fresh ? partner : null, command, stopControl };
}
