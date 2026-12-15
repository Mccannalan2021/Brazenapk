import { taskRewardLabel } from "./task-reward";
import { useCallback } from "react";
import { type Href, router, useLocalSearchParams } from "expo-router";
import type { IconName } from "../icons/LucideIcon";
import type { Tables } from "../bm-database";
import { useBM } from "./provider";
import { type NeedsRow, useData } from "./data";
import { husbandTitle, wifeTitle } from "./titles";
import { R, to } from "./routes";

/**
 * "Needs you" (/approvals): everything waiting on the signed-in partner, from the server
 * (rpc('bm_needs_approval'), contract A5) — task submissions and reward claims for whoever gave
 * them (claims once the claimer marked them done, `stage: "done"`, contract reward-done; older
 * servers list them as soon as they're claimed); penance, reminder approvals and contraception
 * for him. Each row opens the item itself with `?item=<id>`, which the target screen resolves
 * (see useItemParam).
 */
export type NeedsItem = {
  key: string;
  title: string;
  /** Who/what, e.g. "Good Girl · +10 pts". */
  sub: string;
  /** ISO time it started waiting (shown as "sent Today 9:30 PM"). */
  since: string;
  href: Href;
};
export type NeedsSection = { key: string; title: string; icon: IconName; items: NeedsItem[] };

/** Same rule as reviewOf() in components/bm/review.tsx: sent and not yet decided. */
export const awaitingReview = (o: Tables<"bm_habit_occurrences">) =>
  o.review_status === "pending" || (o.review_status === "returned" && !!o.completed_at);

/** `?item=<id>` on a list screen, and a way back to the full list. */
export function useItemParam() {
  const params = useLocalSearchParams<{ item?: string; from?: string }>();
  const item = typeof params.item === "string" ? params.item : "";
  /** Opened from the Diary to look at the card, not to act on it. */
  const browsing = params.from === "diary";
  const clear = useCallback(() => router.setParams({ item: undefined, from: undefined }), []);
  return { item, browsing, clear };
}

/** The types this app opens, in the order they're listed. */
const TYPES = [
  "task_submission",
  "penance_review",
  "reward_claim",
  "reward_proposal",
  "reminder_approval",
  "contraception",
  "petition",
  "permission",
  "permission_report",
] as const;
type NeedsType = (typeof TYPES)[number];
const known = (t: string): t is NeedsType => (TYPES as readonly string[]).includes(t);

/** Where one waiting item opens: the screen that holds it, narrowed to just that item. */
export function needsHref(
  row: Pick<NeedsRow, "type" | "id" | "kind"> & { stage?: string },
  husband: boolean,
): Href | null {
  switch (row.type) {
    // Whoever gave it judges it: he judges her Good Girl, she judges his tasks (His rewards).
    case "task_submission":
      return to(husband ? R.habits : R.favours, { item: row.id });
    case "reward_claim":
      return to(husband ? R.rewards : R.favours, { item: row.id });
    // Requests for a new reward: hers live on Rewards, his on His rewards. Pending waits on the
    // giver, a change ("countered") on the requester.
    case "reward_proposal": {
      const hers = row.stage === "countered" ? !husband : husband;
      return hers ? to(R.rewards, { item: row.id }) : to(R.favours, { tab: "favours", item: row.id });
    }
    case "penance_review":
      return to(R.punishments, { item: row.id });
    case "reminder_approval":
      return to(R.reminders, { item: row.id });
    case "contraception":
      return to(R.contraception, { item: row.id });
    // Her asks: the item they're about, which shows his verdict inline.
    // Permission threads (contract B7): open the thread itself in Notify partner.
    case "permission":
    case "permission_report":
      return to(R.alerts, { thread: row.id, kind: "permission" });
    case "petition":
      return to(
        row.kind === "mercy" ? R.punishments : row.kind === "reward" ? R.rewards : R.habits,
        { item: row.id },
      );
    default:
      return null;
  }
}

