import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useGuiCopy } from "~/lib/bm/gui-copy";
import { GUI_COPY_CATALOG } from "~/lib/bm/gui-copy-catalog";

function Control({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    className={"rounded-lg border border-border px-3 py-2" + (disabled ? " opacity-50" : "")}>
    <Text className="text-foreground font-medium">{label}</Text>
  </Pressable>;
}
export function GuiCopyEditorBar() {
  const ctx = useGuiCopy();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  React.useEffect(() => {
    if (!ctx?.editing) { setOpen(false); setSelected(null); setError(""); setConfirmReset(false); }
  }, [ctx?.editing]);
  if (!ctx?.active || !ctx.ready) return null;
  const close = () => { setOpen(false); setSelected(null); setError(""); setConfirmReset(false); };
  const perform = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await operation(); setSelected(null); setConfirmReset(false); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  };
  const labels = GUI_COPY_CATALOG;
  return <>
    <SafeAreaView edges={["top"]} className="bg-card border-b border-border">
      <View className="flex-row items-center justify-end gap-2 px-3 py-1">
        {ctx.editing && <Control label="Edit text" onPress={() => { setOpen(true); }} />}
        <Control label={ctx.editing ? "Done editing" : "Edit mode"} onPress={() => {
          close(); ctx.setEditing(!ctx.editing);
        }} />
      </View>
    </SafeAreaView>
    <Modal visible={open && ctx.editing} animationType="slide" onRequestClose={close}>
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1 gap-3 px-4 py-3">
          <View className="flex-row justify-between items-center">
            <Text className="text-foreground text-xl font-bold">Interface text editor</Text>
            <Control label="Close" onPress={close} disabled={busy} />
          </View>
          <Text className="text-muted-foreground">Edit these Home and Preferences headings. When you tap Save, your partner can see the new wording too. Buttons and safety controls don’t change.</Text>
          {!!error && <Text accessibilityRole="alert" className="text-destructive">{error}</Text>}
          {!!ctx.cloudError && <Text accessibilityRole="alert" className="text-destructive">{ctx.cloudError}</Text>}
          {!!ctx.cloudStatus && <Text accessibilityLiveRegion="polite" className="text-foreground">{ctx.cloudStatus}</Text>}
          {ctx.cloudDirty && <Text className="text-muted-foreground">Unsaved cloud changes</Text>}
          {selected !== null ? <>
            <Text className="text-muted-foreground">Original: {selected}</Text>
            <TextInput accessibilityLabel="Replacement wording" className="rounded-lg border border-border bg-card text-foreground p-3"
              multiline maxLength={240} value={draft} onChangeText={setDraft} editable={!busy} />
            <View className="flex-row flex-wrap gap-2">
              <Control label="Apply text" disabled={busy || ctx.cloudBusy} onPress={() => void perform(() => ctx.save(selected, draft))} />
              <Control label="Restore original" disabled={busy} onPress={() => void perform(() => ctx.save(selected, null))} />
              <Control label="Cancel" disabled={busy} onPress={() => setSelected(null)} />
            </View>
          </> : <>
            <Control label={ctx.cloudBusy ? "Saving…" : "Save"} disabled={busy || ctx.cloudBusy} onPress={() => void perform(ctx.saveCloud)} />
            <View className="flex-row gap-2">
              <Control label={confirmReset ? "Confirm restore all" : "Restore all"} disabled={busy}
                onPress={() => confirmReset ? void perform(ctx.reset) : setConfirmReset(true)} />
              {confirmReset && <Control label="Cancel" onPress={() => setConfirmReset(false)} />}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {labels.map(original => <Pressable key={original} accessibilityRole="button"
                className="border-b border-border py-3" onPress={() => { setSelected(original); setDraft(ctx.resolve(original)); setError(""); }}>
                <Text className="text-foreground">{ctx.resolve(original)}</Text>
                {ctx.resolve(original) !== original && <Text className="text-muted-foreground text-xs">Original: {original}</Text>}
              </Pressable>)}
            </ScrollView>
          </>}
        </View>
      </SafeAreaView>
    </Modal>
  </>;
}

/** Preferences entry point; the full editor remains accessible from the persistent edit bar. */
export function GuiCopyPreferences() {
  const ctx = useGuiCopy();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  if (!ctx?.active || !ctx.ready) return null;
  return <View className="gap-3 rounded-2xl border border-border bg-card p-4">
    <Text className="text-foreground font-bold text-lg">Editor menu</Text>
    <Control label={ctx.editing ? "Done editing" : "Edit mode"} disabled={ctx.cloudBusy}
      onPress={() => { setConfirmDiscard(false); ctx.setEditing(!ctx.editing); }} />
    {ctx.editing && <>
      <Text className="text-muted-foreground">{ctx.cloudDirty ? "Changes waiting to be saved." : "Share your saved headings with your partner."}</Text>
      <Control label={ctx.cloudBusy ? "Saving…" : "Save"} disabled={ctx.cloudBusy}
        onPress={() => void ctx.saveCloud().catch(() => undefined)} />
      {ctx.cloudDirty && <Control label={confirmDiscard ? "Confirm discard" : "Discard unsaved changes"} disabled={ctx.cloudBusy}
        onPress={() => {
          if (!confirmDiscard) setConfirmDiscard(true);
          else { setConfirmDiscard(false); void ctx.discard().catch(() => undefined); }
        }} />}
      {confirmDiscard && ctx.cloudDirty && <Control label="Keep editing" onPress={() => setConfirmDiscard(false)} />}
    </>}
    {!!ctx.cloudStatus && <Text accessibilityLiveRegion="polite" className="text-foreground">{ctx.cloudStatus}</Text>}
    {!!ctx.cloudError && <Text accessibilityRole="alert" className="text-destructive">{ctx.cloudError}</Text>}
  </View>;
}
