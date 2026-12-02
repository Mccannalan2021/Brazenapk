import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { Action, Choice, ErrorBox, Field, Hint, Sheet, Text, useAction } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { useDesire } from "~/lib/bm/desire";
import { useIntimacy } from "~/lib/bm/intimacy";
import {
  CUSTOM_TITLE_CHOICE,
  HUSBAND_TITLE_OPTIONS,
  TITLE_MAX,
  WIFE_TITLE_OPTIONS,
  husbandTitle,
  wifeTitle,
} from "~/lib/bm/titles";
import { TITLES_CHOSEN_KEY, saveTitles } from "~/lib/bm/title-prompt";

// Shown at most once per app run even before her row reloads with the "prompted" mark.
let shown = false;

/**
 * Her names sheet: what she wants to be called and what she'll call him — her five options or
 * a name she types. Whatever she saves is what the whole app calls you both.
 */
export function TitleSheet({
  open,
  onClose,
  firstTime = false,
}: {
  open: boolean;
  onClose: () => void;
  firstTime?: boolean;
}) {
  const bm = useBM();
  const desire = useDesire();
  const intimacy = useIntimacy();
  const a = useAction();
  const currentHer = wifeTitle(bm.relationship);
  const currentHis = husbandTitle(bm.relationship);
  const [her, setHer] = useState(currentHer);
  const [his, setHis] = useState(currentHis);
  const [herCustom, setHerCustom] = useState("");
  const [hisCustom, setHisCustom] = useState("");
  // Start from what she has now each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    a.clear();
    const inHer = WIFE_TITLE_OPTIONS.includes(currentHer);
    const inHis = HUSBAND_TITLE_OPTIONS.includes(currentHis);
    setHer(inHer ? currentHer : CUSTOM_TITLE_CHOICE);
    setHerCustom(inHer ? "" : currentHer);
    setHis(inHis ? currentHis : CUSTOM_TITLE_CHOICE);
    setHisCustom(inHis ? "" : currentHis);
    // Only reset when it opens, never while she types.
  }, [open]);
  const herValue = her === CUSTOM_TITLE_CHOICE ? herCustom : her;
  const hisValue = his === CUSTOM_TITLE_CHOICE ? hisCustom : his;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={firstTime}
      eyebrow={firstTime ? "Before anything else" : "Names & titles"}
      title="What should he call you?"
    >
      <Hint>
        Your choice, always. Whatever you pick is what the whole app calls you both — change it any
        time from your settings.
      </Hint>
      <Choice
        label="Call me…"
        choices={[...WIFE_TITLE_OPTIONS, CUSTOM_TITLE_CHOICE]}
        value={her}
        onChange={setHer}
        display={(v) => (v === CUSTOM_TITLE_CHOICE ? "Type my own…" : v)}
      />
      {her === CUSTOM_TITLE_CHOICE && (
        <Field
          label="The name you want"
          value={herCustom}
          onChange={setHerCustom}
          maxLength={TITLE_MAX}
          placeholder="Type the name you want"
        />
      )}
      <View className="h-px bg-border" />
      <Text className="text-h4">And what will you call him?</Text>
      <Choice
        label="I’ll call him…"
        choices={[...HUSBAND_TITLE_OPTIONS, CUSTOM_TITLE_CHOICE]}
        value={his}
        onChange={setHis}
        display={(v) => (v === CUSTOM_TITLE_CHOICE ? "Type my own…" : v)}
      />
      {his === CUSTOM_TITLE_CHOICE && (
        <Field
          label="What you’ll call him"
          value={hisCustom}
          onChange={setHisCustom}
          maxLength={TITLE_MAX}
          placeholder="Type what you’ll call him"
        />
      )}
      <ErrorBox message={a.error} />
      <Action
        icon="Check"
        label={a.busy ? "Saving…" : "That’s me — save"}
        disabled={a.busy || !herValue.trim() || !hisValue.trim()}
        onPress={() =>
          void a.run(async () => {
            const uid = bm.session?.user.id;
            if (!uid) throw new Error("Sign in again to save this.");
            await saveTitles(uid, herValue, hisValue, intimacy.mine);
            await Promise.all([bm.refresh(), desire.reload(), intimacy.reload()]);
            onClose();
          })
        }
      />
      {!firstTime && <Action label="Cancel" secondary disabled={a.busy} onPress={onClose} />}
    </Sheet>
  );
}

/**
 * The next time she logs in / opens the app, the Wife must pick her names: the sheet can't be
 * dismissed (no "Not now", no X) until she saves. Once saved it never shows again; later changes
 * go through Us → Names & titles.
 */
export function TitlePrompt() {
  const bm = useBM();
  const desire = useDesire();
  const wife = bm.relationship?.role === "wife";
  const joined = !!bm.relationship?.partner_joined;
  const answers = desire.mine?.answers;
  const done = !!answers?.[TITLES_CHOSEN_KEY];
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const uid = bm.session?.user.id;
    if (!wife || !joined || !uid || !desire.ready || desire.unavailable || done || shown) return;
    shown = true;
    setOpen(true);
  }, [wife, joined, desire.ready, desire.unavailable, done, bm.session?.user.id]);
  if (!wife) return null;
  return <TitleSheet open={open} firstTime onClose={() => setOpen(false)} />;
}
