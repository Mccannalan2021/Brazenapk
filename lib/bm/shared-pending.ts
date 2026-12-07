/** Share only in-flight requests. Never retain a signed URL after completion. */
export function sharedPending<T>() {
  const active = new Map<string,Promise<T>>();
  return (key: string, load: () => Promise<T>) => {
    const current = active.get(key);
    if (current) return current;
    const next = Promise.resolve().then(load).finally(() => {
      if (active.get(key) === next) active.delete(key);
    });
    active.set(key,next);
    return next;
  };
}
