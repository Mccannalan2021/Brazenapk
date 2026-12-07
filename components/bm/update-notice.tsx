import React, { useEffect, useState } from "react";
import { router } from "expo-router";
import { Card, Eyebrow, Hint, SmallButton, Text } from "./ui";
import { UPDATES } from "~/lib/bm/updates";
import { authStorage } from "~/lib/bm/storage";
import { R } from "~/lib/bm/routes";

// Fingerprint the current release notes, not the OTA UUID: publishing the same
// release twice for different runtimes must not display duplicate notices.
const latest = UPDATES[0];
const noteText = latest.date + JSON.stringify(latest.items);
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
    <Eyebrow>APP UPDATE</Eyebrow>
    <Text className="text-h4">What's new</Text>
    <Hint>New App centre with search, pending actions and device health; compact dashboard sections, local text drafts, quicker scoped saves and safer photo retries. Scott.AI chat remains paused in development.</Hint>
    <Hint>Remote phone push requires the new Firebase-enabled APK. Other compatible changes are available in this update.</Hint>
    <SmallButton icon="List" label="Read all updates" onPress={()=>{dismiss();router.push(R.updates);}} />
    <SmallButton icon="Check" label="Got it" onPress={dismiss} />
  </Card>;
}
