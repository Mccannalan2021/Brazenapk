import React, { useState } from "react";
import { View } from "react-native";
import { type Card, useEntry, useLibraryAuthors } from "~/lib/bm/library";
import { readSharedTemplate } from "~/lib/bm/guided-library";
import { builtInSequences, durationLabel, type LiveSequence } from "~/lib/bm/live-play-prompts";
import { Action, Hint, Text } from "./ui";

function SharedPreview({ id, onImport }: { id: string; onImport: (seq: LiveSequence) => void }) {
  const result = useEntry(id);
  if (result.isError)
    return (
      <Action
        secondary
        label="Couldn’t load template. Retry"
        onPress={() => void result.refetch()}
      />
    );
  if (!result.data) return <Hint>Loading steps…</Hint>;
  let seq: LiveSequence;
  try {
    seq = readSharedTemplate(result.data);
  } catch {
    return <Hint>Couldn’t read these steps. Check the original in the BDSM Library.</Hint>;
  }
  return (
    <>
      {seq.steps.map((step, i) => (
        <Text key={step.id}>
          {i + 1}. {durationLabel(step.seconds)} · {step.partner} · {step.text}
        </Text>
      ))}
      <Action label="Replace timeline with a copy" onPress={() => onImport(seq)} />
    </>
  );
}

export function GuidedTemplates({
  shared,
  personal,
  onImport,
}: {
  shared: Card[];
  personal: LiveSequence[];
  onImport: (seq: LiveSequence) => void;
}) {
  const authors = useLibraryAuthors();
  const [preview, setPreview] = useState("");
  const [limit, setLimit] = useState(6);
  return (
    <View className="gap-2">
      <Hint>
        Importing replaces the current timeline. Edit the copy and save it under a new name to make
        your own template.
      </Hint>
      {shared.slice(0, limit).map((card) => (
        <View key={card.id} className="gap-2 rounded-xl border border-border p-3">
          <Text className="text-h5">{card.name}</Text>
          <Hint>
            By {card.mine ? authors.mine : authors.partner} · {card.time_needed}
          </Hint>
          <Action
            secondary
            label={preview === card.id ? "Hide steps" : "Preview & import"}
            onPress={() => setPreview(preview === card.id ? "" : card.id)}
          />
          {preview === card.id && <SharedPreview id={card.id} onImport={onImport} />}
        </View>
      ))}
      {shared.length > limit && (
        <Action secondary label="More shared templates" onPress={() => setLimit(limit + 6)} />
      )}
      {[...personal, ...builtInSequences].map((seq) => (
        <View key={seq.id} className="gap-1 rounded-xl border border-border p-3">
          <Text className="text-h5">{seq.name}</Text>
          <Hint>
            {personal.includes(seq) ? authors.mine + " · Private" : "Built-in"} · {seq.steps.length}{" "}
            prompts · {durationLabel(seq.steps.reduce((n, p) => n + p.seconds, 0))}
          </Hint>
          <Action secondary label="Replace timeline with template" onPress={() => onImport(seq)} />
        </View>
      ))}
    </View>
  );
}
