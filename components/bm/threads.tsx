import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { useQuery } from "@tanstack/react-query";
import {
  Action,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Hint,
  Loading,
  Sheet,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { supabase } from "~/lib/bm/client";
import { usePoll } from "~/lib/bm/poll";
import { useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { AlertPhotoViewer } from "./alert-photo";
import {
  ACTS,
  type Act,
  SPOTS,
  type Spot,
  actLabel,
  notifyPartner,
  permissionCapabilities,
  sendAnswer,
  sendReport,
  sendRequest,
  spotLabel,
} from "~/lib/bm/permission";
import {
  type Thread,
  type ThreadFilter,
  type ThreadKind,
  readThread,
  readThreads,
  replyToThread,
  rereadThreads,
  seeThread,
  useThreads,
} from "~/lib/bm/threads";

/** Permission steps email the partner discreetly whenever the backend can (as the old screen did). */
const emailAvailable = (rid: string) =>
  permissionCapabilities(rid).then(
    (c) => c.email,
    () => false,
  );

const FILTERS: { key: ThreadFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "waiting_on_me", label: "Waiting on me" },
  { key: "waiting_on_partner", label: "Waiting on them" },
];

/** Who's who in a thread, in the couple's own titles. */
function useVoices() {
  const bm = useBM();
  const role = bm.relationship?.role;
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const name = (r: string | null | undefined) =>
    r === role ? "You" : r === "husband" ? his : r === "wife" ? her : "";
  return { role, his, her, name };
}

/** One line summing a thread up for the list. */
function headline(t: Thread, name: (r: string) => string) {
  if (t.kind === "alert") return (t.alert?.label || "A private update") + " · " + name(t.from);
  const asker = t.from === "husband";
  return name(t.from) + " asked: " + actLabel((t.permission?.act ?? "touch") as Act, asker);
}
const STATE: Record<Thread["state"], string> = {
  sent: "Sent",
  awaiting_answer: "Awaiting a yes or no",
  approved: "Yes",
  denied: "Not now",
  awaiting_report: "Report owed",
  reported: "Reported back",
};

/** The Inbox's threads, newest activity first, with the three filters (updates and permission asks show under All). */
export function ThreadsPanel({
  onOpen,
}: {
  onOpen: (t: { kind: ThreadKind; id: string }) => void;
}) {
  const [filter, setFilter] = useState<ThreadFilter>("all");
  const q = useThreads(filter);
  const { role, his, her } = useVoices();
  const partner = role === "husband" ? her : his;
  return (
    <View className="gap-3">
      <Choice
        row
        label="Threads"
        choices={FILTERS.map((f) => f.key)}
        value={filter}
        onChange={(v) => setFilter(v as ThreadFilter)}
        display={(v) =>
          v === "waiting_on_partner"
            ? "Waiting on " + partner
            : (FILTERS.find((f) => f.key === v)?.label ?? v)
        }
      />
      {!q.data ? (
        <Loading
          error={q.error ? (q.error as Error).message : ""}
          onRetry={async () => {
            await q.refetch();
          }}
          rows={1}
        />
      ) : q.data.length ? (
        <View className="gap-2">
          {q.data.slice(0, 20).map((t) => (
            <ThreadRow key={t.kind + t.id} thread={t} onOpen={onOpen} />
          ))}
        </View>
      ) : (
        <Hint>Nothing here yet.</Hint>
      )}
    </View>
  );
}

/** One thread as a tappable line; `full` adds what was said and the latest reply (the Diary's log). */
export function ThreadRow({
  thread: t,
  onOpen,
  full = false,
}: {
  thread: Thread;
  onOpen: (t: { kind: ThreadKind; id: string }) => void;
  full?: boolean;
}) {
  const { name, role, his, her } = useVoices();
  const partner = role === "husband" ? her : his;
  const said = (t.alert?.message || t.alert?.notes || t.permission?.message || "").trim();
  const last = t.replies[t.replies.length - 1];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={headline(t, name) + (t.unread ? ", unread" : "") + ". Open"}
      onPress={() => onOpen({ kind: t.kind, id: t.id })}
      className={
        "flex-row items-center gap-3 rounded-2xl border px-4 py-3 active:bg-muted web:hover:bg-muted " +
        (t.unread ? "border-primary/50 bg-secondary" : "border-border bg-card")
      }
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
        <LucideIcon
          name={t.kind === "alert" ? "Bell" : "HandHeart"}
          className="h-4 w-4 text-secondary-foreground"
        />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h6" numberOfLines={1}>
          {headline(t, name)}
        </Text>
        {full && !!said && (
          <Text className="text-body text-foreground" numberOfLines={2}>
            {"“" + said + "”"}
          </Text>
        )}
        {full && !!last && (
          <Text className="text-caption text-secondary-foreground" numberOfLines={2}>
            {(last.mine ? "You" : partner) + ": " + last.body}
          </Text>
        )}
        <Text className="text-caption text-muted-foreground" numberOfLines={1}>
          {(t.waiting_on === "me"
            ? "Waiting on you · "
            : t.waiting_on === "partner"
              ? "Waiting on " + partner + " · "
              : "") +
            STATE[t.state] +
            (t.replies.length
              ? " · " + t.replies.length + " repl" + (t.replies.length === 1 ? "y" : "ies")
              : "") +
            " · " +
            formatWhen(t.last_at)}
        </Text>
      </View>
      {t.unread && <View className="h-2.5 w-2.5 rounded-full bg-primary" />}
    </Pressable>
  );
}

