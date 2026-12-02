import React from "react";
import { View } from "react-native";
import Constants from "expo-constants";
import { Card, Eyebrow, Heading, Page, Text, formatDay } from "./ui";
import LucideIcon from "~/lib/icons/LucideIcon";
import { UPDATES } from "~/lib/bm/updates";

/** /updates (Preferences → What's new): what changed for you, newest first. */
export function UpdatesScreen() {
  const version = Constants.expoConfig?.version;
  return (
    <Page>
      <Heading
        title="What's new"
        subtitle={"Every change you'll notice, newest first." + (version ? " Version " + version + "." : "")}
      />
      {UPDATES.map((u) => (
        <Card key={u.date}>
          <Eyebrow>{formatDay(u.date)}</Eyebrow>
          <View className="gap-2.5">
            {u.items.map((item) => (
              <View key={item} className="flex-row items-start gap-2.5">
                <LucideIcon name="Sparkle" className="mt-1 h-3.5 w-3.5 text-tertiary" />
                <Text className="flex-1 text-body leading-6">{item}</Text>
              </View>
            ))}
          </View>
        </Card>
      ))}
    </Page>
  );
}
