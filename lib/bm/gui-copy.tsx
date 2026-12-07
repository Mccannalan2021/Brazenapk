import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "expo-router";
import { useBM } from "./provider";
import { editableGuiCopy, protectedGuiRoute, validGuiReplacement } from "./gui-copy-rules";
import { readGuiCopy, writeGuiCopy } from "./gui-copy-storage";
import { TABS } from "./routes";
import { decodeGuiCopyDraft, encodeGuiCopyDraft, fetchGuiCopy, uploadGuiCopy } from "./gui-copy-sync";

type Copy = Record<string, string>;
const EMPTY_COPY: Copy = Object.freeze({});
type ContextValue = {
  active: boolean; editing: boolean; ready: boolean;
  cloudBusy: boolean; cloudDirty: boolean; cloudStatus: string; cloudError: string;
  saveCloud: () => Promise<void>;
  setEditing: (value: boolean) => void;
  resolve: (original: string) => string;
  resolveNavigation: (original: string) => string;
  register: (original: string) => () => void;
  visible: () => string[];
  save: (original: string, replacement: string | null) => Promise<void>;
  reset: () => Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
// Ordinary text should not subscribe to editor cloud status or unrelated provider updates.
const LabelContext = createContext<Pick<ContextValue, "active" | "register" | "resolve"> | null>(null);
export const useGuiCopy = () => useContext(Context);
const navLabels = new Set(TABS.map(t => t.title));

export function useGuiCopyLabel<T>(value: T): T {
  const ctx = useContext(LabelContext);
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
  const [stored, setStored] = useState<{ scope: string; copy: Copy; dirty: boolean } | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState("");
  const [cloudError, setCloudError] = useState("");
  const [editingScope, setEditingScope] = useState<string | null>(null);
  const ready = !!scope && stored?.scope === scope;
  const copy = ready && stored ? stored.copy : EMPTY_COPY;
  const editing = active && ready && editingScope === scope;
  const visible = useRef(new Map<string, number>());
  const busy = useRef(false);
  const current = useRef({ scope, active, editing });
  current.current = { scope, active, editing };
  useEffect(() => {
    setEditingScope(null);
    setStored(null);
    setCloudStatus(""); setCloudError("");
    if (!scope || !uid || !rid) return;
    let alive = true;
    void (async () => {
      let local = { copy: {} as Copy, dirty: false };
      try { local = decodeGuiCopyDraft(await readGuiCopy(scope)); }
      catch { if (alive) setCloudError("Local editor storage could not be read."); }
      // An unsaved local draft always wins over the remote snapshot.
      if (local.dirty) {
        if (alive) setStored({ scope, ...local });
        return;
      }
      try {
        const remote = await fetchGuiCopy(uid, rid);
        if (remote !== null) {
          local = { copy: remote, dirty: false };
          try { await writeGuiCopy(scope, encodeGuiCopyDraft(local)); } catch { /* cloud remains authoritative */ }
        }
        if (alive && remote !== null) setCloudStatus("Loaded saved text from Supabase.");
      } catch {
        if (alive) setCloudError("Could not load saved text from Supabase. Local text is still available.");
      }
      if (alive) setStored({ scope, ...local });
    })();
    return () => { alive = false; };
  }, [scope, uid, rid]);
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
      await writeGuiCopy(scope, encodeGuiCopyDraft({ copy: next, dirty: true }));
      if (current.current.scope === scope) {
        setStored({ scope, copy: next, dirty: true });
        setCloudStatus(""); setCloudError("");
      }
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
  const saveCloud = async () => {
    if (!scope || !uid || !rid || !ready || !current.current.active ||
        !current.current.editing || current.current.scope !== scope || busy.current)
      throw new Error("Edit mode is not available.");
    if (!stored?.dirty && cloudError) {
      setCloudError("Could not verify the remote text. Make a local edit before saving, or reopen the app to retry loading.");
      throw new Error("No local changes to upload.");
    }
    busy.current = true; setCloudBusy(true); setCloudStatus(""); setCloudError("");
    try {
      await uploadGuiCopy(uid, rid, copy);
      if (current.current.scope !== scope) return;
      try { await writeGuiCopy(scope, encodeGuiCopyDraft({ copy, dirty: false })); }
      catch {
        setCloudError("Saved to Supabase, but the local sync marker could not be updated.");
      }
      if (current.current.scope === scope) {
        setStored({ scope, copy, dirty: false });
        setCloudStatus("Saved to Supabase.");
      }
    } catch (e) {
      if (current.current.scope === scope) setCloudError("Not saved to Supabase. Your local edits are retained. Try again.");
      throw e;
    } finally { busy.current = false; setCloudBusy(false); }
  };
  const resolve = (original: string) =>
    ready && editableGuiCopy(original) && Object.prototype.hasOwnProperty.call(copy, original) ? copy[original] : original;
  const labelContext = React.useMemo(() => ({
    active, register,
    resolve: (original: string) => active && ready && editableGuiCopy(original) &&
      Object.prototype.hasOwnProperty.call(copy, original) ? copy[original] : original,
  }), [active, ready, copy, register]);
  // Keep the provider mounted across authentication changes so the navigation tree never remounts.
  return <Context.Provider value={{
    active, editing, ready, cloudBusy, cloudDirty: !!(ready && stored?.dirty), cloudStatus, cloudError, saveCloud, setEditing: (value) => setEditingScope(value && active ? scope : null),
    resolve: (original) => active ? resolve(original) : original,
    resolveNavigation: (original) => navLabels.has(original) ? resolve(original) : original,
    register, visible: () => [...visible.current.keys()].sort(),
    save, reset: () => persist({}),
  }}><LabelContext.Provider value={labelContext}>{children}</LabelContext.Provider></Context.Provider>;
}
