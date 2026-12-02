import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Action, Choice, Heading, Hint, Page, Sheet, useAction } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { AlertCompose, AlertSentCard, type AlertSent } from "./alerts";
import { ALERT_OPTIONS, type AlertKey } from "~/lib/bm/alerts";
import { AskPermission, ThreadSheet, ThreadsPanel } from "./threads";
import type { ThreadKind } from "~/lib/bm/threads";

/**
 * Notify partner (/alerts): Send (an update or a permission ask) and every conversation they start.
 * The Inbox keeps only notifications; old `/notifications?compose=` / `?thread=` links forward here.
 */
export function NotifyScreen() {
  const bm = useBM();
  const a = useAction();
  const params = useLocalSearchParams<{ compose?: string; thread?: string; kind?: string; event?: string }>();
  const [composing, setComposing] = useState(false);
  // Contract B7: every Send is a thread; the Send sheet has a type.
  const [sendType, setSendType] = useState<"update" | "permission">("update");
  const [thread, setThread] = useState<{ kind: ThreadKind; id: string } | null>(null);
  const [round, setRound] = useState(0);
  const [sent, setSent] = useState<AlertSent | null>(null);
  const [preset, setPreset] = useState<AlertKey | undefined>(undefined);
  useEffect(() => {
    if (typeof params.thread === "string" && params.thread) {
      setThread({ kind: params.kind === "alert" ? "alert" : "permission", id: params.thread });
      router.setParams({ thread: undefined, kind: undefined });
    }
  }, [params.thread, params.kind]);
  // /notify-partner, /permission and links with ?compose=1 land here with the Send sheet open.
  useEffect(() => {
    if (params.compose === "1" || params.compose === "permission") {
      setSendType(params.compose === "permission" ? "permission" : "update");
      const e = ALERT_OPTIONS.find((x) => x.key === params.event)?.key;
      setPreset(e);
      // A new preset remounts the form on it.
      if (e) setRound((n) => n + 1);
      setComposing(true);
      router.setParams({ compose: undefined, event: undefined });
    }
  }, [params.compose, params.event]);
  const husband = bm.relationship?.role === "husband";
  const partner = husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  return (
    <Page>
      <Heading
        title={"Notify " + partner}
        subtitle="Send an update or ask permission — every one becomes a conversation you can both answer."
      />
      {!!a.message && <Hint>{a.message}</Hint>}
      {sent ? (
        <AlertSentCard
          sent={sent}
          onAgain={() => {
            setSent(null);
            setComposing(true);
          }}
          onDismiss={() => setSent(null)}
        />
      ) : (
        <Action label="Send" icon="Send" onPress={() => setComposing(true)} />
      )}
      <View className="gap-2">
        <ThreadsPanel onOpen={setThread} />
      </View>
      <Sheet
        open={composing}
        onClose={() => setComposing(false)}
        eyebrow="Just for the two of you"
        title={"Send " + partner + " something"}
      >
        <Choice
          label="Send"
          row
          choices={["update", "permission"]}
          value={sendType}
          onChange={(v) => setSendType(v as "update" | "permission")}
          display={(v) => (v === "update" ? "An update" : "Permission")}
        />
        {sendType === "permission" ? (
          <AskPermission
            onSent={(message) => {
              setComposing(false);
              a.setMessage(message);
            }}
          />
        ) : (
          <AlertCompose
            key={round}
            initialEvent={preset}
            onSent={(x) => {
              setComposing(false);
              setRound((n) => n + 1);
              setPreset(undefined);
              setSent(x);
              void bm.refresh();
            }}
          />
        )}
      </Sheet>
      <ThreadSheet thread={thread} onClose={() => setThread(null)} />
    </Page>
  );
}
