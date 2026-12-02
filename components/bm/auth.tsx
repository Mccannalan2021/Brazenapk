import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { Action, Card, ErrorBox, Field, Heading, Hint, Page, Text, useAction } from "./ui";
import { SERVER_ASLEEP, assertResult, configured, supabase } from "~/lib/bm/client";
import { takeSignOutNotice, useBM } from "~/lib/bm/provider";
import LucideIcon from "~/lib/icons/LucideIcon";
import { sessionStorageAvailable } from "~/lib/bm/storage";
import { setEntranceHint } from "~/lib/bm/entrance";
import { useTheme } from "~/theming/ThemeProvider";
import { R } from "~/lib/bm/routes";
type Mode = "welcome" | "login" | "signup" | "reset" | "change";
type Entrance = "husband" | "wife";
// Entrance is transient wording only — it never sets backend roles.
function copyFor(mode: Mode, entrance: Entrance | null) {
  const eyebrow =
    entrance === "husband"
      ? "The husband’s entrance"
      : entrance === "wife"
        ? "The wife’s entrance"
        : "";
  if (mode === "signup")
    return {
      eyebrow,
      title: "Create your account",
      subtitle:
        entrance === "husband"
          ? "New here? Make your account first. Next you’ll set up your private world and get a code to give your wife."
          : entrance === "wife"
            ? "New here? Make your account first. Next you’ll enter the code your husband gives you to link with him."
            : "New here? Make your account first, then link up with your spouse. No fine print.",
    };
  if (mode === "reset")
    return {
      eyebrow,
      title: "Lost your key?",
      subtitle: "We’ll slip a secret link into your inbox.",
    };
  if (mode === "change")
    return {
      eyebrow: "",
      title: "A new secret",
      subtitle: "Make it one only you know. (Not your safeword.)",
    };
  return {
    eyebrow,
    title:
      entrance === "husband"
        ? "Welcome back, husband."
        : entrance === "wife"
          ? "Welcome back, wife."
          : "Log in",
    subtitle:
      entrance === "husband"
        ? "Log in to the private world you built for the two of you."
        : entrance === "wife"
          ? "Log in. Your place beside your husband is waiting."
          : "Welcome back to Scott.AI.",
  };
}
// Never leave the form spinning: a stalled request ends with a clear, retryable error.
function withTimeout<T>(task: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    task,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
const SLOW = "This is taking too long. Check your connection and try again.";
export function AuthScreen() {
  const { session, refresh } = useBM();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ returnTo?: string }>();
  const returnTo =
    typeof params.returnTo === "string" &&
    params.returnTo.startsWith("/oauth/consent?authorization_id=")
      ? params.returnTo
      : R.root;
  const [mode, setMode] = useState<Mode>(returnTo === R.root ? "welcome" : "login");
  const [entrance, setEntrance] = useState<Entrance | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [adult, setAdult] = useState(false);
  const action = useAction();
  // Shown once after a mutual logout (the shared space was closed by either partner).
  const [closedNotice, setClosedNotice] = useState(() => takeSignOutNotice());
  const url = Linking.useURL();
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void (async () => {
      try {
        const parsed = new URL(url);
        const params = new URLSearchParams(parsed.hash.slice(1));
        const token = params.get("access_token");
        const refreshToken = params.get("refresh_token");
        const code = parsed.searchParams.get("code");
        if (token && refreshToken) {
          assertResult(
            await supabase.auth.setSession({ access_token: token, refresh_token: refreshToken }),
          );
          if (alive) {
            if (params.get("type") === "recovery") setMode("change");
            else router.replace(returnTo as Href);
          }
        } else if (code) {
          assertResult(await supabase.auth.exchangeCodeForSession(code));
          if (alive) setMode("change");
        }
      } catch (e) {
        if (alive)
          action.setMessage(
            e instanceof Error ? e.message : "This sign-in link could not be opened.",
          );
      }
    })();
    return () => {
      alive = false;
    };
  }, [returnTo, url]);
  useEffect(() => {
    if (returnTo !== R.root) setMode("login");
  }, [returnTo]);
  // Each auth screen starts clean: no carried-over values, errors or notices.
  function go(next: Mode) {
    setMode(next);
    setEmail("");
    setPassword("");
    setConfirmation("");
    setAdult(false);
    action.clear();
  }
  function redirectUrl() {
    return Platform.OS === "web" ? globalThis.location.origin + "/auth" : Linking.createURL("auth");
  }
  async function submit() {
    if (!configured)
      throw new Error(
        "Account creation and login are not configured for this version of the app. The published Supabase connection needs to be set up.",
      );
    if (mode !== "change" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      throw new Error("That email looks made up. Try a real one.");
    if (["signup", "change"].includes(mode)) {
      if (password.length < 8) throw new Error("At least 8 characters, please. Size matters here.");
      if (password !== confirmation) throw new Error("Those passwords don’t match. Focus.");
    }
    if (mode === "signup") {
      if (!adult) throw new Error("This place is strictly for adults. Confirm you’re 18 or older.");
      const response = await withTimeout(
        supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectUrl() },
        }),
        15000,
        SLOW,
      );
      if (response.error) {
        if (["user_already_exists", "email_exists"].includes(response.error.code || ""))
          throw new Error(
            "Someone’s eager — this email already has an account. Log in, or reset your password.",
          );
        if (response.error.status === 429)
          throw new Error("Easy, tiger. Too many attempts — give it a few minutes.");
        throw response.error;
      }
      const result = response.data;
      setPassword("");
      setConfirmation("");
      if (!result.session)
        action.setMessage(
          "Check your email to confirm your account, then come back and log in. We’ll wait.",
        );
      else {
        setEntranceHint(entrance);
        await refresh();
        router.replace(returnTo as Href);
      }
    }
    if (mode === "login") {
      if (!password) throw new Error("Password, please. Don’t be shy.");
      const result = await withTimeout(
        supabase.auth.signInWithPassword({ email: email.trim(), password }),
        10000,
        SLOW,
      );
      if (result.error) {
        if (result.error.status === 429)
          throw new Error("Easy, tiger. Too many attempts — give it a few minutes.");
        if ((result.error.status ?? 0) >= 500)
          throw new Error(SERVER_ASLEEP.replace(" We’ll keep trying.", " Try again in a minute."));
        if (
          result.error.code === "invalid_credentials" ||
          /invalid login/i.test(result.error.message)
        )
          throw new Error(
            "That email and password don’t match. Try again, or reset your password.",
          );
        throw new Error(result.error.message);
      }
      setPassword("");
      setEntranceHint(entrance);
      await refresh();
      router.replace(returnTo as Href);
    }
    if (mode === "reset") {
      assertResult(
        await withTimeout(
          supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectUrl() }),
          15000,
          SLOW,
        ),
      );
      action.setMessage(
        "If that email’s on our list, a reset link is already sliding into your inbox.",
      );
    }
    if (mode === "change") {
      if (!session) throw new Error("Open the reset link from your email first.");
      assertResult(await supabase.auth.updateUser({ password }));
      setPassword("");
      setConfirmation("");
      action.setMessage("New password set. Try to remember this one.");
      setMode("login");
      router.replace(returnTo as Href);
    }
  }
  const welcome = mode === "welcome";
  const copy = copyFor(mode, entrance);
  return (
    <Page>
      <View className="flex-row items-center justify-between py-2">
        <Text className="text-h6 tracking-widest text-muted-foreground">Scott.AI</Text>
        <LucideIcon name="LockKeyhole" className="h-5 w-5 text-muted-foreground" />
      </View>
      <View className={welcome ? "h-3" : "h-1"} />
      {!configured && (
        <ErrorBox message="This version is missing its secure account connection. Account creation and login need to be configured before you can continue." />
      )}
      {!!closedNotice && (
        <Card>
          <View className="flex-row items-start gap-3">
            <LucideIcon name="ShieldCheck" className="h-5 w-5 text-secondary-foreground" />
            <Text className="flex-1 text-body leading-6">{closedNotice}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              hitSlop={10}
              onPress={() => setClosedNotice("")}
            >
              <LucideIcon name="X" className="h-4 w-4 text-muted-foreground" />
            </Pressable>
          </View>
        </Card>
      )}
      {Platform.OS === "web" && !sessionStorageAvailable() && (
        <Hint>
          Your browser blocks saved sign-in storage. You can still use this tab, but you may need to
          log in again after closing or reloading it.
        </Hint>
      )}
      {welcome ? (
        <>
          <View className="h-16 w-16 rounded-full border border-primary/50 bg-secondary items-center justify-center">
            <LucideIcon name="Flame" className="h-7 w-7 text-secondary-foreground" />
          </View>
          <Heading
            title="Welcome to Scott.AI."
            subtitle="A private world for the two of you. How will you step inside?"
          />
          <Card glow>
            <Text className="text-h3">Are you the husband?</Text>
            <Hint>Your shared world starts here.</Hint>
            <Action
              label="I’m the husband"
              icon="KeyRound"
              onPress={() => {
                setEntrance("husband");
                go("login");
              }}
            />
          </Card>
          <Card>
            <Text className="text-h3">Owned by a husband?</Text>
            <Hint>For the wife. Your place beside him, on your terms.</Hint>
            <Action
              label="I’m owned by a husband"
              icon="Heart"
              secondary
              onPress={() => {
                setEntrance("wife");
                go("login");
              }}
            />
          </Card>
          <Hint>
            Consent is the sexiest rule. Either of you can walk away at any time, no questions
            asked.
          </Hint>
        </>
      ) : (
        <>
          <Heading eyebrow={copy.eyebrow} title={copy.title} subtitle={copy.subtitle} />
          {mode !== "change" && (
            <Field
              label="Email"
              keyboard="email-address"
              value={email}
              onChange={setEmail}
              maxLength={254}
              placeholder="you@example.com"
            />
          )}
          {mode !== "reset" && (
            <Field
              label="Password"
              value={password}
              onChange={setPassword}
              secret
              maxLength={128}
            />
          )}
          {["signup", "change"].includes(mode) && (
            <Hint>8+ characters, typed the same way twice. Keep it secret, keep it naughty.</Hint>
          )}
          {["signup", "change"].includes(mode) && (
            <Field
              label="Confirm password"
              value={confirmation}
              onChange={setConfirmation}
              secret
              maxLength={128}
            />
          )}
          {mode === "signup" && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: adult }}
              accessibilityLabel="I’m 18 or older and married to the person I’ll share this with."
              onPress={() => setAdult((x) => !x)}
              className="flex-row items-start gap-3 rounded-2xl border border-border bg-card p-4"
            >
              {/* Inline colours so the tick always repaints on web when the state flips. */}
              <View
                className="mt-0.5 h-6 w-6 items-center justify-center rounded-md border-2"
                style={{
                  backgroundColor: adult ? theme.colors.primary : "transparent",
                  borderColor: adult ? theme.colors.primary : theme.colors.mutedForeground,
                }}
              >
                {adult && (
                  <LucideIcon name="Check" size={16} color={theme.colors.primaryForeground} />
                )}
              </View>
              <Text className="text-body flex-1 leading-6">
                I’m 18 or older and married to the person I’ll share this with.
              </Text>
            </Pressable>
          )}
          <ErrorBox message={action.error} />
          {!!action.message && <Hint>{action.message}</Hint>}
          <Action
            label={
              action.busy
                ? "One sec…"
                : mode === "signup"
                  ? "Create my account"
                  : mode === "reset"
                    ? "Send reset link"
                    : mode === "change"
                      ? "Save new password"
                      : "Log in"
            }
            disabled={action.busy}
            onPress={() => void action.run(submit)}
          />
          {mode === "signup" && (
            <Action
              label="Already have an account? Log in"
              secondary
              disabled={action.busy}
              onPress={() => go("login")}
            />
          )}
          {mode === "login" && (
            <>
              <Action
                label="New here? Create an account"
                secondary
                disabled={action.busy}
                onPress={() => go("signup")}
              />
              <Action
                label="Forgot my password"
                secondary
                disabled={action.busy}
                onPress={() => go("reset")}
              />
            </>
          )}
          {mode === "reset" && (
            <Action
              label="Back to log in"
              secondary
              disabled={action.busy}
              onPress={() => go("login")}
            />
          )}
          <Action
            label="Back to welcome"
            secondary
            disabled={action.busy}
            onPress={() => {
              setEntrance(null);
              go("welcome");
            }}
          />
        </>
      )}
      <Text className="text-caption text-muted-foreground text-center mt-6">
        Scott.AI · ONE HUSBAND · ONE WIFE
      </Text>
    </Page>
  );
}