/** One whole thread: the ask or update, the answer, his report, replies, and what's yours to do. */
export function ThreadSheet({
  thread,
  onClose,
}: {
  thread: { kind: ThreadKind; id: string } | null;
  onClose: () => void;
}) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const invalidate = useInvalidate();
  const { role, his, her, name } = useVoices();
  const poll = usePoll(15000);
  const q = useQuery({
    queryKey: dataKey(uid, rid, "thread:" + (thread?.kind ?? "") + ":" + (thread?.id ?? "")),
    enabled: !!thread && !!uid && !!rid,
    refetchInterval: poll,
    queryFn: () => readThread(thread!.kind, thread!.id),
  });
  // Opening it marks its inbox rows seen.
  useEffect(() => {
    if (!thread || !uid || !rid) return;
    let alive=true;
    void seeThread(thread.kind, thread.id).then(() => {
      if(!alive)return;
      void invalidate("notifications", "unread");
      void rereadThreads(uid, rid);
    }).catch(()=>undefined);
    return ()=>{alive=false;};
  }, [thread?.kind, thread?.id, uid, rid]);
  const t = q.data;
  const reread = async () => {
    await Promise.all([q.refetch(),rereadThreads(uid,rid),invalidate("records","needs","notifications","unread")]);
  };
  return (
    <Sheet
      open={!!thread}
      onClose={onClose}
      eyebrow={t ? (t.kind === "alert" ? "Private update" : "Permission") : ""}
      title={t ? headline(t, (r) => name(r)) : "…"}
      maxHeight={0.9}
    >
      {!t ? (
        <Loading
          error={q.error ? (q.error as Error).message : ""}
          onRetry={async () => {
            await q.refetch();
          }}
          rows={2}
        />
      ) : (
        <>
          <Bubble by={t.from} mine={t.mine} at={t.at} name={name(t.from)}>
            {t.kind === "alert"
              ? [t.alert?.label, t.alert?.message, t.alert?.notes].filter(Boolean).join("\n")
              : actLabel((t.permission?.act ?? "touch") as Act, t.from === "husband") +
                (t.permission?.message ? "\n“" + t.permission.message + "”" : "")}
          </Bubble>
          {!!t.alert?.proof_path && !!bm.relationship && (
            <AlertPhotoViewer
              path={t.alert.proof_path}
              relationshipId={bm.relationship.relationship_id}
              authorId={bm.relationship.members.find((m) => m.role === t.from)?.user_id ?? ""}
              alertId={t.id}
            />
          )}
          {!!t.permission?.answer && (
            <Bubble
              by={t.permission.answer.by}
              mine={t.permission.answer.by === role}
              at={t.permission.answer.at}
              name={name(t.permission.answer.by)}
            >
              {(t.permission.answer.decision === "approved" ? "Yes." : "Not now.") +
                (t.permission.answer.spot
                  ? " " +
                    spotLabel(
                      t.permission.answer.spot,
                      "about",
                      t.permission.answer.spot_other ?? undefined,
                    ) +
                    "."
                  : "") +
                (t.permission.answer.note ? "\n“" + t.permission.answer.note + "”" : "")}
            </Bubble>
          )}
          {!!t.permission?.report && (
            <Bubble
              by="husband"
              mine={role === "husband"}
              at={t.permission.report.at}
              name={name("husband")}
            >
              {"Reported back" +
                (t.permission.report.spot
                  ? " · " +
                    spotLabel(
                      t.permission.report.spot,
                      "about",
                      t.permission.report.spot_other ?? undefined,
                    )
                  : "") +
                "\n" +
                t.permission.report.description}
            </Bubble>
          )}
          {t.replies.map((r) => (
            <Bubble key={r.id} by={r.by} mine={r.mine} at={r.at} name={name(r.by)}>
              {r.body}
            </Bubble>
          ))}
          {t.kind === "permission" && <AroundAsk thread={t} name={name} />}
          {t.kind === "permission" && t.state === "awaiting_answer" && !t.mine && (
            <AnswerForm thread={t} onDone={reread} />
          )}
          {t.kind === "permission" && t.state === "awaiting_report" && role === "husband" && (
            <ReportForm thread={t} onDone={reread} />
          )}
          <ReplyBox thread={t} onDone={reread} />
          <Hint>{"Only you and " + (role === "husband" ? her : his) + " can see this."}</Hint>
        </>
      )}
    </Sheet>
  );
}

