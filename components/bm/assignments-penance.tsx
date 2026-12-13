import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Hint,
  Meta,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { AddPhoto, PhotoView } from "./photo";
import { ProofPicker, ProofViewer } from "./proof";
import { PointsPill, ReviewNote } from "./review";
import { PetitionLine, PetitionSheet, PetitionVerdict } from "./demands";
import {
  AssignmentListScreen,
  CardMeta,
  OwnerButtons,
  type Row,
  FILTERS,
  isArchived,
  taskMatches,
  taskRank,
  useAssignmentList,
} from "./assignments-shared";
import LucideIcon from "~/lib/icons/LucideIcon";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { husbandTitle } from "~/lib/bm/titles";
import type { Photo } from "~/lib/bm/photos";
import {
  type ProofAsset,
  ProofRequiredError,
  completePenance,
  discardProof,
  uploadProof,
} from "~/lib/bm/proof";
import {
  FEEDBACK_MAX,
  SUBMISSION_TEXT_MAX,
  penanceState,
  indexPenanceStates,
  savePenanceReview,
  savePenanceSubmission,
  trustedPhoto,
} from "~/lib/bm/submissions";
import { InitiateButton } from "./initiate";
import { HusbandPenanceSection } from "./husband-penance";
import { AdjustUnavailableError, type LedgerRow, adjustPoints } from "~/lib/bm/points";

/** Wife / Husband ids for this relationship (penance notes only count from the right author). */
export function useCoupleIds() {
  const members = useBM().relationship?.members ?? [];
  return {
    wifeId: members.find((m) => m.role === "wife")?.user_id ?? null,
    husbandId: members.find((m) => m.role === "husband")?.user_id ?? null,
  };
}

/** Her latest words/photos on a penance (newest first, up to two), for both partners. */
export function PenanceNotes({ punishmentId, title }: { punishmentId: string; title: string }) {
  const bm = useBM();
  const d = useData("penance", "records");
  const ids = useCoupleIds();
  const completed = d.completions.some((c) => c.punishment_id === punishmentId);
  const { submissions } = penanceState(d.notes, punishmentId, completed, ids);
  if (!d.ready || !submissions.length) return null;
  const rid = bm.relationship?.relationship_id;
  const mine = submissions[0].note.author_id === bm.session?.user.id;
  return (
    <View className="gap-3 border-l-2 border-tertiary/60 pl-3">
      <Text className="text-caption tracking-[1.5px] uppercase text-tertiary">
        {mine ? "Your words" : "In her words"}
      </Text>
      {submissions.slice(0, 2).map((s) => (
        <View key={s.note.id} className="gap-2">
          {!!s.data.text && (
            <Text quote={"Penance › " + title} className="text-body italic leading-6">
              {"“" + s.data.text + "”"}
            </Text>
          )}
          <PhotoView path={trustedPhoto(s.data.photo, rid)} height={200} />
          <Text className="text-caption text-muted-foreground">
            {formatWhen(s.note.created_at)}
          </Text>
        </View>
      ))}
      {submissions.length > 2 && (
        <Text className="text-caption text-muted-foreground">
          {"+" + (submissions.length - 2) + " earlier"}
        </Text>
      )}
    </View>
  );
}

const ACCEPT_QUICK = ["Accepted. Slate wiped clean.", "Good girl. Forgiven.", "Lesson learned."];

