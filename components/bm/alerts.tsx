import React, { useCallback, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { AddPhoto } from "./photo";
import { alertPhotoPath, uploadAlertPhoto, type AlertPhoto } from "~/lib/bm/alert-proof";
import { randomUUID } from "expo-crypto";
import { Action, Card, Choice, ErrorBox, Eyebrow, Field, Hint, Text, useAction } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  ALERT_OPTIONS,
  alertCapabilities,
  dispatchAlert,
  saveAlert,
  type AlertKey,
} from "~/lib/bm/alerts";

/** What a finished send reports back: the chosen line, whether it reached their inbox, and any email note. */
export type AlertSent = { label: string; inbox: boolean; detail: string };
type Caps = Awaited<ReturnType<typeof alertCapabilities>>;

/** The partner's title, as the viewer calls them. */
function usePartner() {
  const bm = useBM();
  const husband = bm.relationship?.role === "husband";
  return {
    partner: husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship),
    their: husband ? "her" : "his",
  };
}

/**
 * The Send form (preset line, optional words, optional photo, optional email nudge). Used inside
 * the Inbox's Send sheet. Send is pressable as soon as there's something to send; anything that
 * blocks it is said in words beside the button instead of a silently dead button.
 */
export function AlertCompose({
  onSent,
  initialEvent,
}: {
  onSent: (sent: AlertSent) => void;
  /** A preset to start on (Take a break opens on "space"); still changeable. */
  initialEvent?: AlertKey;
}) {
  const bm = useBM(),
    a = useAction(),
    rid = bm.relationship?.relationship_id ?? "";
  const { partner } = usePartner();
  const [event, setEvent] = useState<AlertKey | null>(initialEvent ?? null),
    [message, setMessage] = useState(""),
    [email, setEmail] = useState(false),
    [caps, setCaps] = useState<Caps | null>(null),
    [capsError, setCapsError] = useState(""),
    [photo, setPhoto] = useState<AlertPhoto | null>(null),
    [attempted, setAttempted] = useState(false),
    [logged, setLogged] = useState(false);
  const id = useRef(randomUUID());
  const checking = useRef<Promise<Caps | null> | null>(null);
  const joined = !!bm.relationship?.partner_joined;
  // Typing words without picking a line makes it "Something else".
  const chosen: AlertKey | null = event ?? (message.trim() ? "custom" : null);
  const option = ALERT_OPTIONS.find((x) => x.key === chosen);
  const check = useCallback(() => {
    const p = alertCapabilities(rid)
      .then((x) => {
        setCaps(x);
        if (!x.email) setEmail(false);
        setCapsError("");
        return x;
      })
      .catch((e: unknown) => {
        setCaps(null);
        setEmail(false);
        setCapsError(e instanceof Error ? e.message : "Couldn’t check notifications.");
        return null;
      });
    checking.current = p;
    return p;
  }, [rid]);
  useFocusEffect(
    useCallback(() => {
      if (rid) void check();
    }, [rid, check]),
  );
  // Plain-words reasons the send can't go through as it stands (shown beside the button).
  const blocked = !joined
    ? "Link with " + partner + " first — nothing can be shared until you’re connected."
    : chosen === "custom" && !message.trim()
      ? "“Something else” needs a few words."
      : !!caps && !caps.textOnly && caps.proof && !photo
        ? "Words-only alerts are almost ready — add a photo to send for now."
        : "";
  const empty = !chosen;
  async function send() {
    if (!bm.session || !rid || !joined)
      throw new Error("Link with " + partner + " before sharing an update.");
    if (!chosen) throw new Error("Pick what you’d like to share, or write a few words.");
    // Never wait on, or be blocked by, the availability check: the server has the final say.
    const known = caps ?? (await (checking.current ?? check()));
    if (!logged) {
      if (chosen === "custom" && !message.trim())
        throw new Error("Say what it is — “Something else” needs a few words.");
      // Locks the words and photo so a retry re-sends exactly the same alert (no duplicates).
      setAttempted(true);
      let path: string | null = null;
      if (photo) {
        try {
          path = alertPhotoPath(rid, bm.session.user.id, id.current, photo.mime);
          await uploadAlertPhoto(path, photo);
        } catch {
          // Nothing was registered yet: unlock, and use a fresh id so a new photo can't collide.
          id.current = randomUUID();
          setAttempted(false);
          throw new Error("The photo didn’t upload. Try again, or remove it to send just the words.");
        }
      }
      try {
        // Words are optional: the chosen line itself is the message when nothing is added.
        await saveAlert(rid, id.current, chosen, message.trim() || option?.label || "", path);
      } catch (e) {
        // Nothing was saved, so let them edit and try again.
        setAttempted(false);
        throw e;
      }
      setLogged(true);
    }
    await bm.refresh();
    const label = option?.label ?? "Sent";
    // Unknown availability (check failed): still try to notify; the function decides.
    if (known && !known.dispatch) {
      onSent({ label, inbox: false, detail: "" });
      return;
    }
    const wantsEmail = email && !!known?.email;
    const status = await dispatchAlert(id.current, wantsEmail);
    onSent({
      label,
      inbox: true,
      detail: !wantsEmail
        ? ""
        : status === "sent"
          ? "A discreet email nudge is on its way too."
          : status === "queued"
            ? "A discreet email nudge is queued too."
            : "The email nudge didn’t go out this time — the app has it.",
    });
  }
  return (
    <View className="gap-4">
      {!logged && (
        <>
          <Choice
            label="What would you like to share?"
            choices={ALERT_OPTIONS.map((x) => x.label)}
            value={event ? (option?.label ?? "") : ""}
            onChange={(label) => {
              const next = ALERT_OPTIONS.find((x) => x.label === label);
              if (next && !attempted) setEvent(next.key);
            }}
          />
          {!!option && (
            <View className="flex-row items-start gap-2.5 rounded-2xl bg-secondary px-4 py-3">
              <LucideIcon name="Sparkles" className="mt-0.5 h-4 w-4 text-tertiary" />
              <View className="flex-1 gap-0.5">
                <Text className="text-h6 text-secondary-foreground">{option.label}</Text>
                <Text className="text-caption leading-5 text-secondary-foreground">
                  {option.blurb}
                </Text>
              </View>
            </View>
          )}
          <Field
            label={chosen === "custom" ? "Say it in your words" : "Add a few words (optional)"}
            multiline
            value={message}
            onChange={(value) => {
              if (!attempted) setMessage(value);
            }}
            maxLength={600}
            placeholder={
              chosen === "custom" ? "What’s on your mind?" : "Say a little more — or just send it"
            }
          />
          {!!caps?.proof && (
            <View className="gap-2">
              <Text className="text-h6">{caps.textOnly ? "Photo (optional)" : "Photo"}</Text>
              <AddPhoto
                value={photo}
                onChange={setPhoto}
                disabled={a.busy || !joined || attempted}
                label="Add a photo"
              />
            </View>
          )}
        </>
      )}
      {!!caps?.email && !logged && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={"Also email " + partner}
          accessibilityState={{ checked: email, disabled: a.busy }}
          disabled={a.busy}
          onPress={() => setEmail((x) => !x)}
          className="min-h-12 flex-row items-center gap-3 rounded-xl web:focus-visible:ring-2 web:focus-visible:ring-ring"
        >
          <View
            className={
              email
                ? "h-6 w-6 rounded-md bg-primary items-center justify-center"
                : "h-6 w-6 rounded-md border border-muted-foreground"
            }
          >
            {email && <LucideIcon name="Check" className="h-4 w-4 text-primary-foreground" />}
          </View>
          <View className="flex-1">
            <Text className="text-h6">{"Also email " + partner}</Text>
            <Text className="text-caption text-muted-foreground">
              A discreet nudge to open the app — no intimate details.
            </Text>
          </View>
        </Pressable>
      )}
      <ErrorBox message={a.error} />
      {!a.error && !logged && !!blocked && (
        <View className="flex-row items-start gap-2">
          <LucideIcon name="Info" className="mt-0.5 h-4 w-4 text-tertiary" />
          <Text className="flex-1 text-caption leading-5 text-secondary-foreground">{blocked}</Text>
        </View>
      )}
      {!a.error && !!capsError && (
        <Text className="text-caption leading-5 text-muted-foreground">
          {"Couldn’t check email and photo options just now — you can still send."}
        </Text>
      )}
      <Action
        label={
          a.busy
            ? "Sending…"
            : logged
              ? "Retry notification"
              : empty
                ? "Pick something to send"
                : "Send to " + partner
        }
        icon="Send"
        disabled={a.busy || (empty && !logged)}
        onPress={() => void a.run(send)}
      />
      {!logged && <Hint>A wish is an invitation, never an obligation.</Hint>}
    </View>
  );
}

