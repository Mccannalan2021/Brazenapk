import React, { useState } from "react";
import { View } from "react-native";
import { Action, Card, ErrorBox, Heading, Hint, Page, Section, Text } from "./ui";
import { useBM } from "~/lib/bm/provider";
import { saveOwnProfile } from "~/lib/bm/client";

export type InterfaceMode = "original" | "arcade";

/** Per-user presentation choice. Both modes continue using the same provider and Supabase records. */
export function ModePicker({ firstRun = false }: { firstRun?: boolean }) {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const current = (bm.profile?.ui_mode as InterfaceMode | null) ?? null;
  const [busy, setBusy] = useState<InterfaceMode | null>(null);
  const [error, setError] = useState("");

  async function choose(mode: InterfaceMode) {
    if (!uid || busy) return;
    setBusy(mode);
    setError("");
    try {
      await saveOwnProfile(uid, { ui_mode: mode });
      await bm.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your interface choice.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page>
      <Heading
        title={firstRun ? "Choose your Brazen experience" : "Interface"}
        subtitle={firstRun
          ? "This choice belongs to your account. Your partner can choose a different experience."
          : "Change the way Brazen looks without changing your shared data."}
      />
      <ErrorBox message={error} />
      <Section title="Choose an interface">
        <Card>
          <View className="gap-2">
            <Text className="text-h3">Original</Text>
            <Hint>The familiar Brazen layout and navigation.</Hint>
            <Action
              label={busy === "original" ? "Saving…" : current === "original" ? "Currently selected" : "Use Original"}
              secondary={current !== "original"}
              disabled={!!busy || current === "original"}
              onPress={() => void choose("original")}
            />
          </View>
        </Card>
        <Card>
          <View className="gap-2">
            <Text className="text-h3">Arcade</Text>
            <Hint>The expanded, game-like experience with progression and widgets.</Hint>
            <Action
              label={busy === "arcade" ? "Saving…" : current === "arcade" ? "Currently selected" : "Use Arcade"}
              secondary={current !== "arcade"}
              disabled={!!busy || current === "arcade"}
              onPress={() => void choose("arcade")}
            />
          </View>
        </Card>
      </Section>
      <Hint>Both interfaces use the same account, relationship, permissions, notifications and Supabase tables. This setting only changes presentation.</Hint>
    </Page>
  );
}
