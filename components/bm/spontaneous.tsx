import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import LucideIcon from "~/lib/icons/LucideIcon";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Hint,
  Meta,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import { type DateNightCtx, useReel } from "./date-night-parts";
import { dispatchAlert, saveAlert } from "~/lib/bm/alerts";
import { errorMessage } from "~/lib/bm/client";
import { buzz } from "~/lib/bm/haptics";
import {
  NOTE_MAX,
  REPLIES,
  SOON,
  type PieceKey,
  type ReplyKey,
  type Soon,
  draw,
  pieceInfo,
  replySpontaneous,
  sendSpontaneous,
  spontMessage,
  spontPieces,
  spontaneousOf,
  withdrawSpontaneous,
} from "~/lib/bm/date-night";

const REPLY_WORDS: Record<ReplyKey, string> = {
  coming: "On my way — your Spontaneous scene is happening.",
  ten: "Give me 10 minutes — then I’m all yours.",
  later: "Rain check on your Spontaneous scene — another time, I promise.",
};

/** Saves an alert and pings the partner. The scene is already saved, so a failure here is soft. */
async function ping(rid: string, event: "playful" | "custom", words: string) {
  const id = randomUUID();
  try {
    await saveAlert(rid, id, event, words, null);
    await dispatchAlert(id, false);
    return "";
  } catch (e) {
    return errorMessage(e);
  }
}

/** One piece of a scene: icon, what it is, and what was picked. */
function SceneLine({ k, t, label }: { k: PieceKey; t: string; label: string }) {
  return (
    <View className="flex-row items-start gap-3">
      <View className="h-8 w-8 items-center justify-center rounded-lg bg-secondary">
        <LucideIcon name={pieceInfo(k).icon} className="h-4 w-4 text-secondary-foreground" />
      </View>
      <View className="flex-1">
        <Text className="text-caption uppercase tracking-[1.5px] text-tertiary">{label}</Text>
        <Text className="text-h5">{t}</Text>
      </View>
    </View>
  );
}