/** The "Sent" confirmation shown at the top of the Inbox after a send. */
export function AlertSentCard({
  sent,
  onAgain,
  onDismiss,
}: {
  sent: AlertSent;
  onAgain: () => void;
  onDismiss: () => void;
}) {
  const { partner, their } = usePartner();
  return (
    <Card glow>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-full bg-primary">
          <LucideIcon name="Check" className="h-5 w-5 text-primary-foreground" />
        </View>
        <View className="flex-1 gap-0.5">
          <Eyebrow>{sent.label}</Eyebrow>
          <Text accessibilityRole="alert" className="text-h3">
            Sent
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          hitSlop={10}
          onPress={onDismiss}
          className="h-9 w-9 items-center justify-center rounded-full bg-muted active:opacity-70"
        >
          <LucideIcon name="X" className="h-4 w-4 text-foreground" />
        </Pressable>
      </View>
      <Text className="text-body leading-6 text-secondary-foreground">
        {sent.inbox
          ? partner + " will see it in " + their + " inbox."
          : "It’s in your shared inbox — " + partner + " will see it there."}
      </Text>
      {!!sent.detail && (
        <Text className="text-caption leading-5 text-muted-foreground">{sent.detail}</Text>
      )}
      <Action label="Send another" icon="Send" secondary onPress={onAgain} />
    </Card>
  );
}