/** Husband-only verdict on paid penance: accept (one tap) or ask for more (feedback required). */
export function PenanceReviewPanel({
  punishmentId,
  title,
}: {
  punishmentId: string;
  title: string;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const [mode, setMode] = useState<"accept" | "revise">("accept");
  const [chosen, setChosen] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [sent, setSent] = useState(false);
  // One id per intended verdict so a retry after a lost response can't write a second one.
  const noteId = useRef(randomUUID());
  function decide(verdict: "accepted" | "revise") {
    if (sent || a.busy) return;
    void a.run(async () => {
      const rid = bm.relationship?.relationship_id;
      const uid = bm.session?.user.id;
      if (!rid || !uid) throw new Error("Your relationship couldn’t be found. Pull to refresh.");
      if (verdict === "revise" && !feedback.trim())
        throw new Error("Tell her what you want before you send it back.");
      setSent(true);
      try {
        await savePenanceReview({
          rid,
          uid,
          id: noteId.current,
          punishmentId,
          penanceTitle: title,
          verdict,
          feedback: verdict === "revise" ? feedback : (chosen ?? ""),
        });
      } catch (e) {
        setSent(false);
        throw e;
      }
      noteId.current = randomUUID();
      await invalidate("records", "penance", "needs", "activity");
    });
  }
  return (
    <View className="gap-3 rounded-2xl border border-primary/40 bg-secondary p-4">
      <Eyebrow>Your verdict</Eyebrow>
      {mode === "accept" ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            {ACCEPT_QUICK.map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                accessibilityLabel={q}
                accessibilityState={{ selected: chosen === q }}
                onPress={() => setChosen(chosen === q ? null : q)}
                className={
                  "rounded-full border px-3 py-2 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                  (chosen === q ? "border-primary bg-primary/20" : "border-border bg-card")
                }
              >
                <Text className="text-caption">{q}</Text>
              </Pressable>
            ))}
          </View>
          <ErrorBox message={a.error} />
          <Action
            label={sent ? (a.busy ? "Accepting…" : "Accepted") : "Accept her penance"}
            icon="Check"
            disabled={sent || a.busy}
            onPress={() => decide("accepted")}
          />
          <View className="flex-row">
            <SmallButton
              icon="Undo2"
              label="Revise"
              accessibilityLabel={"Revise penance: " + title}
              disabled={sent || a.busy}
              onPress={() => {
                a.clear();
                setMode("revise");
              }}
            />
          </View>
        </>
      ) : (
        <>
          <Field
            label="What does she still owe you? (required)"
            value={feedback}
            onChange={setFeedback}
            multiline
            maxLength={FEEDBACK_MAX}
            placeholder="Not enough. This time, I want…"
          />
          <ErrorBox message={a.error} />
          <Action
            label={sent ? "Sending it back…" : "Send it back"}
            icon="Undo2"
            disabled={sent || a.busy}
            onPress={() => decide("revise")}
          />
          <View className="flex-row">
            <SmallButton
              icon="X"
              label="Never mind"
              disabled={sent || a.busy}
              onPress={() => {
                a.clear();
                setMode("accept");
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}

/**
 * Her penance sheet. "pay" marks it paid with optional photo/video proof and an optional note;
 * "more" adds words or a photo after he asked for a revision. Nothing is pre-disabled for lack
 * of proof — if the backend still insists, a gentle hint appears and the form stays as it was.
 */
export function PenanceSheet({
  punishment,
  mode,
  onClose,
  onDone,
}: {
  punishment: { id: string; title: string; description: string } | null;
  mode: "pay" | "more";
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const bm = useBM();
  const d = useData("penance", "records");
  const invalidate = useInvalidate();
  const a = useAction();
  const his = husbandTitle(bm.relationship);
  const ids = useCoupleIds();
  const [proof, setProof] = useState<ProofAsset | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  // Once paid in this sheet, a retry only re-sends the note.
  const [paid, setPaid] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const noteId = useRef(randomUUID());
  // Reuse a proof upload across retries of the same file; discard it if the file is swapped.
  const uploaded = useRef<{ key: string; path: string } | null>(null);
  const forget = () => {
    const stale = uploaded.current;
    uploaded.current = null;
    if (stale) void discardProof(stale.path).catch(() => undefined);
  };
  const forgetRef = useRef(forget);
  forgetRef.current = forget;
  const id = punishment?.id;
  // Fresh form for every penance the sheet opens on.
  useEffect(() => {
    setProof(null);
    setPhoto(null);
    setText("");
    setHint("");
    setPaid(false);
    setNoteSaved(false);
    noteId.current = randomUUID();
    a.clear();
    return () => forgetRef.current();
  }, [id, mode]);
  const completed = !!id && d.completions.some((c) => c.punishment_id === id);
  const review = id ? penanceState(d.notes, id, completed, ids).review : null;
  const reread = () => invalidate("penance", "records", "needs", "activity");
  async function submit() {
    const rid = bm.relationship?.relationship_id;
    const uid = bm.session?.user.id;
    if (!punishment || !rid || !uid)
      throw new Error("That penance couldn’t be found. Pull to refresh.");
    setHint("");
    if (mode === "more" && !text.trim() && !photo)
      throw new Error("Add a few words or a photo for " + his + " first.");
    let photoError = "";
    if (mode === "pay" && !paid) {
      let path: string | null = null;
      if (proof) {
        const key = punishment.id + "|" + proof.uri;
        if (uploaded.current?.key !== key) {
          forget();
          uploaded.current = { key, path: await uploadProof(rid, punishment.id, proof) };
        }
        path = uploaded.current.path;
      }
      try {
        await completePenance(punishment.id, path, proof ? proof.type : null);
      } catch (e) {
        if (e instanceof ProofRequiredError) {
          setHint(e.message);
          return;
        }
        throw e;
      }
      uploaded.current = null;
      setPaid(true);
    }
    if (text.trim() || photo) {
      try {
        const r = await savePenanceSubmission({
          rid,
          uid,
          id: noteId.current,
          punishmentId: punishment.id,
          penanceTitle: punishment.title,
          text,
          photo: mode === "more" ? photo : null,
          exists: noteSaved,
        });
        if (r.saved) setNoteSaved(true);
        photoError = r.photoError;
      } catch (e) {
        await reread();
        throw new Error(
          (mode === "pay" ? "Your penance is paid — only your note didn’t save. " : "") +
            (e instanceof Error ? e.message : "") +
            " Tap send again.",
        );
      }
    }
    await reread();
    if (photoError) throw new Error(photoError + " Tap send again to retry the photo.");
    onDone(
      mode === "pay"
        ? "Penance paid. Now wait for " + his + "’s verdict."
        : "Sent. " + his + " will take another look.",
    );
  }
  return (
    <Sheet
      open={!!punishment}
      onClose={() => {
        if (!a.busy) onClose();
      }}
      eyebrow={mode === "pay" ? "Pay my penance" : "Make it right"}
      title={punishment?.title ?? "Penance"}
    >
      {!!punishment?.description && (
        <Text
          quote={"Penance › " + punishment.title}
          className="text-body leading-6 text-muted-foreground"
        >
          {punishment.description}
        </Text>
      )}
      {mode === "more" && review?.data.verdict === "revise" && (
        <View className="gap-1 border-l-2 border-primary pl-3">
          <Text className="text-caption tracking-[1.5px] uppercase text-tertiary">
            {his + " wants more"}
          </Text>
          <Text
            quote={"Penance › " + (punishment?.title ?? "")}
            className="text-body italic leading-6"
          >
            {"“" + review.data.feedback + "”"}
          </Text>
        </View>
      )}
      {mode === "pay" && !paid && (
        <ProofPicker value={proof} onChange={setProof} disabled={a.busy} />
      )}
      <Field
        label={"A note for " + his + " · optional"}
        value={text}
        onChange={setText}
        multiline
        maxLength={SUBMISSION_TEXT_MAX}
        placeholder={mode === "pay" ? "What I did, and what I learned…" : "What I did this time…"}
      />
      {mode === "more" && <AddPhoto value={photo} onChange={setPhoto} disabled={a.busy} />}
      {!!hint && (
        <View className="flex-row items-start gap-2 rounded-2xl bg-muted p-3">
          <LucideIcon name="Info" className="mt-0.5 h-4 w-4 text-tertiary" />
          <Text className="flex-1 text-caption leading-5 text-foreground">{hint}</Text>
        </View>
      )}
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "One sec…" : mode === "pay" && !paid ? "Hand it over" : "Send it to " + his}
        icon="Send"
        disabled={a.busy}
        onPress={() => void a.run(submit)}
      />
      <Hint>
        {"Only you and " +
          his +
          " can ever see this. Penance stays within the limits you’ve both agreed — either of you can stop."}
      </Hint>
    </Sheet>
  );
}

/** Ledger key for a penance deduction: one dock per penance, however many taps. */
export const dockKey = (punishmentId: string) => "penance:" + punishmentId;

/** True once this penance's deduction is in the points ledger. */
export function isDocked(ledger: LedgerRow[], punishmentId: string) {
  return ledger.some(
    (l) =>
      l.idempotency_key === dockKey(punishmentId) ||
      (l.source_ref === punishmentId && (l.kind === "penance" || l.reason === "penance_deduction")),
  );
}

/** Husband-only "Dock N pts" with its own inline status (the ledger RPC may not have shipped). */
export function DockAction({
  punishmentId,
  title,
  deduction,
}: {
  punishmentId: string;
  title: string;
  deduction: number;
}) {
  const bm = useBM();
  const d = useData("ledger");
  const invalidate = useInvalidate();
  const a = useAction();
  const [notice, setNotice] = useState("");
  // Until the ledger is in, it's unknown whether this one was docked: offer nothing yet.
  if (deduction <= 0 || !d.ready) return null;
  if (isDocked(d.ledger as LedgerRow[], punishmentId))
    return (
      <View className="flex-row">
        <Meta icon="TrendingDown" text={"Docked " + deduction + " pts"} />
      </View>
    );
  return (
    <View className="gap-2">
      <View className="flex-row">
        <SmallButton
          icon="TrendingDown"
          label={a.busy ? "Docking…" : "Dock " + deduction + " pts"}
          accessibilityLabel={"Dock " + plural(deduction, "point") + " for " + title}
          disabled={a.busy}
          onPress={() => {
            setNotice("");
            void a.run(async () => {
              const rid = bm.relationship?.relationship_id;
              if (!rid) throw new Error("Your relationship couldn’t be found. Pull to refresh.");
              try {
                await adjustPoints({
                  relationshipId: rid,
                  kind: "penance",
                  amount: -deduction,
                  key: dockKey(punishmentId),
                  sourceRef: punishmentId,
                  note: title,
                });
              } catch (e) {
                if (e instanceof AdjustUnavailableError) {
                  setNotice(e.message);
                  return;
                }
                throw e;
              }
              // Her balance is the ledger sum: read both again from the server.
              await invalidate("ledger", "balances", "activity");
            });
          }}
        />
      </View>
      {!!notice && <Hint>{notice}</Hint>}
      <ErrorBox message={a.error} />
    </View>
  );
}

/** The Penance tab. */
export function PenanceScreen() {
  const list = useAssignmentList("punishment");
  const { bm, house, removed, a, husband, his, status, many } = list;
  // She can beg mercy once per penance; he decides here (contract B3).
  const d = useData("penance", "records", "petitions");
  const { wifeId, husbandId } = useCoupleIds();
  const lookup = useMemo(() => indexPenanceStates(d.notes, wifeId, husbandId), [d.notes, wifeId, husbandId]);
  const completionById = useMemo(() => {
    const byId = new Map<string, (typeof d.completions)[number]>();
    for (const c of d.completions) if (!byId.has(c.punishment_id)) byId.set(c.punishment_id, c);
    return byId;
  }, [d.completions]);
  const [sheet, setSheet] = useState<{ id: string; mode: "pay" | "more" } | null>(null);
  const [mercyFor, setMercyFor] = useState<{ id: string; title: string } | null>(null);
  const mercyOf = (id: string) => d.petitions.find((p) => p.kind === "mercy" && p.punishment_id === id);
  let rows: Row[] = d.punishments
    .filter((p) => !removed.has(p.id))
    .map((p) => {
      const c = completionById.get(p.id);
      const ps = lookup(p.id, !!c);
      return {
        ...p,
        due: p.due_at,
        completed: c?.completed_at,
        status: !c
          ? status(p.due_at)
          : ps.state === "awaiting"
            ? "Awaiting review"
            : ps.state === "revise"
              ? "Sent back"
              : "Completed",
        proofPath: c?.proof_path,
        proofType: c?.proof_type,
        penance: ps.state,
        penanceFeedback: ps.feedback,
      };
    });
  if (!husband) rows = rows.filter((r) => r.assigned_to === bm.session?.user.id);
  // Served-and-accepted penance leaves the list; the Completed filter still shows it.
  if (list.filter === "All") rows = rows.filter((r) => r.status !== "Completed");
  // `?item=<penance id>`: just that card (his verdict panel shows inline on it).
  const focused = list.focus(
    rows,
    (r) => r.id === list.item || mercyOf(r.id)?.id === list.item,
    (r) =>
      husband
        ? r.penance === "awaiting" || mercyOf(r.id)?.status === "pending"
        : r.active && (!r.completed || r.penance === "revise"),
  );
  // Whatever needs the viewer's action comes first, then by due date.
  rows =
    focused?.rows ??
    list.shown(
      rows,
      (r) => taskMatches(r, list.filter, list.today),
      (r) => taskRank(r, husband),
    );
  const sheetRow = sheet ? d.punishments.find((p) => p.id === sheet.id) : undefined;
  function renderCard(r: Row) {
    const where = many + " › " + r.title;
    const calib = house.penances[r.id];
    const tier = calib?.tier ? house.penance.tiers.find((t) => t.key === calib.tier) : undefined;
    const deduction = calib?.deduction ?? tier?.deduction ?? 0;
    const pillStatus = isArchived(r) ? "Inactive" : r.status;
    return (
      <Card>
        <View className="flex-row items-start justify-between gap-3">
          <Text quote={where} className="flex-1 text-h4">
            {r.title}
          </Text>
          {deduction > 0 && <PointsPill text={"−" + deduction + " pts"} tone="danger" />}
        </View>
        {!!r.description && (
          <Text
            quote={where}
            className="text-body leading-6 text-muted-foreground"
            numberOfLines={3}
          >
            {r.description}
          </Text>
        )}
        <CardMeta
          r={r}
          pill={pillStatus}
          label={pillStatus === "Completed" ? "Accepted" : undefined}
        >
          {!!calib?.category && <Meta icon="Tag" text={calib.category} />}
          {!!tier && <Meta icon="Scale" text={tier.label} />}
          {!!calib?.restitution && <Meta icon="Feather" text={calib.restitution} />}
        </CardMeta>
        {!!r.completed && (
          <>
            <PenanceNotes punishmentId={r.id} title={r.title} />
            {!!r.proofPath && <ProofViewer path={r.proofPath} type={r.proofType ?? null} />}
            {r.penance === "awaiting" &&
              (husband ? (
                <PenanceReviewPanel punishmentId={r.id} title={r.title} />
              ) : (
                <Hint>{"Paid. Waiting on " + his + "’s verdict."}</Hint>
              ))}
            {(r.penance === "revise" || r.penance === "accepted") && !!r.penanceFeedback && (
              <ReviewNote
                status={r.penance === "revise" ? "returned" : "approved"}
                feedback={r.penanceFeedback}
                where={where}
              />
            )}
          </>
        )}
        {!!mercyOf(r.id) && <PetitionLine petition={mercyOf(r.id)!} />}
        {husband && mercyOf(r.id)?.status === "pending" && (
          <PetitionVerdict petition={mercyOf(r.id)!} title={r.title} />
        )}
        {!husband && r.active && !r.completed && !mercyOf(r.id) && (
          <View className="flex-row">
            <SmallButton
              icon="HandHeart"
              label="Beg for mercy"
              onPress={() => setMercyFor({ id: r.id, title: r.title })}
            />
          </View>
        )}
        {husband ? (
          <>
            <OwnerButtons
              list={list}
              r={r}
              onRemove={() =>
                list.remove(r, () => {
                  if (r.status === "Awaiting review")
                    throw new Error("Give your verdict on “" + r.title + "” first.");
                })
              }
            />
            {/* A demand's penance is docked once by the server on his verdict. */}
            {!r.source_occurrence && (
              <DockAction punishmentId={r.id} title={r.title} deduction={deduction} />
            )}
          </>
        ) : r.completed ? (
          r.penance === "revise" && (
            <Action
              label="Make it right"
              icon="Send"
              disabled={a.busy}
              onPress={() => setSheet({ id: r.id, mode: "more" })}
            />
          )
        ) : r.status === "Upcoming" || !r.active ? (
          <Text className="text-caption text-muted-foreground">
            {r.active ? "Opens " + formatWhen(r.due ?? "") + ". Patience." : "Archived."}
          </Text>
        ) : (
          <>
            <InitiateButton type="penance" itemId={r.id} title={r.title} />
            <Action
              label="Done As I Was Told"
              icon="Gavel"
              disabled={a.busy}
              onPress={() => setSheet({ id: r.id, mode: "pay" })}
            />
          </>
        )}
      </Card>
    );
  }
  return (
    <AssignmentListScreen
      list={list}
      status={{ ready: d.ready && list.houseLoaded, error: d.error, retry: d.retry }}
      rows={rows}
      focus={focused?.state}
      subtitle="Agreed in advance, paid in full. Nothing either of you didn’t say yes to."
      filters={FILTERS}
      header={<HusbandPenanceSection />}
      emptyTitle="A clean record. Suspicious."
      renderItem={(r) => renderCard(r)}
      after={
        <>
        <PetitionSheet
          target={mercyFor ? { kind: "mercy", id: mercyFor.id, title: mercyFor.title } : null}
          onClose={() => setMercyFor(null)}
          onDone={(message) => {
            setMercyFor(null);
            a.setMessage(message);
          }}
        />
        <PenanceSheet
          punishment={sheet && sheetRow ? sheetRow : null}
          mode={sheet?.mode ?? "pay"}
          onClose={() => setSheet(null)}
          onDone={(message) => {
            setSheet(null);
            a.setMessage(message);
          }}
        />
        </>
      }
    />
  );
}