/** After the last step of an ask, how long its "around this ask" window stays open. */
const AROUND_MS = 12 * 3600_000;

/**
 * What happened around a permission ask: the private updates (with their photos) and live
 * sessions from the moment it was sent until 12 hours after its last step. Nothing in the data
 * ties them to the ask, so this is by time, and says so.
 */
function AroundAsk({ thread: t, name }: { thread: Thread; name: (r: string) => string }) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const steps = [t.at, t.permission?.answer?.at, t.permission?.report?.at, ...t.replies.map((r) => r.at)];
  const last = steps.filter((x): x is string => !!x).sort().pop() ?? t.at;
  const end = new Date(Math.min(Date.now(), new Date(last).getTime() + AROUND_MS)).toISOString();
  const q = useQuery({
    queryKey: dataKey(uid, rid, "around:" + t.id + ":" + end.slice(0, 13)),
    enabled: !!rid,
    queryFn: async () => {
      // `before` is exclusive: nudge it past the window's end.
      const before = new Date(new Date(end).getTime() + 1).toISOString();
      const [alerts, live] = await Promise.all([
        readThreads("alerts", before, 50),
        supabase
          .from("bm_live_sessions")
          .select("id,title,started_at,ended_at,end_reason,started_by")
          .eq("relationship_id", rid)
          .gte("started_at", t.at)
          .lte("started_at", end)
          .order("started_at", { ascending: true })
          .limit(20),
      ]);
      if (live.error) throw new Error(live.error.message);
      return {
        alerts: alerts.filter((a) => a.at >= t.at && a.at <= end).sort((a, b) => a.at.localeCompare(b.at)),
        live: live.data ?? [],
      };
    },
  });
  if (!q.data) {
    return q.error ? <Hint>{"Couldn’t load what happened around this ask."}</Hint> : null;
  }
  const { alerts, live } = q.data;
  if (!alerts.length && !live.length) return null;
  const memberRole = (id: string | null) =>
    bm.relationship?.members.find((m) => m.user_id === id)?.role ?? "";
  return (
    <View className="gap-2 rounded-2xl border border-border p-3">
      <Eyebrow>Around this ask</Eyebrow>
      <Hint>Updates and live sessions from when it was sent until 12 hours after its last step.</Hint>
      {alerts.map((a) => (
        <View key={a.id} className="gap-1.5">
          <Text className="text-caption text-tertiary">{name(a.from) + " · " + formatWhen(a.at)}</Text>
          <Text className="text-body leading-6">
            {[a.alert?.label, a.alert?.message].filter(Boolean).join(" — ") || "A private update"}
          </Text>
          {!!a.alert?.proof_path && !!bm.relationship && (
            <AlertPhotoViewer
              path={a.alert.proof_path}
              relationshipId={bm.relationship.relationship_id}
              authorId={bm.relationship.members.find((m) => m.role === a.from)?.user_id ?? ""}
              alertId={a.id}
            />
          )}
        </View>
      ))}
      {live.map((l) => (
        <View key={l.id} className="flex-row items-center gap-2">
          <LucideIcon name="Radio" className="h-4 w-4 text-tertiary" />
          <Text className="text-body flex-1">
            {"Live: " +
              (l.title || "a session") +
              (memberRole(l.started_by) ? " · " + name(memberRole(l.started_by)) : "")}
          </Text>
          <Text className="text-caption text-muted-foreground">{formatWhen(l.started_at)}</Text>
        </View>
      ))}
    </View>
  );
}