/** Send your partner a whole scene you want right now; answer theirs. */
export function SpontaneousView({ ctx }: { ctx: DateNightCtx }) {
  const { uid, rid, role, partnerName, pools, desire, label } = ctx;
  const { sent, received } = useMemo(
    () => spontaneousOf(desire.mine, desire.theirs, rid),
    [desire.mine, desire.theirs, rid],
  );
  const keys = spontPieces(role);
  const [soon, setSoon] = useState<Soon>("Right now");
  const [picked, setPicked] = useState<Partial<Record<PieceKey, string>>>({});
  const [note, setNote] = useState("");
  const [choosing, setChoosing] = useState<PieceKey | null>(null);
  const { spinning, reel, roll } = useReel();
  const send = useAction();
  const reply = useAction();
  const back = useAction();
  // Outfits are worn by whoever receives the scene.
  const sceneLabel = (k: PieceKey, receiver: "me" | "partner") =>
    k === "outfitHer" || k === "outfitHim" ? (receiver === "me" ? "What you wear" : "What " + partnerName + " wears") : label(k);

  const chosen = keys.filter((k) => !!picked[k]);

  function spinOne(k: PieceKey) {
    const pick = draw(pools[k], picked[k]);
    if (!pick) return;
    void roll(k, pools[k], async () => setPicked((p) => ({ ...p, [k]: pick.t })));
  }
  function spinAll() {
    const next = { ...picked };
    for (const k of keys) if (!next[k]) next[k] = draw(pools[k])?.t;
    setPicked(next);
    buzz("success");
  }

  return (
    <>
      {!!received && (
        <Card glow>
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Flame" className="h-5 w-5 text-tertiary" />
            <Eyebrow>{partnerName + " wants you · " + (received.soon || "Right now")}</Eyebrow>
          </View>
          <View className="gap-3">
            {received.pieces.map((p) => (
              <SceneLine key={p.key} k={p.key} t={p.t} label={sceneLabel(p.key, "me")} />
            ))}
          </View>
          {!!received.note && <Text className="text-body italic leading-6">“{received.note}”</Text>}
          <View className="flex-row flex-wrap gap-2">
            <Meta icon="Clock" text={formatWhen(received.at)} />
            {!!received.reply && (
              <Meta icon="Check" tone="success" text={"You said: " + REPLIES.find((r) => r.key === received.reply)?.label} />
            )}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {REPLIES.map((r) => (
              <SmallButton
                key={r.key}
                icon={r.icon}
                label={r.label}
                disabled={reply.busy || received.reply === r.key}
                onPress={() =>
                  void reply.run(async () => {
                    await replySpontaneous(uid, rid, received.id, r.key);
                    await desire.reload();
                    buzz("success");
                    const failed = await ping(rid, r.key === "later" ? "custom" : "playful", REPLY_WORDS[r.key]);
                    reply.setMessage(
                      failed ? "Answer saved — " + partnerName + " sees it here, but the alert didn’t go out: " + failed : "",
                    );
                  })
                }
              />
            ))}
          </View>
          <ErrorBox message={reply.error} />
          {!!reply.message && <Hint>{reply.message}</Hint>}
        </Card>
      )}

      {!!sent && (
        <Card>
          <Eyebrow>{"Your scene · sent " + formatWhen(sent.at)}</Eyebrow>
          <View className="gap-3">
            {sent.pieces.map((p) => (
              <SceneLine key={p.key} k={p.key} t={p.t} label={sceneLabel(p.key, "partner")} />
            ))}
          </View>
          {!!sent.note && <Text className="text-body italic leading-6">“{sent.note}”</Text>}
          <Meta
            icon={sent.reply === "later" ? "CloudRain" : sent.reply ? "Flame" : "Hourglass"}
            tone={sent.reply && sent.reply !== "later" ? "gold" : undefined}
            text={
              sent.reply
                ? partnerName + ": " + REPLIES.find((r) => r.key === sent.reply)?.label
                : "Waiting for " + partnerName + "…"
            }
          />
          <View className="flex-row">
            <SmallButton
              icon="Undo2"
              label="Take it back"
              disabled={back.busy}
              onPress={() =>
                void back.run(async () => {
                  await withdrawSpontaneous(uid, rid);
                  await desire.reload();
                })
              }
            />
          </View>
          <ErrorBox message={back.error} />
        </Card>
      )}

      <Card>
        <Eyebrow>{sent ? "Build another" : "Build your scene"}</Eyebrow>
        <Choice label="When" choices={[...SOON]} value={soon} onChange={(v) => setSoon(v as Soon)} />
        <View className="gap-4">
          {keys.map((k) => {
            const empty = !pools[k].length;
            const isSpinning = spinning === k;
            return (
              <View key={k} className="gap-2">
                <View className="flex-row items-center gap-3">
                  <View className="h-8 w-8 items-center justify-center rounded-lg bg-secondary">
                    <LucideIcon name={pieceInfo(k).icon} className="h-4 w-4 text-secondary-foreground" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-caption uppercase tracking-[1.5px] text-tertiary">{sceneLabel(k, "partner")}</Text>
                    <Text
                      className={"text-h5" + (picked[k] || isSpinning ? "" : " text-muted-foreground")}
                      numberOfLines={isSpinning ? 1 : undefined}
                    >
                      {isSpinning ? reel || "…" : picked[k] || (empty ? "Nothing you both want yet" : "Not in this one")}
                    </Text>
                  </View>
                </View>
                {!empty && (
                  <View className="flex-row flex-wrap gap-2 pl-11">
                    <SmallButton icon="Dices" label="Spin" accessibilityLabel={"Spin " + sceneLabel(k, "partner")} disabled={!!spinning} onPress={() => spinOne(k)} />
                    <SmallButton icon="List" label="Choose" accessibilityLabel={"Choose " + sceneLabel(k, "partner")} disabled={!!spinning} onPress={() => setChoosing(k)} />
                    {!!picked[k] && (
                      <SmallButton
                        icon="X"
                        label="Leave out"
                        accessibilityLabel={"Leave out " + sceneLabel(k, "partner")}
                        onPress={() => setPicked((p) => ({ ...p, [k]: undefined }))}
                      />
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
        <View className="flex-row">
          <SmallButton icon="Shuffle" label="Spin the rest" disabled={!!spinning} onPress={spinAll} />
        </View>
        <Field
          label="A note (optional)"
          value={note}
          onChange={setNote}
          maxLength={NOTE_MAX}
          placeholder="What you’ll do to them, in a few words"
        />
        <Hint>
          {chosen.length
            ? partnerName + " gets an alert and can answer On my way, Give me 10 or Rain check."
            : "Spin or choose at least one thing."}
        </Hint>
        <Action
          label={send.busy ? "Sending…" : "Send it now"}
          icon="Send"
          disabled={!chosen.length || send.busy || !!spinning}
          onPress={() =>
            void send.run(async () => {
              const scene = {
                id: randomUUID(),
                soon,
                pieces: chosen.map((k) => ({ key: k, t: picked[k]! })),
                note,
              };
              await sendSpontaneous(uid, rid, scene);
              await desire.reload();
              setPicked({});
              setNote("");
              buzz("success");
              const failed = await ping(rid, "playful", spontMessage(scene));
              send.setMessage(
                failed
                  ? "Sent — " + partnerName + " sees it on this screen, but the alert didn’t go out: " + failed
                  : "Sent. " + partnerName + " has it.",
              );
            })
          }
        />
        <ErrorBox message={send.error} />
        {!!send.message && <Hint>{send.message}</Hint>}
      </Card>

      <Sheet
        open={!!choosing}
        onClose={() => setChoosing(null)}
        eyebrow="Spontaneous"
        title={choosing ? "Choose: " + sceneLabel(choosing, "partner") : ""}
      >
        {!!choosing &&
          pools[choosing].map((o) => {
            const on = picked[choosing] === o.t;
            return (
              <Pressable
                key={o.t}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setPicked((p) => ({ ...p, [choosing]: o.t }));
                  setChoosing(null);
                }}
                className={
                  "gap-1 rounded-2xl border p-4 active:bg-muted web:hover:bg-muted " +
                  (on ? "border-primary bg-secondary" : "border-border bg-card")
                }
              >
                <Text className="text-h5">{o.t}</Text>
                {!!o.d && <Text className="text-caption leading-5 text-muted-foreground">{o.d}</Text>}
                {!!o.w && <Text className="text-caption text-tertiary">{o.w}</Text>}
              </Pressable>
            );
          })}
      </Sheet>
    </>
  );
}
