import React from "react";
import { FlatList, Pressable, View, type ListRenderItem } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Card, Glow, Hint, Loading, Text } from "./ui";
import LucideIcon, { type IconName } from "~/lib/icons/LucideIcon";
import { usePerformanceMode } from "~/lib/bm/adaptive-performance";

/**
 * The shared list shell for the Diary, Inbox, Love notes and Points history: glow, back arrow,
 * a pull-to-refresh FlatList with a header block, an empty-state hint and an optional footer.
 * `children` render after the list (e.g. a Sheet). Until `status.ready`, only `loadingHeader` and
 * the loading state show — never an empty list or a zero.
 */
export function FeedList<T>({
  status,
  loadingHeader,
  data,
  keyExtractor,
  onRefresh,
  refreshing,
  contentContainerClassName,
  header,
  empty,
  footer,
  renderItem,
  children,
}: {
  status?: { ready: boolean; error: string; retry: () => Promise<void> };
  loadingHeader?: React.ReactNode;
  data: T[];
  keyExtractor: (item: T) => string;
  onRefresh: () => void;
  refreshing: boolean;
  contentContainerClassName: string;
  header: React.ReactNode;
  empty: string;
  footer?: React.ReactElement | null;
  renderItem: ListRenderItem<T>;
  children?: React.ReactNode;
}) {
  const mode = usePerformanceMode();
  const ready = status?.ready ?? true;
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <FlatList<T>
        data={ready ? data : []}
        initialNumToRender={mode === "Lightweight" ? 5 : 8}
        maxToRenderPerBatch={mode === "Lightweight" ? 4 : 8}
        windowSize={mode === "Lightweight" ? 7 : 15}
        keyExtractor={keyExtractor}
        onRefresh={onRefresh}
        refreshing={refreshing}
        showsVerticalScrollIndicator={false}
        contentContainerClassName={contentContainerClassName}
        ListHeaderComponent={<View className="gap-4 mb-4">{ready ? header : loadingHeader}</View>}
        ListEmptyComponent={
          ready ? (
            <Card>
              <Hint>{empty}</Hint>
            </Card>
          ) : (
            <Loading error={status?.error} onRetry={status?.retry} />
          )
        }
        ListFooterComponent={ready ? footer : null}
        renderItem={renderItem}
      />
      {children}
    </SafeAreaView>
  );
}

/** One tidy line in a timeline: icon, title, who/when, optional value on the right. */
export function TimelineRow({
  icon,
  title,
  subtitle,
  trailing,
  quote,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  trailing?: React.ReactNode;
  /** Long-press the title to ask about it. Leave unset when the row sits inside a pressable. */
  quote?: string;
}) {
  return (
    <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
      <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
        <LucideIcon name={icon} className="h-4 w-4 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text quote={quote} className="text-h6" numberOfLines={1}>
          {title}
        </Text>
        {/* Two lines so "who · when" survives next to a points figure on narrow phones. */}
        <Text className="text-caption text-muted-foreground" numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {!!trailing && <View className="shrink-0">{trailing}</View>}
    </View>
  );
}

export function RowButton({
  icon,
  label,
  onPress,
  disabled,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      className={
        "h-9 flex-row items-center gap-1.5 rounded-full border border-border bg-background/40 px-3 active:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (disabled ? " opacity-50" : "")
      }
    >
      <LucideIcon name={icon} className="h-3.5 w-3.5 text-foreground" />
      <Text className="text-caption font-medium">{label}</Text>
    </Pressable>
  );
}
