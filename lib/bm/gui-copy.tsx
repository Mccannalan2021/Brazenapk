import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "expo-router";
import { useBM } from "./provider";
import { editableGuiCopy, parseGuiCopy, protectedGuiRoute, validGuiReplacement } from "./gui-copy-rules";
import { readGuiCopy, writeGuiCopy } from "./gui-copy-storage";
import { TABS } from "./routes";

type Copy = Record<string, string>;
type ContextValue = {
  active: boolean; editing: boolean; ready: boolean;
  setEditing: (value: boolean) => void;
  resolve: (original: string) => string;
  resolveNavigation: (original: string) => string;
  register: (original: string) => () => void;
  visible: () => string[];
  save: (original: string, replacement: string | null) => Promise<void>;
  reset: () => Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
export const useGuiCopy = () => useContext(Context);
const navLabels = new Set(TABS.map(t => t.title));

export function useGuiCopyLabel<T>(value: T): T {
  const ctx = useGuiCopy();
  const register = ctx?.register;
  const active = ctx?.active;
  useEffect(() => {
    if (active && register && editableGuiCopy(value)) return register(value);
  }, [active, register, value]);
  return (typeof value === "string" && active && ctx ? ctx.resolve(value) : value) as T;
}

export function GuiCopyProvider({ children }: { children: React.ReactNode }) {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  const scope = bm.loaded && bm.relationship?.role === "husband" && uid && rid ? uid + "_" + rid : null;
  const path = usePathname();
  const active = !!scope && !protectedGuiRoute(path);
  const [stored, setStored] = useState<{ scope: string; copy: Copy } | null>(null);
  const [editingScope, setEditingScope] = useState<string | null>(null);
  const ready = !!scope && stored?.scope === scope;
  const copy = ready && stored ? stored.copy : {};
  const editing = active && ready && editingScope === scope;
  const visible = useRef(new Map<string, number>());
  const busy = useRef(false);
  const current = useRef({ scope, active, editing });
  current.current = { scope, active, editing };
  useEffect(() => {
    setEditingScope(null);
    setStored(null);
    if (!scope) return;
    let alive = true;
    void readGuiCopy(scope).then((raw) => {
      if (alive) setStored({ scope, copy: parseGuiCopy(raw) });
    }).catch(() => { if (alive) setStored({ scope, copy: {} }); });
    return () => { alive = false; };
  }, [scope]);
  const register = React.useCallback((original: string) => {
    visible.current.set(original, (visible.current.get(original) ?? 0) + 1);
    return () => {
      const count = (visible.current.get(original) ?? 1) - 1;
      if (count <= 0) visible.current.delete(original); else visible.current.set(original, count);
    };
  }, []);
  const persist = async (next: Copy) => {
    if (!scope || !ready || !current.current.active || !current.current.editing ||
        current.current.scope !== scope || busy.current) throw new Error("Edit mode is not available.");
    busy.current = true;
    try {
      await writeGuiCopy(scope, JSON.stringify(next));
      if (current.current.scope === scope) setStored({ scope, copy: next });
    } finally { busy.current = false; }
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
  const resolve = (original: string) =>
    ready && editableGuiCopy(original) && Object.prototype.hasOwnProperty.call(copy, original) ? copy[original] : original;
  // Keep the provider mounted across authentication changes so the navigation tree never remounts.
  return <Context.Provider value={{
    active, editing, ready, setEditing: (value) => setEditingScope(value && active ? scope : null),
    resolve: (original) => active ? resolve(original) : original,
    resolveNavigation: (original) => navLabels.has(original) ? resolve(original) : original,
    register, visible: () => [...visible.current.keys()].sort(),
    save, reset: () => persist({}),
  }}>{children}</Context.Provider>;
}
