import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "expo-router";
import { useBM } from "./provider";
import { editableGuiCopy, parseGuiCopy, protectedGuiRoute, validGuiReplacement } from "./gui-copy-rules";
import { readGuiCopy, writeGuiCopy } from "./gui-copy-storage";

type Copy = Record<string, string>;
type ContextValue = {
  active: boolean; editing: boolean; ready: boolean;
  setEditing: (value: boolean) => void;
  resolve: (original: string) => string;
  register: (original: string) => () => void;
  visible: () => string[];
  save: (original: string, replacement: string | null) => Promise<void>;
  reset: () => Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
export const useGuiCopy = () => useContext(Context);

export function useGuiCopyLabel<T>(value: T): T {
  const ctx = useGuiCopy();
  const register = ctx?.register;
  const active = ctx?.active;
  useEffect(() => {
    if (active && register && editableGuiCopy(value)) return register(value);
  }, [active, register, value]);
  return (typeof value === "string" && ctx?.active ? ctx.resolve(value) : value) as T;
}

export function GuiCopyProvider({ children }: { children: React.ReactNode }) {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  if (!bm.loaded || bm.relationship?.role !== "husband" || !uid || !rid) return <>{children}</>;
  return <ScopedCopy key={uid + "_" + rid} scope={uid + "_" + rid}>{children}</ScopedCopy>;
}
function ScopedCopy({ scope, children }: { scope: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = !protectedGuiRoute(path);
  const [copy, setCopy] = useState<Copy>({});
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const visible = useRef(new Map<string, number>());
  const busy = useRef(false);
  const authorized = useRef(active);
  authorized.current = active;
  useEffect(() => {
    let alive = true;
    void readGuiCopy(scope).then((raw) => { if (alive) setCopy(parseGuiCopy(raw)); })
      .catch(() => undefined).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; authorized.current = false; };
  }, [scope]);
  const register = React.useCallback((original: string) => {
    visible.current.set(original, (visible.current.get(original) ?? 0) + 1);
    return () => {
      const count = (visible.current.get(original) ?? 1) - 1;
      if (count <= 0) visible.current.delete(original); else visible.current.set(original, count);
    };
  }, []);
  const persist = async (next: Copy) => {
    if (!authorized.current || !ready || !editing || busy.current) throw new Error("Edit mode is not available.");
    busy.current = true;
    try { await writeGuiCopy(scope, JSON.stringify(next)); setCopy(next); }
    finally { busy.current = false; }
  };
  const save = async (original: string, replacement: string | null) => {
    if (!editableGuiCopy(original)) throw new Error("This label is protected.");
    const next = { ...copy };
    if (replacement === null || replacement === original) delete next[original];
    else {
      if (!validGuiReplacement(replacement)) throw new Error("Enter 1–240 printable characters.");
      next[original] = replacement.trim();
    }
    if (Object.keys(next).length > 500) throw new Error("Maximum 500 custom labels. Reset some first.");
    await persist(next);
  };
  return <Context.Provider value={{
    active, editing: active && editing, ready, setEditing,
    resolve: (original) => active && editableGuiCopy(original) && Object.prototype.hasOwnProperty.call(copy, original) ? copy[original] : original,
    register, visible: () => [...visible.current.keys()].sort(),
    save, reset: () => persist({}),
  }}>{children}</Context.Provider>;
}
