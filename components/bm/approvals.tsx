import React, { useEffect } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Heading, Loading, MenuGroup, Page, Section, Text, formatWhen } from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { type NeedsItem, needsHref, useItemParam, useNeedsYou } from "~/lib/bm/approvals";
import { FocusBar } from "./assignments-shared";

/** One waiting item: icon, title, who · when, chevron. Opens the item itself. */
function NeedsRow({ item, icon }: { item: NeedsItem; icon: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title + ". " + item.sub}
      onPress={() => router.push(item.href)}
      className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
        <LucideIcon name={icon} className="h-4 w-4 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-h6" numberOfLines={2}>
          {item.title}
        </Text>
        <Text className="text-caption text-muted-foreground" numberOfLines={2}>
          {item.sub + (item.since ? " · " + formatWhen(item.since) : "")}
        </Text>
      </View>
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}

/**
 * /approvals — everything waiting on you, grouped, oldest first. `?item=<id>` (the server's
 * route for one waiting item) opens that item itself on its own screen.
 */
export function ApprovalsScreen() {
  const n = useNeedsYou();
  const { item, clear } = useItemParam();
  const row = item ? n.rows.find((r) => r.id === item) : undefined;
  const href = row ? needsHref(row, n.husband) : null;
  useEffect(() => {
    if (n.loaded && href) router.replace(href);
  }, [n.loaded, href]);
  const opening = !!item && (!n.loaded || !!href);
  return (
    <Page>
      <Heading
        eyebrow={n.total ? n.total + " waiting" : "All quiet"}
        title="Needs you"
        subtitle={
          n.husband
            ? "Everything " + n.her + " is waiting on you for. Tap one to deal with it."
            : "What " + n.his + " is waiting on you for. Tap one to see it through."
        }
      />
      {!!item && n.loaded && !href && <FocusBar state="handled" onClear={clear} />}
      {!n.loaded || opening ? (
        <Loading error={n.error} onRetry={n.retry} />
      ) : n.sections.length ? (
        n.sections.map((s) => (
          <Section key={s.key} title={s.title + " · " + s.items.length}>
            <MenuGroup>
              {s.items.map((item) => (
                <NeedsRow key={item.key} item={item} icon={s.icon} />
              ))}
            </MenuGroup>
          </Section>
        ))
      ) : (
        <View className="flex-row items-center gap-2">
          <LucideIcon name="CircleCheck" className="h-4 w-4 text-success" />
          <Text className="flex-1 text-body text-muted-foreground">
            {n.husband
              ? "Nothing’s waiting on you. Enjoy it — or give " + n.her + " something to do."
              : "Nothing’s waiting on you. Be good while it lasts."}
          </Text>
        </View>
      )}
    </Page>
  );
}
