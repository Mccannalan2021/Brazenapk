import React, { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { useBM } from "~/lib/bm/provider";
import { loadCoupleSettings, requestPartnerGreeting } from "~/lib/bm/couple-experience";

function GreetingAudio({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = false; });
  useEffect(() => {
    if (AppState.currentState === "active") player.play();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") player.play();
      else player.pause();
    });
    return () => {
      subscription.remove();
      player.pause();
    };
  }, [player]);
  return <VideoView player={player} style={{ width: 1, height: 1, opacity: 0 }} />;
}

export function PartnerGreeting() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const [uri, setUri] = useState("");
  useEffect(() => {
    setUri("");
    if (!uid || !rid) return;
    let alive = true;
    // The optional greeting should not compete with the first screen's critical reads.
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (started || timer || AppState.currentState !== "active") return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!alive || AppState.currentState !== "active") return;
        started = true;
        void loadCoupleSettings(rid, uid).then(async (settings) => {
          if (!alive || !settings || typeof settings !== "object" || (settings as { voiceGreetingEnabled?: boolean }).voiceGreetingEnabled !== true) return;
          const greeting = await requestPartnerGreeting();
          if (alive) setUri(greeting.url);
        }).catch(() => undefined);
      }, 750);
    };
    schedule();
    const sub = AppState.addEventListener("change", schedule);
    return () => { alive = false; clearTimeout(timer); sub.remove(); };
  }, [uid, rid]);
  if (!uri) return null;
  return <View pointerEvents="none"><GreetingAudio uri={uri} /></View>;
}
