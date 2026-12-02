import React, { useCallback, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Action, Busy, Card, ErrorBox, Heading, Hint, Page, Text, useAction } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { rereadFamilyPlanning } from "~/lib/bm/features";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import LucideIcon from "~/lib/icons/LucideIcon";
import {
  PREGNANCY_PRIVACY,
  pregnancyNotReady,
  pregnancyStatus,
  setPregnancyChoice,
  type PregnancyStatus,
} from "~/lib/bm/pregnancy";
import { R } from "~/lib/bm/routes";
export function PregnancyScreen() {
  const bm = useBM(),
    a = useAction();
  const rid = bm.relationship?.relationship_id ?? "",
    joined = !!bm.relationship?.partner_joined;
  const [status, setStatus] = useState<PregnancyStatus | null>(null),
    [loading, setLoading] = useState(true),
    [unavailable, setUnavailable] = useState(false),
    [error, setError] = useState("");
  const ticket = useRef(0),
    saving = useRef(false);
  const reload = useCallback(async () => {
    if (saving.current) return;
    const t = ++ticket.current;
    if (!rid || !joined) {
      setStatus(null);
      setLoading(false);
      return;
    }
    try {
      const result = await pregnancyStatus(rid);
      if (t !== ticket.current) return;
      setStatus(result);
      setUnavailable(false);
      setError("");
    } catch (e) {
      if (t !== ticket.current) return;
      const err = e as { code?: string; message?: string };
      const missing = pregnancyNotReady({ code: err?.code, message: err?.message ?? "" });
      setStatus(null);
      setUnavailable(missing);
      setError(missing ? "" : "Couldn’t check your private choice. Refresh to try again.");
    } finally {
      if (t === ticket.current) setLoading(false);
    }
  }, [rid, joined]);
  useFocusEffect(
    useCallback(() => {
      setStatus(null);
      setLoading(true);
      setUnavailable(false);
      setError("");
      void reload();
      const timer = setInterval(() => void reload(), 30000);
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") void reload();
      });
      return () => {
        ticket.current++;
        clearInterval(timer);
        sub.remove();
      };
    }, [reload]),
  );
  async function toggle() {
    if (!status || !rid || !joined || unavailable) return;
    saving.current = true;
    const t = ++ticket.current;
    try {
      const result = await setPregnancyChoice(rid, !status.selected);
      if (t !== ticket.current) return;
      setStatus(result);
      a.setMessage(
        result.matched
          ? "You both selected it. Your shared plan is ready."
          : result.selected
            ? "Your choice is saved privately."
            : "Your choice is cleared.",
      );
      // Family planning opens (or closes again) with the shared yes.
      void rereadFamilyPlanning(bm.session?.user.id ?? "", rid);
      await bm.refresh();
    } catch (e) {
      if (t === ticket.current) {
        setStatus(null);
        setError("Refresh to confirm your current choice.");
      }
      throw e;
    } finally {
      saving.current = false;
    }
  }
  const disabled = loading || a.busy || unavailable || !joined || !status || !!error;
  return (
    <Page>
      <Heading
        title="Get Pregnant"
        subtitle="A private choice. A shared next chapter, only when you both want it."
      />
      {!joined && (
        <Card>
          <Text className="text-h3">Link with your partner first</Text>
          <Hint>This option is for your connected relationship. No choice has been saved.</Hint>
        </Card>
      )}
      {loading && <Busy />}
      {unavailable && (
        <Card>
          <Text className="text-h3">Private matching is being set up</Text>
          <Hint>
            This option isn’t active yet. Your selection cannot be saved, and no request, task or
            notification has been created.
          </Hint>
        </Card>
      )}
      <Card glow>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="Get Pregnant — my private choice"
          accessibilityState={{ checked: status?.selected ?? false, disabled }}
          disabled={disabled}
          onPress={() => void a.run(toggle)}
          className="min-h-16 flex-row items-center gap-4 rounded-2xl p-3 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <View
            className={
              status?.selected
                ? "h-7 w-7 rounded-lg border border-primary bg-primary items-center justify-center"
                : "h-7 w-7 rounded-lg border border-muted-foreground items-center justify-center"
            }
          >
            {!!status?.selected && (
              <LucideIcon name="Check" className="h-5 w-5 text-primary-foreground" />
            )}
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-h4">I’d like to try for a baby</Text>
            <Hint>
              {a.busy
                ? "Saving your choice…"
                : status?.selected
                  ? "Selected by you"
                  : "My private choice"}
            </Hint>
          </View>
        </Pressable>
        <Hint>{PREGNANCY_PRIVACY}</Hint>
        <Hint>
          Neither of you sees the other’s choice until you both pick it. Uncheck yours any time.
        </Hint>
      </Card>
      {!!status?.matched && (
        <Card>
          <Text className="text-h3">You both selected it</Text>
          <Hint>Your shared next step is ready.</Hint>
          <Text className="text-h6">
            {bm.relationship?.role === "husband"
              ? husbandTitle(bm.relationship) + "’s request"
              : wifeTitle(bm.relationship) + "’s task"}
          </Text>
          <Hint>Talk together about trying for pregnancy and agree on your next steps.</Hint>
          <Hint>This is an invitation to talk. Either of you can change your mind.</Hint>
          <Action label="Open my inbox" secondary onPress={() => router.push(R.notifications)} />
        </Card>
      )}
      <ErrorBox message={error || a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
      <Hint>
        It’s an invitation to talk about pregnancy — not a promise, and never an obligation.
      </Hint>
      {!!(error || a.error) && (
        <Action
          label="Try again"
          icon="RefreshCw"
          secondary
          disabled={a.busy || loading || !joined}
          onPress={() => {
            setLoading(true);
            void reload();
          }}
        />
      )}
    </Page>
  );
}
