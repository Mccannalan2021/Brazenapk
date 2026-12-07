import React, { useEffect, useState } from "react";
import { router } from "expo-router";
import { ScrollView, View } from "react-native";
import { Card, Eyebrow, Hint, SmallButton, Text } from "./ui";
import { UPDATES } from "~/lib/bm/updates";
import { recentReleaseNotes } from "~/lib/bm/release-recap";
import { authStorage } from "~/lib/bm/storage";
import { R } from "~/lib/bm/routes";

// Fingerprint the current release notes, not the OTA UUID: publishing the same
// release twice for different runtimes must not display duplicate notices.
const latest = UPDATES[0];
const recap = recentReleaseNotes();
const noteText = latest.date + JSON.stringify(recap);
let hash = 2166136261;
for (let i = 0; i < noteText.length; i++) hash = Math.imul(hash ^ noteText.charCodeAt(i), 16777619);
const release = latest.date + "-" + (hash >>> 0).toString(16);
const seen = new Set<string>();
export function UpdateNotice({uid}:{uid:string}) {
  const key = "bm-update-notice-" + uid;
  const [visible,setVisible] = useState(false);
  useEffect(()=>{
    let active = true;
    if (seen.has(key + release)) return;
    void authStorage.getItem(key).then(value=>{
      if (active && value !== release && !seen.has(key + release)) setVisible(true);
    }).catch(()=>{if(active && !seen.has(key + release)) setVisible(true);});
    return ()=>{active=false;};
  },[key]);
  function dismiss() {
    seen.add(key + release);
    setVisible(false);
    void authStorage.setItem(key,release).catch(()=>undefined);
  }
  if(!visible) return null;
  return <Card>
    <Eyebrow>APP UPDATE · {latest.date}</Eyebrow>
    <View className="flex-row items-start justify-between gap-2">
      <Text className="flex-1 text-h4">What's new in the last 24 hours</Text>
      <SmallButton icon="Check" label="Got it" onPress={dismiss} />
    </View>
    <Hint>{recap.length} release notes from the latest recorded release day. Scroll to see every change. This recap stays available even if you open the app later.</Hint>
    <ScrollView nestedScrollEnabled style={{maxHeight:320}} contentContainerStyle={{gap:12,paddingBottom:8}} showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
      {recap.map((item,i)=><View key={item.date+":"+i} className="flex-row items-start gap-3">
        <Text className="text-caption text-muted-foreground">{i+1}.</Text>
        <Text className="flex-1 text-body leading-6">{item.text}</Text>
      </View>)}
    </ScrollView>
    <Hint>Remote phone push requires the new Firebase-enabled APK. Scott.AI chat remains paused in development.</Hint>
    <SmallButton icon="List" label="Read all updates" onPress={()=>{dismiss();router.push(R.updates);}} />
  </Card>;
}
