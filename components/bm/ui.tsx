import React, { useMemo, useRef, useState, useEffect } from "react";
import * as SecureStore from "expo-secure-store";
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { vars } from "nativewind";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router, usePathname, type Href } from "expo-router";
import { Text as BaseText, TextClassContext } from "~/components/ui/text";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import LucideIcon, { IconName } from "~/lib/icons/LucideIcon";
import { useTheme } from "~/theming/ThemeProvider";
import { errorMessage } from "~/lib/bm/client";
import { recordPerformance } from "~/lib/bm/performance";
import { getPerformanceMode, usePerformanceMode } from "~/lib/bm/adaptive-performance";
import { flattenText, requestQuote } from "~/lib/bm/quote-store";
import { R, ROOT_PATHS } from "~/lib/bm/routes";
import { useBM } from "~/lib/bm/provider";

// Native feedback starts on touch; actions still run only on a completed press.
const nativeRipple = Platform.OS === "android" ? { color: "#80808044", foreground: true } : undefined;
/**
 * Themed text. `quote` makes it long-pressable (500 ms) to ask the partner about these exact
 * words; pass a string to name where it lives (e.g. "Good Girl › Morning routine"). Only use it
 * on content text that isn't inside another pressable — the text takes the touch.
 */
export function Text({
  className,
  quote,
  ...props
}: React.ComponentProps<typeof BaseText> & { quote?: boolean | string }) {
  const inherited = React.useContext(TextClassContext);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ask = () =>
    requestQuote({
      excerpt: flattenText(props.children),
      where: typeof quote === "string" ? quote : undefined,
    });
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  // RN Text long-presses after 500 ms natively; react-native-web Text has no long press, so
  // time it from the responder events there (a scroll takes the responder and cancels it).
  const quoteProps = !quote
    ? {}
    : Platform.OS === "web"
      ? {
          selectable: false,
          onStartShouldSetResponder: () => true,
          onResponderGrant: () => {
            cancel();
            timer.current = setTimeout(() => {
              timer.current = null;
              ask();
            }, 500);
          },
          onResponderRelease: cancel,
          onResponderTerminate: cancel,
          onResponderTerminationRequest: () => true,
        }
      : { onLongPress: ask, suppressHighlighting: true };
  return (
    <BaseText
      {...quoteProps}
      className={[
        !inherited &&
        !className?.match(
          /text-(?:primary|secondary|tertiary|muted|destructive|success|warning|accent|foreground|ribbon)[a-z-]*/,
        )
          ? "text-foreground"
          : undefined,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
}
export function Action({
  label,
  onPress,
  disabled = false,
  secondary = false,
  danger = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  /** Outlined in the destructive color — for leaving, deleting and other irreversible steps. */
  danger?: boolean;
  icon?: IconName;
}) {
  return (
    <Button
      disabled={disabled}
      variant={secondary || danger ? "outline" : "default"}
      className={
        "h-auto min-h-12 rounded-full gap-2 px-5 py-3" + (danger ? " border-destructive/60" : "")
      }
      onPress={onPress}
    >
      {icon && (
        <LucideIcon
          name={icon}
          className={
            danger
              ? "h-4 w-4 text-destructive"
              : secondary
                ? "h-4 w-4 text-foreground"
                : "h-4 w-4 text-primary-foreground"
          }
        />
      )}
      <Text
        className={
          "flex-shrink text-center web:whitespace-normal" + (danger ? " text-destructive" : "")
        }
        style={styles.actionLabel}
      >
        {label}
      </Text>
    </Button>
  );
}
export function Card({ children, glow = false }: { children: React.ReactNode; glow?: boolean }) {
  return (
    <View
      className={
        glow
          ? "rounded-3xl border border-border bg-secondary p-5 gap-3"
          : "rounded-2xl border border-border bg-card p-5 gap-3"
      }
    >
      {children}
    </View>
  );
}
/** A quiet group of links; each row remains a generous touch target. */
export function MenuGroup({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children);
  return (
    <View className="overflow-hidden rounded-2xl border border-border bg-card">
      {rows.map((child, index) => (
        <View key={index} className={index ? "border-t border-border" : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
}
export function NavigationRow({
  title,
  subtitle,
  icon,
  onPress,
  disabled = false,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  onPress: () => void;
  /** Shown but locked: dimmed, not pressable, a lock in place of the chevron. */
  disabled?: boolean;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={
        "min-h-16 flex-row items-center gap-3 px-4 py-4 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring" +
        (disabled ? " opacity-50" : " active:bg-muted web:hover:bg-muted")
      }
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
        <LucideIcon name={icon} className="h-5 w-5 text-secondary-foreground" />
      </View>
      <View className="flex-1 gap-1">
        <Text className="text-h5">{title}</Text>
        {!!subtitle && (
          <Text className="text-caption text-muted-foreground leading-5">{subtitle}</Text>
        )}
      </View>
      <LucideIcon
        name={disabled ? "Lock" : "ChevronRight"}
        className="h-4 w-4 text-muted-foreground"
      />
    </Pressable>
  );
}
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View className="gap-3">
      <View className="flex-row items-end justify-between gap-3">
        <Text accessibilityRole="header" className="flex-1 text-h3">
          {title}
        </Text>
        {!!action && (
          <Pressable
            accessibilityRole="button"
            onPress={action.onPress}
            hitSlop={10}
            className="flex-row items-center gap-1 rounded-full py-1 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
          >
            <Text className="text-h6 text-secondary-foreground">{action.label}</Text>
            <LucideIcon name="ChevronRight" className="h-4 w-4 text-secondary-foreground" />
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}
/** Large lining numerals. Playfair's old-style figures make "0" read as a letter O. */
export function Figure({
  value,
  className,
  size = 30,
}: {
  value: React.ReactNode;
  className?: string;
  size?: number;
}) {
  return (
    <Text
      className={className}
      style={[styles.figure, { fontSize: size, lineHeight: Math.round(size * 1.15) }]}
    >
      {value}
    </Text>
  );
}
/** Compact icon shortcut for grids of quick actions. */
export function QuickTile({
  icon,
  label,
  onPress,
  badge,
  onPressIn,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  badge?: string;
  onPressIn?: () => void;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={onPressIn}
      className="w-[23%] grow items-center gap-2 rounded-2xl py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <View className="h-14 w-14 items-center justify-center rounded-full border border-primary/30 bg-secondary">
        <LucideIcon name={icon} className="h-6 w-6 text-secondary-foreground" />
        {!!badge && (
          <View className="absolute -right-1 -top-1 min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1">
            <Text className="text-[10px] text-primary-foreground" style={styles.figure}>
              {badge}
            </Text>
          </View>
        )}
      </View>
      <Text className="text-center text-caption leading-4 text-foreground" numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}
export type Tile = { icon: IconName; label: string; href: Href; badge?: string };

/** Four-per-row icon shortcuts. Short rows are padded so tiles keep their size and alignment. */
export function TileGrid({ tiles }: { tiles: Tile[] }) {
  const pad = (4 - (tiles.length % 4)) % 4;
  return (
    <View className="flex-row flex-wrap gap-y-1">
      {tiles.map((t) => (
        <QuickTile
          key={t.label}
          icon={t.icon}
          label={t.label}
          badge={t.badge}
          onPressIn={()=>{ if(getPerformanceMode()==="Full" && typeof t.href === "string" && [R.appCentre,R.preferences,R.updates].some(path=>path===t.href)) { try { router.prefetch(t.href); } catch { /* navigation works without prefetch */ } } }}
          onPress={() => router.push(t.href)}
        />
      ))}
      {Array.from({ length: pad }, (_, i) => (
        <View key={"pad" + i} className="w-[23%] grow" />
      ))}
    </View>
  );
}

/** Small icon + text chip for card metadata (when, repeat, points, category). */
export function Meta({
  icon,
  text,
  tone,
}: {
  icon: IconName;
  text: string;
  tone?: "success" | "gold";
}) {
  const color =
    tone === "success"
      ? "text-success"
      : tone === "gold"
        ? "text-tertiary"
        : "text-muted-foreground";
  return (
    <View className="flex-row items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
      <LucideIcon name={icon} className={"h-3.5 w-3.5 " + color} />
      <Text className={"text-caption " + color}>{text}</Text>
    </View>
  );
}

/** Compact pill button for secondary actions on cards (Edit, Replace, Remove). */
export function SmallButton({
  icon,
  label,
  onPress,
  disabled,
  accessibilityLabel,
  danger = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Destructive outline (delete). */
  danger?: boolean;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      className={
        "h-10 flex-row items-center gap-1.5 rounded-full border bg-background/40 px-4 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring" +
        (danger ? " border-destructive/60" : " border-border") +
        (disabled ? " opacity-50" : "")
      }
    >
      <LucideIcon
        name={icon}
        className={"h-4 w-4 " + (danger ? "text-destructive" : "text-foreground")}
      />
      <Text className={"text-h6" + (danger ? " text-destructive" : "")}>{label}</Text>
    </Pressable>
  );
}

/** One actionable line in a to-do list: icon, what to do, an optional count, and a chevron. */
export function TodoRow({
  icon,
  label,
  count,
  urgent,
  href,
}: {
  icon: IconName;
  label: string;
  count?: number;
  urgent?: boolean;
  href: Href;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="button"
      accessibilityLabel={(count ? count + " " : "") + label}
      onPress={() => router.push(href)}
      className="min-h-12 flex-row items-center gap-3 px-4 py-2.5 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <View
        className={
          "h-9 w-9 items-center justify-center rounded-full " +
          (urgent ? "bg-destructive/15" : "bg-secondary")
        }
      >
        <LucideIcon
          name={icon}
          className={"h-4 w-4 " + (urgent ? "text-destructive" : "text-secondary-foreground")}
        />
      </View>
      <Text className="flex-1 text-h6">{label}</Text>
      {!!count && (
        <View
          className={
            "h-6 min-w-6 items-center justify-center rounded-full px-1.5 " +
            (urgent ? "bg-destructive" : "bg-primary")
          }
        >
          <Text className="text-[11px] text-primary-foreground" style={styles.figure}>
            {String(count)}
          </Text>
        </View>
      )}
      <LucideIcon name="ChevronRight" className="h-4 w-4 text-muted-foreground" />
    </Pressable>
  );
}
/** Half-width card link: icon, title and a short caption. Place two or three in a row. */
export function LinkTile({
  icon,
  title,
  caption,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  title: string;
  caption?: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      className="flex-1 gap-3 rounded-2xl border border-border bg-card p-4 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      <View className="h-10 w-10 items-center justify-center rounded-full border border-primary/30 bg-secondary">
        <LucideIcon name={icon} className="h-5 w-5 text-secondary-foreground" />
      </View>
      <View className="gap-0.5">
        <Text className="text-h6">{title}</Text>
        {!!caption && (
          <Text className="text-caption leading-4 text-muted-foreground">{caption}</Text>
        )}
      </View>
    </Pressable>
  );
}
/** On/off switch matching the app's pill style. */
/**
 * Finished things leave the list (owner's decision, 2026-10-23): one folded "Done · n" row holds
 * them, so menus only show what's still to do. Renders nothing when there's nothing done.
 */
export function DoneFold({
  label = "Done",
  count,
  open,
  onToggle,
  children,
}: {
  label?: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <MenuGroup>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label + ", " + count}
        onPress={onToggle}
        className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-inset web:focus-visible:ring-ring"
      >
        <LucideIcon name="CircleCheck" className="h-5 w-5 text-success" />
        <Text className="flex-1 text-h6">{label + " · " + count}</Text>
        <LucideIcon
          name={open ? "ChevronUp" : "ChevronDown"}
          className="h-5 w-5 text-muted-foreground"
        />
      </Pressable>
      {open && <View className="gap-2 px-3 pb-3">{children}</View>}
    </MenuGroup>
  );
}

export function Toggle({
  value,
  onPress,
  label,
  disabled = false,
}: {
  value: boolean;
  onPress: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Pressable android_ripple={nativeRipple}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      className={
        "h-8 w-14 justify-center rounded-full px-1 web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (value ? "bg-primary items-end" : "bg-input items-start") +
        (disabled ? " opacity-50" : "")
      }
    >
      <View className="h-6 w-6 rounded-full bg-background" />
    </Pressable>
  );
}
/** Visible tabs and entry screens have no back arrow; Penance has its own visible tab. */
export function useIsRoot() {
  return ROOT_PATHS.has(usePathname());
}
/** Back arrow pinned to the top of inner screens. Hidden on tabs and entry screens. */
/**
 * The Lair's refresh button. Re-reads everything from the server now: who you are, every data set on screen and all record
 * tables. Spins until the answers are back.
 */
export function RefreshButton() {
  const bm = useBM();
  const { theme } = useTheme();
  const [busy, setBusy] = useState(false);
  // Nothing to re-read before signing in (welcome, login, sign-up).
  if (!bm.session) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? "Refreshing" : "Refresh"}
      accessibilityState={{ busy }}
      disabled={busy}
      hitSlop={8}
      onPress={() => {
        setBusy(true);
        void bm.refresh({ full: true }).finally(() => setBusy(false));
      }}
      className="h-10 w-10 items-center justify-center rounded-full border border-border bg-card/80 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
    >
      {busy ? (
        <ActivityIndicator size="small" color={theme.colors.foreground} />
      ) : (
        <LucideIcon name="RefreshCw" className="h-5 w-5 text-foreground" />
      )}
    </Pressable>
  );
}

export function BackBar() {
  if (useIsRoot()) return null;
  return (
    <View className="w-full max-w-2xl self-center px-3 pt-2">
      <Pressable android_ripple={nativeRipple}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={8}
        onPress={() => (router.canGoBack() ? router.back() : router.replace(R.home))}
        className="h-10 w-10 items-center justify-center rounded-full border border-border bg-card/80 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <LucideIcon name="ChevronLeft" className="h-5 w-5 text-foreground" />
      </Pressable>
    </View>
  );
}
/** Soft candlelight glow pinned behind a screen's content. Purely decorative. */
export function Glow() {
  return (
    <View className="absolute inset-0 overflow-hidden pointer-events-none">
      <View className="absolute -top-40 -right-32 h-96 w-96 rounded-full bg-primary/15 web:blur-3xl" />
      <View className="absolute -top-24 -left-40 h-80 w-80 rounded-full bg-primary/10 web:blur-3xl" />
    </View>
  );
}
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <Text className="text-caption tracking-[1.5px] uppercase text-tertiary">{children}</Text>;
}
export function Field({
  label,
  value,
  onChange,
  secret = false,
  multiline = false,
  placeholder,
  keyboard = "default",
  maxLength = 160,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  secret?: boolean;
  multiline?: boolean;
  placeholder?: string;
  keyboard?: "default" | "email-address" | "numeric";
  maxLength?: number;
}) {
  return (
    <View className="gap-2">
      <Text className="text-h6 text-foreground leading-5">{label}</Text>
      <Input
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        secureTextEntry={secret}
        multiline={multiline}
        autoCapitalize="none"
        autoCorrect={!secret && keyboard === "default"}
        keyboardType={keyboard}
        maxLength={maxLength}
        placeholder={placeholder}
        className={multiline ? "min-h-28 rounded-2xl bg-card py-3" : "h-12 rounded-2xl bg-card"}
        textAlignVertical={multiline ? "top" : "center"}
      />
    </View>
  );
}
export function ErrorBox({ message }: { message: string }) {
  return message ? (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="text-body text-destructive leading-6"
    >
      {message}
    </Text>
  ) : null;
}
export function Hint({ children }: { children: React.ReactNode }) {
  return <Text className="text-body text-muted-foreground leading-6">{children}</Text>;
}
export function Heading({
  title,
  subtitle,
  icon,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  eyebrow?: string;
}) {
  return (
    <View className="gap-2 mb-1">
      {!!icon && (
        <View className="h-10 w-10 rounded-full border border-primary/25 bg-secondary items-center justify-center">
          <LucideIcon name={icon} className="h-5 w-5 text-secondary-foreground" />
        </View>
      )}
      {!!eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <Text accessibilityRole="header" className="text-h1 text-foreground leading-[40px]">
        {title}
      </Text>
      {!!subtitle && <Hint>{subtitle}</Hint>}
    </View>
  );
}
type MenuWidget = { id: string; title: string; icon: IconName; href: Href };
const MENU_WIDGETS: MenuWidget[] = [
  { id: "accountability", title: "Accountability", icon: "ClipboardCheck", href: R.accountability },
  { id: "for-him", title: "For Him", icon: "Gift", href: R.favours },
  { id: "family", title: "Family planning", icon: "HeartHandshake", href: R.familyPlanning },
  { id: "profile", title: "My profile", icon: "Heart", href: R.profile },
  { id: "stranger", title: "Stranger chat", icon: "VenetianMask", href: R.strangerChat },
  { id: "live", title: "Live", icon: "Radio", href: R.live },
  { id: "circle", title: "The Circle", icon: "Orbit", href: R.positions },
  { id: "penance", title: "Penance", icon: "Gavel", href: R.punishments },
  { id: "tasks", title: "Tasks", icon: "ListTodo", href: R.tasks },
  { id: "diary", title: "Diary", icon: "BookHeart", href: R.history },
  { id: "rewards", title: "Rewards", icon: "Gift", href: R.rewards },
  { id: "inbox", title: "Inbox", icon: "Inbox", href: R.notifications },
  { id: "date", title: "Date night", icon: "MoonStar", href: R.dateNight },
  { id: "fantasy", title: "Fantasy", icon: "Sparkles", href: R.fantasy },
  { id: "us", title: "Us", icon: "HeartHandshake", href: R.settings },
  { id: "calendar", title: "Calendar", icon: "CalendarDays", href: R.calendar },
  { id: "settings", title: "Settings", icon: "SlidersHorizontal", href: R.preferences },
];
const LEGACY_DEFAULT_WIDGETS = ["live", "circle", "penance", "diary"];
const DEFAULT_WIDGETS = ["accountability", "live", "circle", "inbox", "date"];
function WidgetDock() {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const [selected, setSelected] = useState<string[]>(DEFAULT_WIDGETS);
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const key = uid ? "brazen.menu-widgets.v1." + uid : "";
  useEffect(() => {
    let alive = true;
    setReady(false);
    setSelected([...DEFAULT_WIDGETS]);
    setEditing(false);
    if (!key) return () => { alive = false; };
    void (async () => {
      try {
        const raw = Platform.OS === "web"
          ? globalThis.localStorage?.getItem(key) ?? null
          : await SecureStore.getItemAsync(key);
        if (!alive) return;
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter((id): id is string =>
              typeof id === "string" && MENU_WIDGETS.some((widget) => widget.id === id)
            );
            const wasPreviousDefault =
              valid.length === LEGACY_DEFAULT_WIDGETS.length &&
              valid.every((id, index) => id === LEGACY_DEFAULT_WIDGETS[index]);
            setSelected(wasPreviousDefault ? [...DEFAULT_WIDGETS] : [...new Set(valid)]);
          }
        }
      } catch {
        // A storage failure leaves the useful default shortcuts available.
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => { alive = false; };
  }, [key]);
  const persist = (next: string[]) => {
    setSelected(next);
    if (!key) return;
    const raw = JSON.stringify(next);
    try {
      if (Platform.OS === "web") globalThis.localStorage?.setItem(key, raw);
      else void SecureStore.setItemAsync(key, raw).catch(() => undefined);
    } catch {
      // Keep the layout usable for this session if device storage is unavailable.
    }
  };
  const move = (id: string, offset: number) => {
    const from = selected.indexOf(id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= selected.length) return;
    const next = [...selected];
    [next[from], next[to]] = [next[to], next[from]];
    persist(next);
  };
  if (!uid || !ready) return null;
  const tiles = selected.map((id) => MENU_WIDGETS.find((w) => w.id === id)).filter((w): w is MenuWidget => !!w);
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Eyebrow>YOUR SHORTCUTS</Eyebrow>
        <Pressable accessibilityRole="button" onPress={() => setEditing(true)} className="flex-row items-center gap-1 rounded-full border border-primary/30 bg-secondary/70 px-3 py-1.5">
          <LucideIcon name="PanelsTopLeft" className="h-3.5 w-3.5 text-secondary-foreground" />
          <Text className="text-caption text-secondary-foreground">Edit widgets</Text>
        </Pressable>
      </View>
      {tiles.length ? (
        <TileGrid tiles={tiles.map((w) => ({ icon: w.icon, label: w.title, href: w.href }))} />
      ) : (
        <Text className="text-caption text-muted-foreground">No shortcuts selected. Add widgets to build your menu.</Text>
      )}
      <Sheet open={editing} onClose={() => setEditing(false)} title="Build your menu" eyebrow="PERSONAL WIDGETS">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="text-caption text-muted-foreground">{selected.length} of {MENU_WIDGETS.length} shortcuts enabled</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset menu to default shortcuts"
            onPress={() => persist([...DEFAULT_WIDGETS])}
            className="flex-row items-center gap-1 rounded-full px-2 py-1 active:bg-muted"
          >
            <LucideIcon name="RotateCcw" className="h-3.5 w-3.5 text-secondary-foreground" />
            <Text className="text-caption text-secondary-foreground">Reset</Text>
          </Pressable>
        </View>
        <Hint>Turn each shortcut on or off, then use the arrows to arrange your menu. Changes are saved for your account on this device.</Hint>
        <View className="gap-2 pb-3">
          {MENU_WIDGETS.map((widget) => {
            const active = selected.includes(widget.id);
            const index = selected.indexOf(widget.id);
            return (
              <View key={widget.id} className="flex-row items-center gap-2 rounded-2xl border border-border bg-card p-3">
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
                  <LucideIcon name={widget.icon} className="h-5 w-5 text-secondary-foreground" />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text className="text-h6">{widget.title}</Text>
                  <Text className="text-caption text-muted-foreground">{active ? "Shown in your shortcut dock" : "Hidden from your shortcut dock"}</Text>
                </View>
                {active && (
                  <View className="flex-row gap-1">
                    <SmallButton icon="ChevronUp" label="Up" disabled={index === 0} onPress={() => move(widget.id, -1)} />
                    <SmallButton icon="ChevronDown" label="Down" disabled={index === selected.length - 1} onPress={() => move(widget.id, 1)} />
                  </View>
                )}
                <Toggle
                  value={active}
                  label={"Show " + widget.title}
                  onPress={() => persist(active ? selected.filter((id) => id !== widget.id) : [...selected, widget.id])}
                />
              </View>
            );
          })}
        </View>
        <Action label="Save my menu" onPress={() => setEditing(false)} icon="Check" />
      </Sheet>
    </View>
  );
}

export function Page({
  children,
  scrollRef,
}: {
  children: React.ReactNode;
  /** For screens that scroll to a section (e.g. the Lair's "In the moment"). */
  scrollRef?: React.Ref<ScrollView>;
}) {
  const inner = !useIsRoot();
  const pathname = usePathname();
  return (
    <SafeAreaView edges={["top", "left", "right"]} className="flex-1 bg-background">
      <Glow />
      <BackBar />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerClassName={
            (inner ? "pt-3" : "pt-6") + " px-5 pb-12 gap-5 w-full max-w-2xl self-center"
          }
        >
          {pathname === R.home && <WidgetDock />}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export function Busy() {
  const { theme } = useTheme();
  return (
    <View className="p-8 items-center gap-3">
      <ActivityIndicator color={theme.colors.primary} />
      <Hint>Dimming the lights…</Hint>
    </View>
  );
}
/** Loading placeholder shaped like the content (never an empty state while data is pending). */
export function Skeleton({ rows = 3, lines = 2 }: { rows?: number; lines?: number }) {
  const pulse = useRef(new Animated.Value(0.45)).current;
  const performanceMode = usePerformanceMode();
  React.useEffect(() => {
    if (performanceMode === "Lightweight") { pulse.setValue(0.75); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 700,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          useNativeDriver: Platform.OS !== "web",
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, performanceMode]);
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[styles.skeleton, { opacity: pulse }]}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} className="gap-2.5 rounded-3xl border border-border bg-card p-5">
          <View className="h-4 w-1/2 rounded-full bg-muted" />
          {Array.from({ length: lines }).map((__, j) => (
            <View
              key={j}
              className={"h-3 rounded-full bg-muted " + (j === lines - 1 ? "w-2/3" : "w-full")}
            />
          ))}
        </View>
      ))}
    </Animated.View>
  );
}
/**
 * A screen's data on its way (contract A5: never a zero or an empty list before the server has
 * answered): the skeleton, or what went wrong with a way to try again.
 */
export function Loading({
  error,
  onRetry,
  rows = 3,
}: {
  error?: string;
  onRetry?: () => Promise<void> | void;
  rows?: number;
}) {
  const a = useAction();
  if (!error) return <Skeleton rows={rows} />;
  return (
    <View className="gap-3">
      <ErrorBox message={error} />
      {!!onRetry && (
        <Action
          label={a.busy ? "Trying again…" : "Try again"}
          icon="RotateCcw"
          disabled={a.busy}
          onPress={() => void a.run(async () => await onRetry())}
        />
      )}
    </View>
  );
}
export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const run = React.useCallback(async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    const started = Date.now();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const syncStarted = Date.now();
      let pending: Promise<void>;
      try { pending = task(); }
      finally { recordPerformance("interaction:action-sync", Date.now() - syncStarted); }
      await pending;
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      recordPerformance("interaction:action", Date.now() - started);
      lock.current = false;
      setBusy(false);
    }
  }, []);
  const clear = React.useCallback(() => {
    setError("");
    setMessage("");
  }, []);
  return React.useMemo(() => ({ busy, error, message, setMessage, run, clear }), [busy, error, message, run, clear]);
}
export function Choice({
  label,
  choices,
  value,
  onChange,
  row = false,
  display,
}: {
  label: string;
  choices: string[];
  value: string;
  onChange: (v: string) => void;
  /** Single swipeable line with the label kept for screen readers only — for list filters. */
  row?: boolean;
  /** Optional display text for a value; the stored value stays unchanged. */
  display?: (v: string) => string;
}) {
  // A swipeable row keeps the chosen chip in view (e.g. a link that opens the last tab).
  const scroller = useRef<ScrollView>(null);
  const spots = useRef<Record<string, { x: number; width: number }>>({});
  const view = useRef({ width: 0, offset: 0 });
  const reveal = (animated: boolean) => {
    const spot = spots.current[value];
    const { width, offset } = view.current;
    if (!row || !spot || !width) return;
    const left = spot.x - 20;
    const right = spot.x + spot.width + 20;
    if (left < offset) scroller.current?.scrollTo({ x: Math.max(0, left), animated });
    else if (right > offset + width) scroller.current?.scrollTo({ x: right - width, animated });
  };
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  React.useEffect(() => revealRef.current(true), [value]);
  const chips = choices.map((x) => {
    const text = display ? display(x) : x;
    return (
      <Button
        key={x}
        variant={x === value ? "default" : "outline"}
        onPress={() => onChange(x)}
        onLayout={
          row
            ? (e) => {
                spots.current[x] = {
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width,
                };
                if (x === value) revealRef.current(false);
              }
            : undefined
        }
        className="h-10 rounded-full px-4"
        accessibilityLabel={row ? label + ": " + text : undefined}
        accessibilityState={{ selected: x === value }}
      >
        <Text className="text-h6">{text.charAt(0).toUpperCase() + text.slice(1)}</Text>
      </Button>
    );
  });
  if (row)
    return (
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={64}
        onLayout={(e) => {
          view.current.width = e.nativeEvent.layout.width;
          revealRef.current(false);
        }}
        onScroll={(e) => {
          view.current.offset = e.nativeEvent.contentOffset.x;
        }}
        className="-mx-5 flex-grow-0"
        contentContainerClassName="gap-2 px-5"
      >
        {chips}
      </ScrollView>
    );
  return (
    <View className="gap-2">
      <Text className="text-h6">{label}</Text>
      <View className="flex-row flex-wrap gap-2">{chips}</View>
    </View>
  );
}
/** Pill switch between two to four views of one screen (Us's three sides, Baby names' views). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { key: T; label: string }[];
}) {
  return (
    <View
      accessibilityRole="tablist"
      className="flex-row gap-1 rounded-full border border-border bg-card p-1"
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={
              "min-h-11 flex-1 items-center justify-center rounded-full px-2 py-2 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
              (on ? "bg-primary" : "active:bg-muted web:hover:bg-muted")
            }
          >
            <Text
              className={
                "text-center text-h6 " + (on ? "text-primary-foreground" : "text-foreground")
              }
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
/** "Today 9:30 PM", "Tomorrow 8:00 AM", "Yesterday …", otherwise "Mon 14 Oct". */
export function formatWhen(iso: string) {
  const d = new Date(iso);
  const key = (x: Date) => x.toLocaleDateString("en-CA");
  const clock = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const diff = Math.round(
    (new Date(key(d)).getTime() - new Date(key(new Date())).getTime()) / 864e5,
  );
  if (diff === 0) return "Today " + clock;
  if (diff === 1) return "Tomorrow " + clock;
  if (diff === -1) return "Yesterday " + clock;
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
/** Date only, for day-level records: "Today" / "Yesterday" / "Sat 10 Oct". Accepts YYYY-MM-DD. */
export function formatDay(value: string) {
  const when = formatWhen(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T12:00:00" : value);
  return when.replace(/^(Today|Tomorrow|Yesterday) .*$/, "$1");
}
export function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
/**
 * "+10" / "−20" that floats up and fades beside a balance whenever it changes while on screen,
 * so points visibly land. Silent on first render.
 */
export function BalanceDelta({ value }: { value: number }) {
  const last = useRef<number | null>(null);
  const [delta, setDelta] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    const prev = last.current;
    last.current = value;
    if (prev === null || prev === value) return;
    setDelta(value - prev);
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 2200, useNativeDriver: true }).start(() =>
      setDelta(0),
    );
  }, [value, anim]);
  if (!delta) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        opacity: anim.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 1, 0] }),
        transform: [
          { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [6, -14] }) },
        ],
      }}
    >
      <Text
        className={delta > 0 ? "text-h5 text-success" : "text-h5 text-tertiary"}
        style={styles.figure}
      >
        {(delta > 0 ? "+" : "−") + Math.abs(delta)}
      </Text>
    </Animated.View>
  );
}
/** "1 body part", "3 body parts" — use for every count shown to people. */
export function plural(n: number, one: string, many = one + "s") {
  return n + " " + (n === 1 ? one : many);
}
/** Flirty display names for each assignment kind. Database values stay habit/reward/punishment/note. */
export const KIND_LABEL: Record<string, { one: string; many: string }> = {
  habit: { one: "Good Girl task", many: "Good Girl" },
  reward: { one: "reward", many: "Rewards" },
  punishment: { one: "penance", many: "Penance" },
  note: { one: "love note", many: "Love notes" },
};

