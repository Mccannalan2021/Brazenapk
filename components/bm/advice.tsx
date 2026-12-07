import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  Page,
  SmallButton,
  Text,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  type ChatLine,
  actionOf,
  adviceTold,
  askHost,
  saveAdviceTold,
} from "~/lib/bm/host";
import { usePowers } from "~/lib/bm/powers";
import { PERSONAS, usePersona } from "~/lib/bm/persona";
import { EditCard, PausedHostScreen } from "./host";
import { HOST_PAUSED_IN_DEVELOPMENT } from "~/lib/bm/host-name";

type Line = { id: string; from: "you" | "scott"; text: string; edits?: ChatLine["edits"] };
let lineId = 0;
const nextId = () => "a" + ++lineId;
const STARTERS = [
  "How are we doing lately?",
  "What should we try next?",
  "Where do we disagree without saying it?",
  "How do I make this week feel special?",
];

/**
 * /advice — Scott's Relationship Advice (contract B6). Scott answers either of them from everything
 * the couple keeps in the app, private marks and notes included (Get Pregnant choices too, since developer mode).
 * Both partners are told once before their first question. No profile edits; with his powers on,
 * Scott may propose actions here too, each a card he confirms.
 */
export function AdviceScreen() {
  if (HOST_PAUSED_IN_DEVELOPMENT) return <PausedHostScreen />;
  return <ActiveAdviceScreen />;
}
function ActiveAdviceScreen() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const partner =
    bm.relationship?.role === "husband"
      ? wifeTitle(bm.relationship)
      : husbandTitle(bm.relationship);
  const [told, setTold] = useState<boolean | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [quick, setQuick] = useState<string[]>(STARTERS);
  const [input, setInput] = useState("");
  const turns = useRef<unknown[]>([]);
  const a = useAction();
  const powers = usePowers();
  // Isabel answers here too when she's this user's pick.
  const voice = usePersona();
  const who = PERSONAS[voice.persona].name;
  const [acting, setActing] = useState(false);
  const queue = useRef(Promise.resolve());
  function setEditState(
    id: string,
    i: number,
    state: "saved" | "skipped" | "pending",
    error?: string,
  ) {
    setLines((ls) =>
      ls.map((l) =>
        l.id === id && l.edits
          ? { ...l, edits: l.edits.map((x, j) => (j === i ? { ...x, state, error } : x)) }
          : l,
      ),
    );
  }
  function act(line: Line, i: number) {
    const edit = line.edits?.[i]?.edit;
    if (!edit) return;
    setEditState(line.id, i, "saved");
    // One at a time, so two actions on the same item never race.
    queue.current = queue.current.then(async () => {
      setActing(true);
      try {
        await powers.run(actionOf(edit));
      } catch (e) {
        setEditState(
          line.id,
          i,
          "pending",
          e instanceof Error ? e.message : "That didn’t go through. Try again.",
        );
      } finally {
        setActing(false);
      }
    });
  }
  useEffect(() => {
    if (uid) void adviceTold(uid).then(setTold);
  }, [uid]);
  const ask = (text: string) =>
    void a.run(async () => {
      const q = text.trim();
      if (!q) return;
      setLines((l) => [...l, { id: nextId(), from: "you", text: q }]);
      setInput("");
      const r = await askHost(turns.current, q, powers.block(), "advice", voice.persona);
      turns.current = [...turns.current, ...r.turn];
      setLines((l) => [
        ...l,
        {
          id: nextId(),
          from: "scott",
          text: r.reply || "…",
          edits: r.edits.length
            ? r.edits.map((edit) => ({ edit, state: "pending" as const }))
            : undefined,
        },
      ]);
      setQuick(r.quick);
    });
  return (
    <Page>
      <Heading
        eyebrow={who + "’s relationship advice"}
        title={voice.persona === "isabel" ? "Ask her anything" : "Ask him anything"}
        subtitle={
          "About the two of you — from everything you keep here." +
          (powers.on ? " Ask, and " + (voice.persona === "isabel" ? "she" : "he") + " can act on it too." : "")
        }
      />
      {told === false ? (
        <Card glow>
          <LucideIcon name="Eye" className="h-6 w-6 text-tertiary" />
          <Text className="text-h4">{who + " sees everything."}</Text>
          <Text className="text-body leading-6">
            {who +
              " sees everything you both keep in Scott.AI — your Get Pregnant choices included, since you’re both its developers — and can answer either of you from it."}
          </Text>
          <Hint>
            {"That includes " + partner + "’s private marks and notes, and yours for them."}
          </Hint>
          <Action
            icon="Check"
            label="I understand"
            onPress={() =>
              void (async () => {
                await saveAdviceTold(uid);
                setTold(true);
              })()
            }
          />
        </Card>
      ) : told ? (
        <>
          {lines.map((l) => (
            <View key={l.id} className="gap-2">
              <View
                className={
                  "max-w-[88%] gap-1 rounded-3xl px-4 py-3 " +
                  (l.from === "you"
                    ? "self-end bg-primary"
                    : "self-start border border-border bg-card")
                }
              >
                {l.from === "scott" && <Eyebrow>{who}</Eyebrow>}
                <Text
                  quote={l.from === "scott" ? who + " › Advice" : undefined}
                  className={
                    "text-body leading-6 " + (l.from === "you" ? "text-primary-foreground" : "")
                  }
                >
                  {l.text}
                </Text>
              </View>
              {!!l.edits?.length && (
                <EditCard
                  line={{ id: l.id, from: "host", text: l.text, edits: l.edits }}
                  busy={a.busy || acting}
                  onSave={(i) => act(l, i)}
                  onSkip={(i) => setEditState(l.id, i, "skipped")}
                />
              )}
            </View>
          ))}
          {a.busy && <Hint>{who + " is thinking…"}</Hint>}
          {acting && <Hint>{who + " is doing it…"}</Hint>}
          <ErrorBox message={a.error} />
          {!a.busy && quick.length > 0 && (
            <View className="flex-row flex-wrap gap-2">
              {quick.map((q) => (
                <SmallButton key={q} icon="MessageCircle" label={q} onPress={() => ask(q)} />
              ))}
            </View>
          )}
          <Field
            label="Your question"
            value={input}
            onChange={setInput}
            multiline
            maxLength={1000}
            placeholder="What would make her feel most cherished this week?"
          />
          <Action
            icon="Send"
            label={a.busy ? "Asking…" : "Ask " + who}
            disabled={a.busy || !input.trim()}
            onPress={() => ask(input)}
          />
          <Hint>Not medical or legal advice. Conversations aren’t kept after you leave.</Hint>
        </>
      ) : null}
    </Page>
  );
}
