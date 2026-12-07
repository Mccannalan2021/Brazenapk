/** Session-local drafts and confirmed cache changes only; never persist private records to disk. */
export type LifeMode = "profile" | "family";
export type LifeEntry = { id: string; category: string; title: string; detail: string; done: boolean };
export type LifeRow = LifeEntry & { relationship_id: string; user_id: string; mode: LifeMode };
export type LifeScope = Pick<LifeRow, "relationship_id" | "user_id" | "mode">;
export function ownLifeRow(row: LifeRow, scope: LifeScope) {
  return row.relationship_id === scope.relationship_id && row.user_id === scope.user_id && row.mode === scope.mode;
}
export function sameLifeRow(a: LifeRow, b: LifeRow) {
  return ownLifeRow(a, b) && a.id === b.id && a.category === b.category &&
    a.title === b.title && a.detail === b.detail && a.done === b.done;
}
export function cleanLifeEntry(entry: LifeEntry, family: boolean): LifeEntry {
  const clean = { ...entry, category: entry.category.trim().slice(0,48),
    title: entry.title.trim().slice(0,80), detail: entry.detail.trim().slice(0,300),
    done: family && entry.done };
  if (!clean.title || !clean.category) throw new Error("Enter a title and category.");
  return clean;
}
// Only a server-confirmed owned row may change the snapshot. A deletion removes exactly that row.
export function mergeConfirmedLifeRows(rows: LifeRow[] | undefined, scope: LifeScope, row: LifeRow, remove = false) {
  if (!rows || !ownLifeRow(row, scope)) return rows;
  const next = rows.filter(x => !(x.id === row.id && ownLifeRow(x, scope)));
  if (!remove) next.push(row);
  return next.sort((a,b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
}
