/** Coalesce invalidations without cancelling a request or losing writes arriving mid-read. */
export function createRefreshQueue<T extends object>(ops: {
  current: (target: T) => boolean;
  fetching: (target: T) => boolean;
  refresh: (target: T) => Promise<unknown>;
}) {
  const pending = new WeakMap<T, { revision: number; promise: Promise<void> }>();
  return (target: T): Promise<void> => {
    const existing = pending.get(target);
    if (existing) {
      existing.revision++;
      return existing.promise;
    }
    const state = { revision: 0, promise: Promise.resolve() };
    state.promise = Promise.resolve().then(async () => {
      // A request already in flight might have read before the invalidating write.
      // Let it settle, then read once more. Never restart a removed/inactive query.
      if (ops.current(target) && ops.fetching(target)) await ops.refresh(target);
      while (ops.current(target)) {
        const revision = state.revision;
        await ops.refresh(target);
        if (revision === state.revision) break;
      }
    }).finally(() => {
      if (pending.get(target) === state) pending.delete(target);
    });
    pending.set(target, state);
    return state.promise;
  };
}
