import { type Note, insertNote, noteJson, notifyAboutNote } from "./notes";

/**
 * "Ask about this": long-press any quotable words, ask the partner about them.
 *
 * Stored in relationship-scoped bm_notes rows (both read, author-only edits, never deleted):
 *   question  {type:"quote", version:1, excerpt, where:{path, breadcrumb}, question}
 *   reply     {type:"quote-reply", version:1, quote_id, body}
 * A thread is the question plus every reply to it, oldest first. Whoever wrote the latest
 * message is waiting for the other partner.
 */
export const QUESTION_MAX = 600;
export const EXCERPT_MAX = 600;

export type QuoteWhere = { path: string; breadcrumb: string };
export type QuoteData = {
  type: "quote";
  version: 1;
  excerpt: string;
  where: QuoteWhere;
  question: string;
};
export type QuoteReplyData = { type: "quote-reply"; version: 1; quote_id: string; body: string };

export type ThreadMessage = { id: string; authorId: string; at: string; body: string };
export type QuoteThread = {
  id: string;
  askerId: string;
  at: string;
  data: QuoteData;
  messages: ThreadMessage[];
  latest: ThreadMessage;
  /** The latest message is from the partner on a question the partner asked. */
  waitingForMe: boolean;
  /** The latest message is mine on a question I asked. */
  waitingForPartner: boolean;
  /** Someone other than the asker has replied after the asker's latest message. */
  answered: boolean;
};

const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+$/g, "").slice(0, max) : "";

/** Only in-app routes ("/partner-now", "/habits"); anything else is ignored. */
export function safePath(v: unknown) {
  return typeof v === "string" && /^\/[\w\-/()[\]]*$/.test(v) && v.length <= 120 ? v : "";
}

export function parseQuote(x: Record<string, unknown>): QuoteData | null {
  if (x.type !== "quote") return null;
  const excerpt = str(x.excerpt, EXCERPT_MAX).trim();
  const question = str(x.question, QUESTION_MAX).trim();
  if (!excerpt || !question) return null;
  const w = (x.where && typeof x.where === "object" ? x.where : {}) as Record<string, unknown>;
  return {
    type: "quote",
    version: 1,
    excerpt,
    question,
    where: { path: safePath(w.path), breadcrumb: str(w.breadcrumb, 120).trim() },
  };
}

export function parseQuoteReply(x: Record<string, unknown>): QuoteReplyData | null {
  if (x.type !== "quote-reply" || typeof x.quote_id !== "string") return null;
  const body = str(x.body, QUESTION_MAX).trim();
  return body ? { type: "quote-reply", version: 1, quote_id: x.quote_id, body } : null;
}

/** Every question thread, waiting-for-me first, then by latest activity (newest first). */
export function quoteThreads(notes: Note[], myId: string | undefined): QuoteThread[] {
  const questions: { note: Note; data: QuoteData }[] = [];
  const replies = new Map<string, ThreadMessage[]>();
  for (const note of notes) {
    const x = noteJson(note.body);
    if (!x) continue;
    if (x.type === "quote") {
      const data = parseQuote(x);
      if (data) questions.push({ note, data });
    } else if (x.type === "quote-reply") {
      const data = parseQuoteReply(x);
      if (!data) continue;
      const list = replies.get(data.quote_id) ?? [];
      list.push({ id: note.id, authorId: note.author_id ?? "", at: note.created_at, body: data.body });
      replies.set(data.quote_id, list);
    }
  }
  const threads = questions.map(({ note, data }) => {
    const messages: ThreadMessage[] = [
      { id: note.id, authorId: note.author_id ?? "", at: note.created_at, body: data.question },
      ...(replies.get(note.id) ?? []).sort((a, b) => a.at.localeCompare(b.at)),
    ];
    const latest = messages[messages.length - 1];
    const askerId = note.author_id ?? "";
    const answered = latest.authorId !== askerId;
    return {
      id: note.id,
      askerId,
      at: note.created_at,
      data,
      messages,
      latest,
      answered,
      waitingForMe: !!myId && askerId !== myId && latest.authorId !== myId,
      waitingForPartner: !!myId && askerId === myId && latest.authorId === myId,
    };
  });
  return threads.sort(
    (a, b) =>
      Number(b.waitingForMe) - Number(a.waitingForMe) || b.latest.at.localeCompare(a.latest.at),
  );
}

/** Questions the partner asked whose latest message is theirs — i.e. waiting for my reply. */
export function openQuestions(notes: Note[], myId: string | undefined): number {
  if (!myId) return 0;
  return quoteThreads(notes, myId).filter((t) => t.waitingForMe).length;
}

/**
 * Saves the question (stable id: a retry after a lost response finds it saved) and asks the
 * backend to tell the partner. Resolves to whether the partner was actively notified.
 */
export async function askAbout(
  rid: string,
  uid: string,
  id: string,
  excerpt: string,
  where: QuoteWhere,
  question: string,
) {
  const q = question.trim();
  if (!q) throw new Error("Write your question first.");
  if (q.length > QUESTION_MAX) throw new Error("Keep your question under 600 characters.");
  const data: QuoteData = {
    type: "quote",
    version: 1,
    excerpt: excerpt.trim().slice(0, EXCERPT_MAX),
    where: { path: safePath(where.path), breadcrumb: where.breadcrumb.slice(0, 120) },
    question: q,
  };
  const short = data.excerpt.length > 60 ? data.excerpt.slice(0, 59) + "…" : data.excerpt;
  await insertNote(rid, uid, id, "Question · " + short, data);
  return notifyAboutNote(id).catch(() => false);
}

/** Adds a reply to a thread (stable id for retries) and nudges the partner. */
export async function replyTo(rid: string, uid: string, id: string, quoteId: string, body: string) {
  const text = body.trim();
  if (!text) throw new Error("Write your reply first.");
  if (text.length > QUESTION_MAX) throw new Error("Keep your reply under 600 characters.");
  const data: QuoteReplyData = { type: "quote-reply", version: 1, quote_id: quoteId, body: text };
  await insertNote(rid, uid, id, "Reply", data);
  return notifyAboutNote(id).catch(() => false);
}