function Bubble({
  children,
  mine,
  at,
  name,
}: {
  children: React.ReactNode;
  by: string;
  mine: boolean;
  at: string;
  name: string;
}) {
  return (
    <View
      className={
        "max-w-[90%] gap-1 rounded-3xl px-4 py-3 " +
        (mine ? "self-end bg-primary" : "self-start border border-border bg-card")
      }
    >
      <Text className={"text-caption " + (mine ? "text-primary-foreground" : "text-tertiary")}>
        {name + " · " + formatWhen(at)}
      </Text>
      <Text className={"text-body leading-6 " + (mine ? "text-primary-foreground" : "")}>
        {children}
      </Text>
    </View>
  );
}

/** The partner who didn't ask answers once: yes (with where, when he asked) or not now. */
function AnswerForm({ thread, onDone }: { thread: Thread; onDone: () => Promise<void> }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const a = useAction();
  const [note, setNote] = useState("");
  const [spot, setSpot] = useState<Spot>("his_choice");
  const [other, setOther] = useState("");
  const id = useRef(randomUUID());
  const hisAsk = thread.from === "husband" && thread.permission?.act !== "touch";
  const answer = (decision: "approved" | "denied") =>
    void a.run(async () => {
      await sendAnswer(rid, uid, id.current, {
        request_id: thread.id,
        decision,
        note,
        ...(decision === "approved" && hisAsk ? { spot, spot_other: other } : {}),
      });
      await notifyPartner(id.current, await emailAvailable(rid)).catch(() => undefined);
      await onDone();
    });
  return (
    <View className="gap-3 rounded-2xl border border-primary/40 bg-secondary p-4">
      <Eyebrow>Your answer</Eyebrow>
      {hisAsk && (
        <Choice
          label="Where he finishes"
          choices={SPOTS.map((s) => s.key)}
          value={spot}
          onChange={(v) => setSpot(v as Spot)}
          display={(v) => spotLabel(v, "her")}
        />
      )}
      {hisAsk && spot === "other" && (
        <Field label="Where" value={other} onChange={setOther} maxLength={80} />
      )}
      <Field label="A word with it · optional" value={note} onChange={setNote} maxLength={600} />
      <ErrorBox message={a.error} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Action
            icon="Check"
            label={a.busy ? "Sending…" : "Yes"}
            disabled={a.busy}
            onPress={() => answer("approved")}
          />
        </View>
        <Action
          secondary
          icon="X"
          label="Not now"
          disabled={a.busy}
          onPress={() => answer("denied")}
        />
      </View>
    </View>
  );
}

