import React from "react";
import { Pressable, View } from "react-native";
import { Text } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { PERSONAS, type Persona } from "~/lib/bm/persona";

/** The two AI voices as tappable cards, name only (the chat's first-time ask, its header sheet and Preferences). */
export function PersonaChoices({
  value,
  onPick,
  disabled,
}: {
  /** Undefined = nothing chosen yet. */
  value?: Persona;
  onPick: (p: Persona) => void;
  disabled?: boolean;
}) {
  return (
    <View className="gap-3">
      {(Object.keys(PERSONAS) as Persona[]).map((p) => {
        const on = p === value;
        return (
          <Pressable
            key={p}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={"Talk to " + PERSONAS[p].name}
            disabled={disabled}
            onPress={() => onPick(p)}
            className={
              on
                ? "flex-row items-center gap-3 rounded-2xl border border-primary bg-primary/10 p-4 active:opacity-80"
                : "flex-row items-center gap-3 rounded-2xl border border-border bg-card p-4 active:opacity-80"
            }
          >
            <View className="h-11 w-11 items-center justify-center rounded-full border border-primary/40 bg-secondary">
              <LucideIcon name={PERSONAS[p].icon} className="h-5 w-5 text-secondary-foreground" />
            </View>
            <View className="flex-1">
              <Text className="text-h5">{PERSONAS[p].name}</Text>
            </View>
            {on && <LucideIcon name="Check" className="h-5 w-5 text-primary" />}
          </Pressable>
        );
      })}
    </View>
  );
}
