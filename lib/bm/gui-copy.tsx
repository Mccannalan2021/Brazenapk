import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "expo-router";
import { useBM } from "./provider";
import { editableGuiCopy, guiCopyRoute, validGuiReplacement } from "./gui-copy-rules";
import { readGuiCopy, writeGuiCopy } from "./gui-copy-storage";
import { decodeGuiCopyDraft, encodeGuiCopyDraft, fetchGuiCopy, uploadGuiCopy } from "./gui-copy-sync";

type Copy = Record<string, string>;
type ContextValue = {
  active: boolean; editing: boolean; ready: boolean;
  cloudBusy: boolean; cloudDirty: boolean; cloudStatus: string; cloudError: string;
  saveCloud: () => Promise<void>;
  setEditing: (value: boolean) => void;
  resolve: (original: string) => string;
  discard: () => Promise<void>;
  save: (original: string, replacement: string | null) => Promise<void>;
  reset: () => Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
export const useGuiCopy = () => useContext(Context);
export function GuiCopyProvider({ children }: { children: React.ReactNode }) {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  const husband = bm.relationship?.role === "husband";
  const owner = husband ? uid : bm.relationship?.members.find((member) => member.role === "husband")?.user_id;
  const scope = bm.loaded && uid && rid && owner ? uid + "_" + rid + "_" + owner : null;
  const path = usePathname();
  const canDisplay = !!scope && guiCopyRoute(path);
  const active = husband && canDisplay;
  const [stored, setStored] = useState<{ scope: string; copy: Copy; dirty: boolean } | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState("");
  const [cloudError, setCloudError] = useState("");
  const [editingScope, setEditingScope] = useState<string | null>(null);
  const ready = !!scope && stored?.scope === scope;
  const copy = ready && stored ? stored.copy : {};
  const editing = active && ready && editingScope === scope;
  const busy = useRef(false);
  const current = useRef({ scope, active, editing });
  current.current = { scope, active, editing };
  useEffect(() => {
    setEditingScope(null);
    setStored(null);
    setCloudStatus(""); setCloudError("");
    if (!scope || !owner || !rid) return;
    let alive = true;
    void (async () => {
      let local = { copy: {} as Copy, dirty: false };
      try { local = decodeGuiCopyDraft(await readGuiCopy(scope)); }
      catch { if (alive) setCloudError("Local editor storage could not be read."); }
      // An unsaved local draft always wins over the remote snapshot.
      if (husband && local.dirty) {
        if (alive) setStored({ scope, ...local });
        return;
      }
      try {
        const remote = await fetchGuiCopy(owner, rid);
        if (!husband && remote === null) local = { copy: {}, dirty: false };
        if (remote !== null) {
          local = { copy: remote, dirty: false };
          try { await writeGuiCopy(scope, encodeGuiCopyDraft(local)); } catch { /* cloud remains authoritative */ }
        }
        if (alive && remote !== null && husband) setCloudStatus("Loaded saved text from Supabase.");
      } catch {
        if (!husband) local = { copy: {}, dirty: false };
        if (alive && husband) setCloudError("Could not load saved text from Supabase. Local text is still available.");
      }
      if (alive) setStored({ scope, ...(husband ? local : { copy: local.dirty ? {} : local.copy, dirty: false }) });
    })();
    return () => { alive = false; };
  }, [scope, owner, rid, husband]);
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
  const discard = async () => {
    if (!scope || !owner || !rid || !current.current.editing ||
        current.current.scope !== scope || busy.current) throw new Error("Edit mode is not available.");
    busy.current = true;
    setCloudBusy(true);
    try {
      const saved = { copy: (await fetchGuiCopy(owner, rid)) ?? {}, dirty: false };
      await writeGuiCopy(scope, encodeGuiCopyDraft(saved));
      if (current.current.scope === scope) {
        setStored({ scope, ...saved });
        setCloudStatus("Unsaved changes discarded.");
        setCloudError("");
      }
    } catch (e) {
      if (current.current.scope === scope) setCloudError("Could not discard. Your draft is still here.");
      throw e;
    } finally { busy.current = false; setCloudBusy(false); }
  };
  const resolve = (original: string) =>
    ready && editableGuiCopy(original) && Object.prototype.hasOwnProperty.call(copy, original) ? copy[original] : original;
  // Keep the provider mounted across authentication changes so the navigation tree never remounts.
  return <Context.Provider value={{
    active, editing, ready, cloudBusy, cloudDirty: !!(ready && stored?.dirty), cloudStatus, cloudError, saveCloud, setEditing: (value) => setEditingScope(value && active ? scope : null),
    resolve: (original) => canDisplay ? resolve(original) : original,
    discard,
    save, reset: () => persist({}),
  }}>{children}</Context.Provider>;
}
