import React, { useState } from "react";
import { FlatList, Modal, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useGuiCopy } from "~/lib/bm/gui-copy";
import { GUI_COPY_CATALOG } from "~/lib/bm/gui-copy-catalog";
import { editableGuiCopy } from "~/lib/bm/gui-copy-rules";
import { TABS } from "~/lib/bm/routes";

function Control({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    className={"rounded-lg border border-border px-3 py-2" + (disabled ? " opacity-50" : "")}>
    <Text className="text-foreground font-medium">{label}</Text>
  </Pressable>;
}
export function GuiCopyEditorBar() {
  const ctx = useGuiCopy();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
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
  const labels = open && ctx.editing && selected === null ? [...new Set(all ? [...GUI_COPY_CATALOG, ...TABS.map(t => t.title)] : [...ctx.visible(), ...TABS.filter(t => !t.hidden).map(t => t.title)])]
    .filter(editableGuiCopy).filter(s => !search || (s + " " + ctx.resolve(s)).toLowerCase().includes(search.toLowerCase())).sort() : [];
  return <>
    <SafeAreaView edges={["top"]} className="bg-card border-b border-border">
      <View className="flex-row items-center justify-end gap-2 px-3 py-1">
        {ctx.editing && <Control label="Edit text" onPress={() => { setAll(false); setSearch(""); setOpen(true); }} />}
        <Control label={ctx.editing ? "Done editing" : "Edit mode"} onPress={() => {
          close(); ctx.setEditing(!ctx.editing);
        }} />
      </View>
    </SafeAreaView>
    {open && ctx.editing && <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-1 gap-3 px-4 py-3">
          <View className="flex-row justify-between items-center">
            <Text className="text-foreground text-xl font-bold">Interface text editor</Text>
            <Control label="Close" onPress={close} disabled={busy} />
          </View>
          <Text className="text-muted-foreground">Customize your interface. Apply individual edits locally, then tap Save to upload them to your account. Changes never alter actions, shared records or your partner’s interface.</Text>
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
              <Control label={all ? "Show visible text" : "Show all text"} onPress={() => setAll(!all)} />
              <Control label={confirmReset ? "Confirm restore all" : "Restore all"} disabled={busy}
                onPress={() => confirmReset ? void perform(ctx.reset) : setConfirmReset(true)} />
              {confirmReset && <Control label="Cancel" onPress={() => setConfirmReset(false)} />}
            </View>
            <TextInput accessibilityLabel="Find interface text" placeholder="Find interface text" placeholderTextColor="#888"
              className="rounded-lg border border-border bg-card text-foreground p-3" value={search} onChangeText={setSearch} />
            <FlatList
              data={labels.slice(0, 150)}
              keyExtractor={original => original}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={10}
              maxToRenderPerBatch={10}
              windowSize={5}
              ListEmptyComponent={<Text className="text-muted-foreground">No editable labels found here. Try Show all text.</Text>}
              ListFooterComponent={labels.length > 150 ? <Text className="text-muted-foreground py-2">Search to narrow the {labels.length} matching labels.</Text> : null}
              renderItem={({ item: original }) => <Pressable accessibilityRole="button"
                className="border-b border-border py-3" onPress={() => { setSelected(original); setDraft(ctx.resolve(original)); setError(""); }}>
                <Text className="text-foreground">{ctx.resolve(original)}</Text>
                {ctx.resolve(original) !== original && <Text className="text-muted-foreground text-xs">Original: {original}</Text>}
              </Pressable>}
            />
          </>}
        </View>
      </SafeAreaView>
    </Modal>}
  </>;
}

/** Preferences entry point; the full editor remains accessible from the persistent edit bar. */
export function GuiCopyPreferences() {
  const ctx = useGuiCopy();
  if (!ctx?.active || !ctx.ready) return null;
  return <View className="gap-3 rounded-2xl border border-border bg-card p-4">
    <Text className="text-foreground font-bold text-lg">Editor menu</Text>
    <Control label={ctx.editing ? "Done editing" : "Edit mode"} disabled={ctx.cloudBusy}
      onPress={() => ctx.setEditing(!ctx.editing)} />
    {ctx.editing && <>
      <Text className="text-muted-foreground">{ctx.cloudDirty ? "Changes waiting to be saved." : "Save your interface text to Supabase."}</Text>
      <Control label={ctx.cloudBusy ? "Saving…" : "Save"} disabled={ctx.cloudBusy}
        onPress={() => void ctx.saveCloud().catch(() => undefined)} />
    </>}
    {!!ctx.cloudStatus && <Text accessibilityLiveRegion="polite" className="text-foreground">{ctx.cloudStatus}</Text>}
    {!!ctx.cloudError && <Text accessibilityRole="alert" className="text-destructive">{ctx.cloudError}</Text>}
  </View>;
}
