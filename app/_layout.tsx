import "@/global.css";
import "@/appearance-polyfill";

import {
  Theme as NavigationTheme,
  ThemeProvider as NavigationThemeProvider,
  DefaultTheme as NavigationDefaultTheme,
  DarkTheme as NavigationDarkTheme,
} from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { StatusBar } from "expo-status-bar";
import * as React from "react";
import { Platform, View } from "react-native";
import { useColorScheme } from "@/lib/useColorScheme";
import { ThemeProvider, useTheme } from "@/theming/ThemeProvider";
import darkTheme from "@/theming/themes/dark";
import lightTheme from "@/theming/themes/light";
import {
  useFonts,
  Inter_300Light,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import {
  PlayfairDisplay_600SemiBold,
  PlayfairDisplay_700Bold,
  PlayfairDisplay_700Bold_Italic,
} from "@expo-google-fonts/playfair-display";
import { PortalHost } from "@rn-primitives/portal";
import { WebPortalContext } from "@/components/WebPortalContext";

import { QueryClientProvider } from "@tanstack/react-query";
import { BMProvider, useBM } from "@/lib/bm/provider";
import { GuiCopyProvider } from "@/lib/bm/gui-copy";
import { GuiCopyEditorBar } from "@/components/bm/gui-copy-editor";
import { queryClient } from "@/lib/bm/query";
import { usePushTaps } from "@/lib/bm/push";
import {OptionalHostBoundary} from "@/components/bm/optional-host-boundary";
import {useOptionalStartupPaused} from "@/lib/bm/performance-mode";
import {useMemoryGuardian} from "@/lib/bm/memory-guardian";
import {OfflineSyncHost} from "@/components/bm/offline-sync-host";
import {usePerformanceWatchdog} from "@/lib/bm/performance-watchdog";
import {initializePerformanceMode} from "@/lib/bm/performance-mode";
import { installDiagnostics } from "@/lib/bm/diagnostics";
import { QuoteHost } from "@/components/bm/quote";
import { PresenceBeacon } from "@/components/bm/presence";
import { ReminderKeeper } from "@/components/bm/reminders";
import { DeadlineLockGuard } from "@/components/bm/deadline-lock-guard";
import { DeadlineAlarmKeeper } from "@/components/bm/deadline-alarm-keeper";
import { PartnerGreeting } from "@/components/bm/partner-greeting";
import { UnreadBadge } from "@/components/bm/badge";
import { CastBridge } from "@/components/bm/cast-bridge";
import { STACK_SCREENS } from "@/lib/bm/routes";
import * as SplashScreen from "expo-splash-screen";

SplashScreen.preventAutoHideAsync();
// Remember recent client errors and failed requests for Log a Bug reports.
installDiagnostics();

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from "expo-router";

function PushHost() {
  const bm = useBM();
  usePushTaps({
    ready: bm.ready && (!bm.session || bm.loaded),
    uid: bm.session?.user.id,
    rid: bm.relationship?.relationship_id,
  });
  return null;
}

function RootContent() {
  usePerformanceWatchdog();
  React.useEffect(()=>{void initializePerformanceMode();},[]);
  useMemoryGuardian();
  const optionalPaused=useOptionalStartupPaused();
  const [optionalReady,setOptionalReady]=React.useState(false);
  React.useEffect(()=>{const id=setTimeout(()=>setOptionalReady(true),800);return()=>clearTimeout(id);},[]);
  const hasMounted = React.useRef(false);
  const [portalContainer, setPortalContainer] = React.useState<View | null>(null);
  const { isDarkColorScheme, setColorScheme } = useColorScheme();
  React.useEffect(() => {
    setColorScheme("dark");
  }, []);
  const { theme, setTheme } = useTheme();
  const [isColorSchemeLoaded, setIsColorSchemeLoaded] = React.useState(false);

  // Load bundled fonts in parallel, but do not hold the first screen behind font IO.
  // React Native uses its fallback font briefly, then re-renders with the custom faces.
  useFonts({
    Inter_300Light,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PlayfairDisplay_600SemiBold,
    PlayfairDisplay_700Bold,
    PlayfairDisplay_700Bold_Italic,
  });
  const navigationTheme: NavigationTheme = React.useMemo(() => {
    const navigationThemeBase = isDarkColorScheme ? NavigationDarkTheme : NavigationDefaultTheme;
    const baseColors = navigationThemeBase.colors;
    return {
      ...navigationThemeBase,
      colors: {
        ...baseColors,
        background: theme.colors.background,
        border: theme.colors.border,
        card: theme.colors.card,
        notification: theme.colors.destructive,
        primary: theme.colors.primary,
        text: theme.colors.foreground,
      },
    };
  }, [theme, isDarkColorScheme]);

  React.useEffect(() => {
    if (isDarkColorScheme && theme.name !== "dark") {
      setTheme("dark");
    }
    if (!isDarkColorScheme && theme.name !== "light") {
      setTheme("light");
    }
  }, [isDarkColorScheme]);

  React.useEffect(() => {
    if (hasMounted.current) {
      return;
    }

    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.classList.add("bg-background");
    }
    setIsColorSchemeLoaded(true);
    hasMounted.current = true;
  }, []);

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    void navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch((error) => {
      console.warn("PWA service worker registration failed", error);
    });
  }, []);

  React.useEffect(() => {
    if (isColorSchemeLoaded) {
      void SplashScreen.hideAsync();
    }
  }, [isColorSchemeLoaded]);

  if (!isColorSchemeLoaded) {
    return null;
  }

  return (
    <WebPortalContext.Provider
      value={{ container: portalContainer as unknown as HTMLElement | null }}
    >
      <NavigationThemeProvider value={navigationTheme}>
        <StatusBar style={isDarkColorScheme ? "light" : "dark"} />
        <QueryClientProvider client={queryClient}>
          <BMProvider>
          <PushHost />
          <OfflineSyncHost />
          <GuiCopyProvider>
          <View className="flex-1">
            <GuiCopyEditorBar />
            <Stack
              screenOptions={{
                headerShown: false,
                // Prefer immediate navigation on Android instead of waiting for a stack animation.
                animation: Platform.OS === "android" ? "none" : "default",
                contentStyle: { backgroundColor: theme.colors.background },
              }}
            >
              <Stack.Screen name="(tabs)" />
              {STACK_SCREENS.map((s) => (
                <Stack.Screen key={s.name} name={s.name} options={{ title: s.title }} />
              ))}
              <Stack.Screen
                name="+not-found"
                options={{
                  headerShown: true,
                  title: "Not found",
                  headerStyle: { backgroundColor: theme.colors.background },
                  headerTintColor: theme.colors.foreground,
                  headerTitleAlign: "center",
                  headerTitleStyle: { fontFamily: theme.typography.h4?.fontFamily },
                }}
              />
            </Stack>
            <QuoteHost />
            <PresenceBeacon />
            <ReminderKeeper />
            <DeadlineLockGuard />
            <DeadlineAlarmKeeper />
            {optionalReady&&!optionalPaused&&<OptionalHostBoundary><PartnerGreeting /></OptionalHostBoundary>}
            <UnreadBadge />
            {Platform.OS !== "web" && optionalReady && !optionalPaused ? <OptionalHostBoundary><CastBridge /></OptionalHostBoundary> : null}
          </View>
          </GuiCopyProvider>
          </BMProvider>
        </QueryClientProvider>
        {
          // View used as a portal container on web
          <View
            // eslint-disable-next-line react-native/no-inline-styles
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              pointerEvents: "none",
            }}
            ref={setPortalContainer}
          />
        }
        {
          // PortalHost used as a portal container on native
          <PortalHost />
        }
      </NavigationThemeProvider>
    </WebPortalContext.Provider>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider initialThemeName="dark" themes={[lightTheme, darkTheme]}>
      <RootContent />
    </ThemeProvider>
  );
}
