import { type LifeEntry, type LifeScope, cleanLifeEntry, ownLifeRow, type LifeRow } from "./life-draft";

export type DraftStorage = { getItem(key: string): Promise<string | null>; setItem(key: string,value: string): Promise<void>; removeItem(key: string): Promise<void> };
const slot = (mode: LifeScope["mode"]) => "bm-life-draft-v1-" + mode;
// Serialize disk operations, so a pending save cannot finish after a later clear.
export function createDraftStore(storage: DraftStorage) {
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = chain.then(job);
    chain = next.catch(() => undefined);
    return next;
  };
  function decode(raw: string | null, scope: LifeScope): LifeEntry | null {
    if (!raw) return null;
    try {
      const row = JSON.parse(raw) as LifeRow;
      if (!row || !ownLifeRow(row,scope) || typeof row.id !== "string" ||
          !/^[0-9a-f-]{36}$/i.test(row.id) || typeof row.title !== "string" ||
          typeof row.category !== "string" || typeof row.detail !== "string" || typeof row.done !== "boolean") return null;
      return cleanLifeEntry({id:row.id,title:row.title,category:row.category,detail:row.detail,done:row.done},scope.mode==="family");
    } catch { return null; }
  }
  return {
    read: (scope: LifeScope) => run(async () => decode(await storage.getItem(slot(scope.mode)),scope)),
    save: (scope: LifeScope, entry: LifeEntry) => run(async () => {
      await storage.setItem(slot(scope.mode),JSON.stringify({...cleanLifeEntry(entry,scope.mode==="family"),...scope}));
    }),
    remove: (scope: LifeScope, id: string) => run(async () => {
      const key = slot(scope.mode);
      const current = decode(await storage.getItem(key),scope);
      if (current?.id === id) await storage.removeItem(key);
    }),
    clear: () => run(async () => {
      await Promise.all([storage.removeItem(slot("family")),storage.removeItem(slot("profile"))]);
    }),
  };
}