export function useNeedsYou() {
  const bm = useBM();
  const d = useData("needs");
  const husband = bm.relationship?.role === "husband";
  const joined = !!bm.relationship?.partner_joined;
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const pts = (n: number | undefined, sign = "") =>
    n === undefined ? "" : " · " + sign + n + (n === 1 ? " pt" : " pts");
  // Claims reach the giver when asked for (approve) and once marked done (feedback; contract
  // reward-done). Rows carry `stage` on servers with those steps.
  const rewardsDone = d.needs.some((row) => row.type === "reward_claim" && !!row.stage);
  const titleOf = (t: NeedsType) =>
    ({
      task_submission: husband ? "Good Girl to review" : "His tasks to review",
      penance_review: "Penance to judge",
      reward_claim: rewardsDone
        ? husband
          ? "Rewards waiting on you"
          : his + "’s rewards waiting on you"
        : husband
          ? "Rewards to deliver"
          : "Rewards owed to " + his,
      reward_proposal: "Reward requests",
      reminder_approval: "Reminders to approve",
      contraception: "Contraception plan",
      petition: "Her asks",
      permission: "Permission to answer",
      permission_report: "Reports you owe",
    })[t];
  const ICON: Record<NeedsType, IconName> = {
    task_submission: husband ? "Sparkles" : "ListChecks",
    penance_review: "Gavel",
    reward_claim: husband ? "Gift" : "Gem",
    reward_proposal: "Sparkles",
    reminder_approval: "ListChecks",
    contraception: "ShieldCheck",
    petition: "HandHeart",
    permission: "HandHeart",
    permission_report: "Send",
  };
  const subOf = (row: NeedsRow) => {
    switch (row.type) {
      case "task_submission":
        return row.outcome === "not_completed"
          ? her + " says Not Completed"
          : (husband ? her : his) + " sent it" + (row.points === undefined ? "" : " · " + taskRewardLabel(row.points, row.currency, "+"));
      case "permission":
        return (husband ? her : his) + " is waiting for your answer";
      case "permission_report":
        return "Tell " + her + " how it went";
      case "petition":
        return (
          her +
          " " +
          ({ skip: "begs to skip", move_deadline: "asks for more time", mercy: "begs for mercy", reward: "asks for it" }[
            row.kind ?? ""
          ] ?? "asks")
        );
      case "reward_claim":
        return row.stage === "requested"
          ? (husband ? her : his) + " asks for it" + pts(row.cost) + " · approve?"
          : row.stage === "done"
            ? (husband ? her : his) + " marked it done · your feedback"
            : "Claimed by " + (husband ? her : his) + pts(row.cost);
      case "reward_proposal":
        return row.stage === "countered"
          ? (husband ? her : his) + " changed it" + pts(row.cost) + " · accept?"
          : (husband ? her : his) + " asks for a new reward" + pts(row.cost);
      case "penance_review":
        return her + " paid it";
      case "reminder_approval":
        return her + " asks for your approval";
      default:
        return her + "’s proposal · your feedback";
    }
  };
  const sections: NeedsSection[] = TYPES.map((type) => ({
    key: type,
    title: titleOf(type),
    icon: ICON[type],
    items: d.needs
      .filter((row) => row.type === type && known(row.type))
      .flatMap((row) => {
        const href = needsHref(row, husband);
        if (!href) return [];
        return [
          {
            key: row.type + ":" + row.id,
            title: row.title || (type === "contraception" ? "Contraception plan" : "Untitled"),
            sub: subOf(row),
            since: row.at,
            href,
          },
        ];
      })
      .sort((a, b) => a.since.localeCompare(b.since)),
  }));
  const shown = sections.filter((s) => s.items.length);
  return {
    sections: shown,
    total: shown.reduce((n, s) => n + s.items.length, 0),
    /** The server's rows, for resolving `/approvals?item=<id>`. */
    rows: d.needs,
    loaded: d.ready,
    error: d.error,
    retry: async () => {
      await d.retry();
    },
    husband,
    joined,
    her,
    his,
  };
}
