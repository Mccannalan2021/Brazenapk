import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { ErrorBox, Eyebrow, Hint, Sheet, Text, Toggle, useAction } from "./ui";
import { useBM } from "~/lib/bm/provider";
import type { useDesire } from "~/lib/bm/desire";
import { HOST_NAME, parseTempt, saveTempt } from "~/lib/bm/host";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import LucideIcon from "~/lib/icons/LucideIcon";

/**
 * Her opt-in for Scott's forbidden-flirt game. Only she can switch it; He sees whether it's on.
 * Off (the default) or "stop" in chat means Scott is simply warm and kind.
 * Shown as one compact row; the full explanation opens in a sheet from the info button.
 */
export function TemptCard({ desire }: { desire: ReturnType<typeof useDesire> }) {
  const bm = useBM();
  const a = useAction();
  const [info, setInfo] = useState(false);
  const wife = bm.relationship?.role === "wife";
  const rid = bm.relationship?.relationship_id ?? "";
  const on = parseTempt((wife ? desire.mine : desire.theirs)?.answers, rid);
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const title = wife
    ? on
      ? HOST_NAME + " is trying to tempt you"
      : "Let " + HOST_NAME + " tempt me"
    : on
      ? "Your " + her + " lets " + HOST_NAME + " tempt her"
      : HOST_NAME + " is behaving with her";
  const line = wife
    ? "Your game. Switch it off or say stop — he stops at once."
    : "Only she controls this. " + HOST_NAME + " stops the moment she says so.";
  const full = wife
    ? "When it’s on, " +
      HOST_NAME +
      " flirts relentlessly, sulks when you play hard to get, and calls you a bad girl when you flirt back — hoping " +
      his +
      " never finds out. Switch it off, or tell him to stop, and he stops at once."
    : "Only she controls this. It’s a game she chose — " +
      HOST_NAME +
      " stops the moment she says so.";
  // Until her saved status has loaded, hold the space instead of flashing "off".
  if (!desire.ready)
    return <View className="h-20 rounded-2xl border border-border bg-card" />;
  return (
    <View
      className={
        "gap-2 rounded-3xl border px-4 py-3 " +
        (on ? "border-tertiary/50 bg-secondary" : "border-border bg-card")
      }
    >
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-muted">
          <LucideIcon
            name="Sparkles"
            className={on ? "h-5 w-5 text-tertiary" : "h-5 w-5 text-muted-foreground"}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title + ". What is this?"}
          onPress={() => setInfo(true)}
          className="flex-1 gap-0.5 rounded-xl web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <View className="flex-row items-center gap-1.5">
            <Eyebrow>{HOST_NAME + " after dark"}</Eyebrow>
            <LucideIcon name="Info" className="h-3.5 w-3.5 text-tertiary" />
          </View>
          <Text className="text-h5">{title}</Text>
          <Text className="text-caption leading-4 text-muted-foreground">{line}</Text>
        </Pressable>
        {wife && (
          <Toggle
            label={"Let " + HOST_NAME + " tempt me"}
            value={on}
            disabled={a.busy || desire.loading || desire.unavailable || !rid}
            onPress={() =>
              void a.run(async () => {
                if (!desire.me) throw new Error("Sign in again.");
                await saveTempt(desire.me, rid, !on);
                await desire.reload();
              })
            }
          />
        )}
      </View>
      <ErrorBox message={a.error} />
      <Sheet
        open={info}
        onClose={() => setInfo(false)}
        eyebrow={HOST_NAME + " after dark"}
        title={wife ? "Let " + HOST_NAME + " tempt you" : "Her game with " + HOST_NAME}
      >
        <Hint>{full}</Hint>
        <Hint>
          {wife
            ? "It stays off unless you switch it on. " + his + " can see whether it’s on."
            : "It stays off unless she switches it on, and she can switch it off any time."}
        </Hint>
      </Sheet>
    </View>
  );
}
