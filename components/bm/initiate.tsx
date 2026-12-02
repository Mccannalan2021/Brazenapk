import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { SmallButton, Text, formatWhen, useAction } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { buzz } from "~/lib/bm/haptics";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type InitiateAnswer,
  type InitiateType,
  type Initiation,
  answerInitiation,
  initiate,
  latestFor,
} from "~/lib/bm/initiate";
import type { Tables } from "~/lib/bm-database";

/** A second tap this soon is folded into the first by the server, so the button rests. */
const RESEND_AFTER_MS = 2 * 60 * 1000;

function usePartnerTitle() {
  const bm = useBM();
  return bm.relationship?.role === "husband"
    ? wifeTitle(bm.relationship)
    : husbandTitle(bm.relationship);
}

/**
 * "Initiate" on one of your own open items: one tap, no words needed, tells your partner you're
 * going to do it now. Their Yes / Not now shows here when it arrives.
 */
export function InitiateButton({
  type,
  itemId,
  title,
}: {
  type: InitiateType;
  itemId: string;
  title: string;
}) {
  const bm = useBM();
  const d = useData("initiations");
  const invalidate = useInvalidate();
  const a = useAction();
  const partner = usePartnerTitle();
  const last = d.ready ? latestFor(d.initiations, itemId, bm.session?.user.id) : null;
  const waiting = !!last && !last.answer;
  const restLeft = waiting ? RESEND_AFTER_MS - (Date.now() - Date.parse(last.created_at)) : 0;
  const resting = restLeft > 0;
  // Wake the button once the rest is over.
  const [, wake] = useState(0);
  useEffect(() => {
    if (!resting) return;
    const t = setTimeout(() => wake((x) => x + 1), restLeft + 500);
    return () => clearTimeout(t);
  }, [resting, last?.id]);
  const label = a.busy ? "Sending…" : resting ? "Sent" : last ? "Initiate again" : "Initiate";
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
        <SmallButton
          icon="Flame"
          label={label}
          accessibilityLabel={"Initiate: tell " + partner + " you’re doing “" + title + "” now"}
          disabled={a.busy || !d.ready || resting}
          onPress={() =>
            void a.run(async () => {
              await initiate(type, itemId);
              buzz("success");
              await invalidate("initiations");
            })
          }
        />
        {!last && !a.error && (
          <Text className="flex-1 text-caption text-muted-foreground">
            {"One tap tells " + partner + " you’re doing it now."}
          </Text>
        )}
      </View>
      {!!last && <InitiationStatus initiation={last} partner={partner} />}
      {!!a.error && <Text className="text-caption leading-5 text-destructive">{a.error}</Text>}
    </View>
  );
}

/** Where my latest tap stands: waiting, yes or not now. */
function InitiationStatus({ initiation: n, partner }: { initiation: Initiation; partner: string }) {
  const yes = n.answer === "yes";
  const text = !n.answer
    ? "Sent " + formatWhen(n.created_at) + ". Waiting for " + partner + "’s answer…"
    : yes
      ? partner + " said yes. Go on, then."
      : partner + " said not now. Hold that thought.";
  return (
    <View
      className={
        "flex-row items-start gap-2 rounded-2xl border p-3 " +
        (yes ? "border-success/40 bg-success/10" : "border-tertiary/40 bg-tertiary/10")
      }
    >
      <LucideIcon
        name={!n.answer ? "Hourglass" : yes ? "CircleCheck" : "Moon"}
        className={"mt-0.5 h-4 w-4 " + (yes ? "text-success" : "text-tertiary")}
      />
      <Text className="flex-1 text-caption leading-5 text-foreground">{text}</Text>
    </View>
  );
}

/**
 * On an `initiate` inbox item: Yes / Not now while it waits for you, then what you said (you can
 * still change your mind). Answering also marks the item read.
 */
export function InitiateAnswerPanel({
  notice,
  initiations,
}: {
  notice: Tables<"bm_notifications">;
  initiations: readonly Initiation[];
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const n = initiations.find((x) => x.id === notice.item_id);
  if (notice.kind !== "initiate" || !n || n.author_id === bm.session?.user.id) return null;
  const answer = (value: InitiateAnswer) =>
    void a.run(async () => {
      await answerInitiation(n.id, value);
      buzz("success");
      await invalidate("initiations", "notifications", "unread");
    });
  return (
    <View className="gap-2 pl-5">
      {n.answer ? (
        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
          <View className="flex-row items-center gap-1.5">
            <LucideIcon
              name={n.answer === "yes" ? "CircleCheck" : "Moon"}
              className={
                "h-4 w-4 " + (n.answer === "yes" ? "text-success" : "text-muted-foreground")
              }
            />
            <Text
              className={
                "text-caption " +
                (n.answer === "yes" ? "text-success" : "text-muted-foreground")
              }
            >
              {n.answer === "yes" ? "You said yes" : "You said not now"}
            </Text>
          </View>
          <SmallButton
            icon={n.answer === "yes" ? "Moon" : "Heart"}
            label={n.answer === "yes" ? "Make it not now" : "Say yes after all"}
            disabled={a.busy}
            onPress={() => answer(n.answer === "yes" ? "not_now" : "yes")}
          />
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-2">
          <SmallButton
            icon="Heart"
            label="Yes"
            accessibilityLabel={"Yes to “" + n.item_title + "”"}
            disabled={a.busy}
            onPress={() => answer("yes")}
          />
          <SmallButton
            icon="Moon"
            label="Not now"
            accessibilityLabel={"Not now to “" + n.item_title + "”"}
            disabled={a.busy}
            onPress={() => answer("not_now")}
          />
        </View>
      )}
      {!!a.error && <Text className="text-caption leading-5 text-destructive">{a.error}</Text>}
    </View>
  );
}