const styles = StyleSheet.create({
  actionLabel: { flexShrink: 1, maxWidth: "100%" },
  figure: { fontFamily: "Inter_600SemiBold", fontVariant: ["tabular-nums"] },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  skeleton: { gap: 12 },
});

/** RN `Modal` renders outside ThemeProvider's view on web; re-apply the theme variables inside it. */
export function useThemeVars() {
  const { theme } = useTheme();
  return useMemo(() => {
    const out: Record<string, string> = {};
    Object.entries(theme.colors).forEach(([k, v]) => {
      if (typeof v === "string" && v.startsWith("hsl("))
        out[k] = v.replace("hsl(", "").replace(")", "");
    });
    Object.entries(theme.typography).forEach(([item, values]) => {
      Object.entries(values ?? {}).forEach(([k, v]) => {
        if (v !== undefined) out[item + "-" + k] = String(v);
      });
    });
    return vars(out);
  }, [theme]);
}
/** Slide-up sheet with a title and scrollable body. Tap outside or the X to close. */
export function Sheet({
  open,
  onClose,
  title,
  eyebrow,
  children,
  maxHeight = 0.82,
  locked = false,
  scrollKey,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: React.ReactNode;
  maxHeight?: number;
  /** Can't be dismissed (no X, no tap-outside, no back); the content must close it. */
  locked?: boolean;
  /** When this changes the body scrolls back to the top (views swapped inside one sheet). */
  scrollKey?: string;
}) {
  const scroller = useRef<ScrollView>(null);
  React.useEffect(() => {
    if (scrollKey !== undefined) scroller.current?.scrollTo({ y: 0, animated: false });
  }, [scrollKey]);
  const themeVars = useThemeVars();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={locked ? () => undefined : onClose}
    >
      <View className="flex-1 justify-end bg-black/60" style={themeVars}>
        <Pressable
          accessibilityLabel={locked ? undefined : "Close"}
          className="flex-1"
          onPress={locked ? undefined : onClose}
        />
        <View
          className="w-full max-w-xl self-center rounded-t-[32px] border border-primary/30 bg-background px-5 pt-3"
          style={{ maxHeight: Math.round(height * maxHeight), paddingBottom: insets.bottom + 16 }}
        >
          <View className="mb-2 h-1.5 w-12 self-center rounded-full bg-muted" />
          <View className="mb-3 flex-row items-start justify-between gap-3">
            <View className="flex-1 gap-0.5">
              {!!eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
              <Text accessibilityRole="header" className="text-h3 text-foreground">
                {title}
              </Text>
            </View>
            {!locked && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
                onPress={onClose}
                className="h-9 w-9 items-center justify-center rounded-full bg-muted active:opacity-70"
              >
                <LucideIcon name="X" className="h-4 w-4 text-foreground" />
              </Pressable>
            )}
          </View>
          {/* Shrink to the sheet's max height so long content scrolls instead of being clipped. */}
          <ScrollView
            ref={scroller}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.sheetBody}
            contentContainerClassName="gap-4 pb-2"
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
