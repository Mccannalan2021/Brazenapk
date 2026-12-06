import React from "react";
import { View } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrivateGate } from "~/components/bm/gate";
import { TitlePrompt } from "~/components/bm/title-prompt";
import { MediaDutyHost } from "~/components/bm/media-duty";
import { useTheme } from "~/theming/ThemeProvider";
import LucideIcon from "~/lib/icons/LucideIcon";
import { TABS } from "~/lib/bm/routes";
import { useGuiCopy } from "~/lib/bm/gui-copy";

/**
 * Tab bar from the route registry: Lair, Good Girl, Tasks, Penance, Diary and Us.
 * Rewards stays a hidden destination under Tasks, rather than taking up another bottom-tab slot.
 */
export default function Layout() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const copy = useGuiCopy();
  return (
    <PrivateGate>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.colors.secondaryForeground,
          tabBarInactiveTintColor: theme.colors.mutedForeground,
          // Explicit height so the icon pill and label both fit; the default clips labels on web.
          tabBarStyle: {
            backgroundColor: theme.colors.card,
            borderTopColor: theme.colors.border,
            height: 66 + insets.bottom,
            paddingTop: 6,
            paddingBottom: 6 + insets.bottom,
          },
          tabBarLabelStyle: { fontSize: 10, lineHeight: 14, fontFamily: "Inter_500Medium" },
          tabBarIconStyle: { height: 26 },
          tabBarItemStyle: { minHeight: 52 },
        }}
      >
        {TABS.map((s) => {
          return (
            <Tabs.Screen
              key={s.name}
              name={s.name}
              options={{
                title: copy?.resolveNavigation(s.title) ?? s.title,
                href: s.hidden ? null : undefined,
                tabBarIcon: ({ color, focused }) => (
                  <View
                    className={focused ? "rounded-full bg-secondary px-3 py-0.5" : "px-3 py-0.5"}
                  >
                    <LucideIcon name={s.icon} size={19} color={color} />
                  </View>
                ),
              }}
            />
          );
        })}
      </Tabs>
      <TitlePrompt />
      <MediaDutyHost />
    </PrivateGate>
  );
}
