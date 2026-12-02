import React, { useCallback, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import {
  Action,
  Busy,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  MenuGroup,
  NavigationRow,
  Page,
  Sheet,
  Text,
  formatDate,
  useAction,
} from "./ui";
import { useBM } from "~/lib/bm/provider";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import LucideIcon from "~/lib/icons/LucideIcon";
import {
  METHODS,
  contraceptionNotReady,
  contraceptionStatus,
  proposeContraception,
  reviewContraception,
  type MethodKey,
  type ContraceptionProposal,
} from "~/lib/bm/contraception";
import { useItemParam } from "~/lib/bm/approvals";
import { FocusBar } from "./assignments-shared";
export function ContraceptionScreen() {
  const bm = useBM(),
    a = useAction();
  const rid = bm.relationship?.relationship_id ?? "",
    joined = !!bm.relationship?.partner_joined,
    wife = bm.relationship?.role === "wife";
  const [proposal, setProposal] = useState<ContraceptionProposal | null>(null),
    [loading, setLoading] = useState(true),
    [unavailable, setUnavailable] = useState(false),
    [error, setError] = useState("");
  const [methods, setMethods] = useState<MethodKey[]>([]),
    [note, setNote] = useState(""),
    [feedback, setFeedback] = useState(""),
    [editing, setEditing] = useState(false),
    [about, setAbout] = useState(false);
  const ticket = useRef(0),
    saving = useRef(false),
    ready = useRef(false);
  const reload = useCallback(async () => {
    if (saving.current) return;
    const t = ++ticket.current;
    ready.current = false;
    if (!rid || !joined) {
      setLoading(false);
      setProposal(null);
      return;
    }
    try {
      const x = await contraceptionStatus(rid);
      if (t !== ticket.current) return;
      setProposal(x.proposal);
      setUnavailable(false);
      setError("");
      ready.current = true;
    } catch (e) {
      if (t !== ticket.current) return;
      const missing = contraceptionNotReady(e as { code?: string; message?: string });
      setProposal(null);
      setUnavailable(missing);
      setError(missing ? "" : "Couldn’t load your contraception plan. Refresh to try again.");
    } finally {
      if (t === ticket.current) setLoading(false);
    }
  }, [rid, joined]);
  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      setProposal(null);
      setEditing(false);
      setMethods([]);
      setNote("");
      setFeedback("");
      setUnavailable(false);
      setError("");
      void reload();
      const timer = setInterval(() => void reload(), 30000);
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") void reload();
      });
      return () => {
        ticket.current++;
        ready.current = false;
        clearInterval(timer);
        sub.remove();
      };
    }, [reload]),
  );
  const disabled = loading || a.busy || unavailable || !joined || !!error;
  // `?item=<proposal id | "current">` (from Needs you): just the proposal and his review form.
  const { item, clear: clearItem } = useItemParam();
  const linked =
    !!item && !!proposal && (item === "current" || item === proposal.id) ? proposal : null;
  const focus =
    !item || loading
      ? null
      : !linked
        ? "missing"
        : linked.status === "pending" && !wife
          ? "one"
          : "handled";
  const focused = focus === "one" || focus === "handled";
  const drafting = wife && (editing || !proposal) && !focused;
  function choose(key: MethodKey) {
    setMethods((prev) =>
      prev.includes(key)
        ? prev.filter((k) => k !== key)
        : key === "none"
          ? [key]
          : [...prev.filter((k) => k !== "none"), key],
    );
  }
  async function submit(approve?: boolean) {
    if (!ready.current || disabled) return;
    if (wife && !methods.length) throw new Error("Choose at least one method first.");
    if (!wife && !feedback.trim())
      throw new Error("Add feedback before approving or requesting changes.");
    const t = ++ticket.current;
    saving.current = true;
    try {
      const x = wife
        ? await proposeContraception(rid, methods, note)
        : proposal
          ? await reviewContraception(rid, proposal, !!approve, feedback)
          : null;
      if (t !== ticket.current || !x) return;
      setProposal(x.proposal);
      setEditing(false);
      setFeedback("");
      a.setMessage(
        wife
          ? "Your proposal was sent for review."
          : approve
            ? "Approved with your feedback."
            : "Your feedback was sent with a request for changes.",
      );
      await bm.refresh();
    } catch (e) {
      if (t === ticket.current) {
        ready.current = false;
        setError("Refresh to confirm the latest plan before trying again.");
      }
      throw e;
    } finally {
      saving.current = false;
    }
  }
  const selectedHints = METHODS.filter((m) => "hint" in m && methods.includes(m.key));
  return (
    <Page>
      <Heading
        eyebrow="Just the two of you"
        title="Contraception"
        subtitle="Your plan, a conversation, and a little clarity."
      />
      {!!focus && (
        <FocusBar
          state={focus}
          onClear={clearItem}
          label={wifeTitle(bm.relationship) + "’s proposal is waiting for your feedback."}
        />
      )}
      {!joined && (
        <Card>
          <Text className="text-h4">Connect with your partner first</Text>
          <Hint>
            You can browse methods now. Sending a proposal and reviewing it require a linked
            relationship.
          </Hint>
        </Card>
      )}
      {loading && <Busy />}
      {unavailable && (
        <Card>
          <Text className="text-h4">Contraception reviews are being set up</Text>
          <Hint>
            Browse the methods below. Saving proposals and approvals isn’t available yet; nothing
            has been submitted or approved.
          </Hint>
        </Card>
      )}
      {!!proposal && (
        <Card glow>
          <View className="flex-row items-center gap-3">
            <View className="h-10 w-10 items-center justify-center rounded-full border border-primary/40 bg-background/40">
              <LucideIcon
                name={
                  proposal.status === "approved"
                    ? "HeartHandshake"
                    : proposal.status === "changes_requested"
                      ? "MessageCircleHeart"
                      : "Hourglass"
                }
                className="h-5 w-5 text-tertiary"
              />
            </View>
            <View className="flex-1 gap-0.5">
              <Eyebrow>Your latest plan</Eyebrow>
              <Text className="text-h4">
                {proposal.status === "approved"
                  ? "Approved"
                  : proposal.status === "changes_requested"
                    ? "Changes requested"
                    : "Awaiting " + husbandTitle(bm.relationship) + "’s review"}
              </Text>
            </View>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {proposal.methods.map((k) => (
              <View
                key={k}
                className="rounded-full border border-primary/40 bg-background/40 px-3 py-1.5"
              >
                <Text className="text-h6">{METHODS.find((m) => m.key === k)?.label}</Text>
              </View>
            ))}
          </View>
          {!!proposal.note && <Hint>{proposal.note}</Hint>}
          <Text className="text-caption text-muted-foreground">
            {"Proposed " + formatDate(proposal.submitted_at)}
          </Text>
          {!!proposal.feedback && (
            <View className="gap-0.5">
              <Text className="text-h6">{husbandTitle(bm.relationship) + "’s feedback"}</Text>
              <Hint>{proposal.feedback}</Hint>
            </View>
          )}
          {wife && !editing && (
            <Action
              label="Change my proposal"
              secondary
              disabled={disabled}
              onPress={() => {
                setMethods(proposal.methods);
                setNote(proposal.note);
                setEditing(true);
              }}
            />
          )}
          {!wife && proposal.status === "pending" && (
            <>
              <Field
                label="Feedback (required)"
                multiline
                value={feedback}
                onChange={setFeedback}
                maxLength={600}
                placeholder="Share your thoughts about this plan"
              />
              <Action
                label="Approve with feedback"
                disabled={disabled}
                onPress={() => void a.run(() => submit(true))}
              />
              <Action
                label="Request changes with feedback"
                secondary
                disabled={disabled}
                onPress={() => void a.run(() => submit(false))}
              />
            </>
          )}
        </Card>
      )}
      {!wife && !proposal && !loading && !unavailable && !error && (
        <Card>
          <Hint>
            {"No proposal yet. " +
              wifeTitle(bm.relationship) +
              " can choose methods and send you a plan to review."}
          </Hint>
        </Card>
      )}
      {focused ? null : drafting ? (
        <Card>
          <View className="gap-0.5">
            <Text accessibilityRole="header" className="text-h4">
              Choose your methods
            </Text>
            <Text className="text-caption text-muted-foreground">
              Choose the method or combination you want to discuss.
            </Text>
          </View>
          {GROUPS.map((group) => (
            <View key={group} className="gap-2">
              <Eyebrow>{group}</Eyebrow>
              <View className="flex-row flex-wrap gap-2">
                {METHODS.filter((m) => m.group === group).map((m) => {
                  const on = methods.includes(m.key);
                  return (
                    <Pressable
                      key={m.key}
                      accessibilityRole="checkbox"
                      accessibilityLabel={m.label}
                      accessibilityState={{ checked: on, disabled }}
                      aria-checked={on}
                      aria-disabled={disabled}
                      disabled={disabled}
                      onPress={() => choose(m.key)}
                      className={
                        "min-h-10 flex-row items-center gap-1.5 rounded-full border px-3.5 py-2 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                        (on
                          ? "border-primary bg-primary"
                          : "border-border bg-card active:bg-muted web:hover:bg-muted") +
                        (disabled ? " opacity-60" : "")
                      }
                    >
                      {on && (
                        <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />
                      )}
                      <Text
                        className={
                          on ? "text-h6 text-primary-foreground" : "text-h6 text-foreground"
                        }
                      >
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          <Caution />
          {selectedHints.map((m) => (
            <View key={m.key} className="flex-row items-start gap-2">
              <LucideIcon name="TriangleAlert" className="mt-0.5 h-4 w-4 text-warning" />
              <Text className="flex-1 text-caption leading-5 text-foreground">
                {m.label + ": " + ("hint" in m ? m.hint : "")}
              </Text>
            </View>
          ))}
          <AboutLink onPress={() => setAbout(true)} />
        </Card>
      ) : (
        <View className="gap-2">
          <MenuGroup>
            <NavigationRow
              title="Contraception menu"
              subtitle="Every method, with the honest small print"
              icon="ShieldCheck"
              onPress={() => setAbout(true)}
            />
          </MenuGroup>
          <Caution />
        </View>
      )}
      {drafting && (
        <>
          <Field
            label="Notes for my proposal (optional)"
            multiline
            value={note}
            onChange={setNote}
            maxLength={600}
            placeholder="What I’d like us to discuss"
          />
          <Text className="text-caption leading-5 text-muted-foreground">
            Sending a changed proposal resets it to awaiting review. Previous approval does not
            apply to your new choices.
          </Text>
          <Action
            label={a.busy ? "Sending…" : "Ask " + husbandTitle(bm.relationship) + "’s permission"}
            disabled={disabled}
            onPress={() => void a.run(() => submit())}
          />
          {editing && (
            <Action
              label="Cancel changes"
              secondary
              disabled={a.busy}
              onPress={() => setEditing(false)}
            />
          )}
        </>
      )}
      <ErrorBox message={error || a.error} />
      {!!a.message && <Hint>{a.message}</Hint>}
      <Text className="text-caption leading-5 text-muted-foreground">{HEALTH_NOTE}</Text>
      {/* The plan refreshes itself; a manual retry only matters after a failed load. */}
      {!!error && (
        <Pressable
          accessibilityRole="button"
          disabled={loading || a.busy || !joined}
          onPress={() => {
            setLoading(true);
            void reload();
          }}
          className={
            "flex-row items-center gap-1.5 self-start rounded-full border border-border px-4 py-2 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
            (loading || a.busy || !joined ? " opacity-50" : "")
          }
        >
          <LucideIcon name="RefreshCw" className="h-4 w-4 text-foreground" />
          <Text className="text-h6">Try again</Text>
        </Pressable>
      )}
      <Sheet
        open={about}
        onClose={() => setAbout(false)}
        title={drafting ? "About these options" : "Contraception menu"}
        eyebrow="The honest small print"
        maxHeight={0.88}
      >
        <Hint>
          Natural cycle planning and pulling out can fail. “Winging it” means no contraception. This
          menu does not calculate fertile or safe days.
        </Hint>
        {GROUPS.map((group) => (
          <View key={group} className="gap-2">
            <Eyebrow>{group}</Eyebrow>
            {METHODS.filter((m) => m.group === group).map((m) => (
              <View key={m.key} className="gap-0.5 border-t border-border pt-2">
                <Text className="text-h6">{m.label}</Text>
                {"hint" in m && (
                  <Text className="text-caption leading-5 text-muted-foreground">{m.hint}</Text>
                )}
              </View>
            ))}
          </View>
        ))}
        <Hint>
          Sending a changed proposal resets it to awaiting review. Previous approval does not apply
          to your new choices.
        </Hint>
        <Hint>{HEALTH_NOTE}</Hint>
        <Action label="Got it" secondary onPress={() => setAbout(false)} />
      </Sheet>
    </Page>
  );
}

const GROUPS = ["Barrier methods", "Hormonal methods", "Longer-term methods", "Other approaches"];
const HEALTH_NOTE =
  "Approval records agreement on your plan. Each person decides about their own body and healthcare. Ask a clinician about suitable methods; most do not protect against STIs.";

/** The short caution that always sits next to the choices. */
function Caution() {
  return (
    <View className="flex-row items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2">
      <LucideIcon name="Info" className="mt-0.5 h-4 w-4 text-warning" />
      <Text className="flex-1 text-caption leading-5 text-foreground">
        Natural cycle and pulling out can fail. “Winging it” means no contraception. No fertile or
        safe-day predictions.
      </Text>
    </View>
  );
}

function AboutLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={8}
      className="flex-row items-center gap-1 self-start rounded-full py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <Text className="text-h6 text-tertiary">About these options</Text>
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-tertiary" />
    </Pressable>
  );
}
