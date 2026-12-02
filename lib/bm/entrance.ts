/**
 * The welcome-screen entrance ("I'm the husband" / "I'm owned by a husband") remembered in memory
 * for this app session, so relationship setup can open on the matching option instead of asking
 * again. Wording only — it never sets a backend role (that comes from create vs. join).
 */
export type EntranceHint = "husband" | "wife";
let hint: EntranceHint | null = null;
export function setEntranceHint(value: EntranceHint | null) {
  hint = value;
}
export function entranceHint() {
  return hint;
}
