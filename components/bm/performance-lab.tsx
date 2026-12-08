import React, { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { Action, Card, Hint, Text } from "./ui";
import { readLabMetrics, summarizeIntervals, type FrameProbe } from "~/lib/bm/performance-lab";

export function PerformanceLab() {
  const [metrics, setMetrics] = useState(readLabMetrics);
  const [probe, setProbe] = useState<FrameProbe | null>(null);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState("");
  const frame = useRef<number | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(false);
  function cancel() {
    active.current = false;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (timeout.current !== null) clearTimeout(timeout.current);
    frame.current = null;
    timeout.current = null;
  }
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active" && active.current) {
        cancel();
        setRunning(false);
        setNote("Probe cancelled while app was backgrounded.");
      }
    });
    return () => { sub.remove(); cancel(); };
  }, []);
  function start() {
    if (active.current) return;
    if (AppState.currentState !== "active") return;
    setProbe(null); setRunning(true); setNote("");
    active.current = true;
    const values: number[] = [];
    let first: number | null = null, previous: number | null = null;
    const finish = () => {
      if (!active.current) return;
      cancel(); setRunning(false);
      setProbe(summarizeIntervals(values)); setMetrics(readLabMetrics());
      if (!values.length) setNote("No frame callbacks observed.");
    };
    const tick = (now: number) => {
      if (!active.current) return;
      if (first === null) first = now;
      if (previous !== null) values.push(now - previous);
      previous = now;
      if (now-first >= 2000 || values.length >= 300) finish();
      else frame.current = requestAnimationFrame(tick);
    };
    timeout.current = setTimeout(finish, 3000);
    frame.current = requestAnimationFrame(tick);
  }
  return <Card>
    <Text className="text-h5">Performance Lab</Text>
    <Hint>Local developer diagnostics. No private content or metrics are uploaded. Run a two-second JavaScript frame callback probe, not a native FPS measurement.</Hint>
    <Action secondary label="Refresh timing metrics" onPress={()=>setMetrics(readLabMetrics())}/>
    <Action label={running?"Measuring…":"Run frame responsiveness test"} disabled={running} onPress={start}/>
    {!!note && <Hint>{note}</Hint>}
    {probe && <><Text>JS frame intervals: {probe.averageIntervalMs} ms average · {probe.p95IntervalMs} ms p95 · {probe.maxIntervalMs} ms max</Text><Hint>{probe.callbacks} samples. Native rendering and physical touch latency need external device profiling.</Hint></>}
    {!metrics.length && <Hint>No application timing samples yet.</Hint>}
    {metrics.slice(0,20).map(row=><React.Fragment key={row.metric}>
      <Text>{row.metric}: {row.averageMs} ms avg · {row.maxMs} ms max ({row.count} samples)</Text>
      {row.targetMs !== null && <Hint>Investigation target: {row.targetMs} ms{row.averageMs>row.targetMs?" · above target":""}</Hint>}
    </React.Fragment>)}
  </Card>;
}