/** His report back after her yes (anything but touching only). */
function ReportForm({ thread, onDone }: { thread: Thread; onDone: () => Promise<void> }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const a = useAction();
  const [text, setText] = useState("");
  const [spot, setSpot] = useState<Spot>((thread.permission?.answer?.spot as Spot) || "his_choice");
  const [other, setOther] = useState("");
  const id = useRef(randomUUID());
  return (
    <View className="gap-3 rounded-2xl border border-primary/40 bg-secondary p-4">
      <Eyebrow>Report back</Eyebrow>
      <Choice
        label="Where you finished"
        choices={SPOTS.map((s) => s.key)}
        value={spot}
        onChange={(v) => setSpot(v as Spot)}
        display={(v) => spotLabel(v, "his")}
      />
      {spot === "other" && <Field label="Where" value={other} onChange={setOther} maxLength={80} />}
      <Field
        label="Tell her how it went"
        value={text}
        onChange={setText}
        multiline
        maxLength={600}
      />
      <ErrorBox message={a.error} />
      <Action
        icon="Send"
        label={a.busy ? "Sending…" : "Send the report"}
        disabled={a.busy || !text.trim()}
        onPress={() =>
          void a.run(async () => {
            await sendReport(rid, uid, id.current, {
              request_id: thread.id,
              spot,
              spot_other: other,
              description: text,
            });
            await notifyPartner(id.current, await emailAvailable(rid)).catch(() => undefined);
            await onDone();
          })
        }
      />
    </View>
  );
}

function ReplyBox({ thread, onDone }: { thread: Thread; onDone: () => Promise<void> }) {
  const a = useAction();
  const [body, setBody] = useState("");
  const id = useRef(randomUUID());
  return (
    <View className="gap-2">
      <Field
        label="Reply"
        value={body}
        onChange={setBody}
        multiline
        maxLength={600}
        placeholder="Say something sweet…"
      />
      <ErrorBox message={a.error} />
      <Action
        icon="Send"
        label={a.busy ? "Sending…" : "Reply"}
        disabled={a.busy || !body.trim()}
        onPress={() =>
          void a.run(async () => {
            await replyToThread(thread.kind, thread.id, body, id.current);
            id.current = randomUUID();
            setBody("");
            await onDone();
          })
        }
      />
    </View>
  );
}

/** Send → Permission: either partner asks; the other answers in the thread. */
export function AskPermission({ onSent }: { onSent: (message: string) => void }) {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const husband = bm.relationship?.role === "husband";
  const partner = husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  const invalidate = useInvalidate();
  const a = useAction();
  const [act, setAct] = useState<Act>("orgasm");
  const [message, setMessage] = useState("");
  const id = useRef(randomUUID());
  return (
    <View className="gap-4">
      <Choice
        label="May I…"
        choices={[...ACTS]}
        value={act}
        onChange={(v) => setAct(v as Act)}
        display={(v) => actLabel(v as Act, husband)}
      />
      <Field
        label={"A word for " + partner + " · optional"}
        value={message}
        onChange={setMessage}
        multiline
        maxLength={600}
        placeholder="Please…"
      />
      <ErrorBox message={a.error} />
      <Action
        icon="HandHeart"
        label={a.busy ? "Asking…" : "Ask " + partner}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            await sendRequest(rid, uid, id.current, act, message);
            await notifyPartner(id.current, await emailAvailable(rid)).catch(() => undefined);
            id.current = randomUUID();
            setMessage("");
            await rereadThreads(uid, rid);
            await invalidate("records", "needs");
            onSent("Asked. " + partner + " answers in the thread.");
          })
        }
      />
    </View>
  );
}
