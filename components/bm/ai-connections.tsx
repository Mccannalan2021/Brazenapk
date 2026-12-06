import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { FunctionsHttpError } from "@supabase/supabase-js";
import {
  Action,
  Card,
  ErrorBox,
  Heading,
  Hint,
  Page,
  Section,
  SmallButton,
  Text,
  useAction,
} from "./ui";
import { supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { AI_PROVIDERS, connectionPlan, mcpEndpoint, type AIProvider } from "~/lib/bm/ai-connect";

type Grant = {
  client_id: string;
  client_name: string;
  scopes: string[];
  created_at: string;
};

const SUPABASE_OAUTH_GUIDE = "https://supabase.com/docs/guides/auth/oauth-server/getting-started";

function isOAuthDisabled(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /oauth server is disabled|feature_disabled/i.test(message);
}

/** Preferences → AI connections: manage OAuth grants and open client-specific setup guides. */
export function AIConnectionsScreen() {
  const bm = useBM();
  const action = useAction();
  const supabaseBase = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "";
  const mcpAddress = mcpEndpoint(supabaseBase);
  const supabaseProjectId = supabaseBase.match(/^https?:\/\/([^.]+)/)?.[1] ?? "";
  const setupPrompt =
    `Please connect to my Scott.AI app through its remote MCP server.\n` +
    `Server address: ${mcpAddress}\n` +
    `Supabase project ID: ${supabaseProjectId}\n\n` +
    "Use the server's OAuth sign-in and discovery flow. I will approve access in Scott.AI. " +
    "Do not ask me for a Supabase password, API key, or service-role key. Once connected, " +
    "confirm that the Scott.AI tools are available. Call app_help to learn the available actions, their inputs and permissions.";
  const [grants, setGrants] = useState<Grant[]>([]);
  const [busy, setBusy] = useState(true);
  const [oauthReady, setOauthReady] = useState(false);
  const [dynamicRegistrationReady, setDynamicRegistrationReady] = useState(false);
  const [mcpReady, setMcpReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [copied, setCopied] = useState<"server" | "project" | "prompt" | null>(null);
  const [setupFeedback, setSetupFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<{
    url: string;
    message: string;
    error: boolean;
  } | null>(null);

  const [connecting, setConnecting] = useState<string | null>(null);
  const userId = bm.session?.user.id;
  const canConnect = !!userId && !!mcpAddress && oauthReady && dynamicRegistrationReady && mcpReady && !busy && !loadError;
  const load = useCallback(async () => {
    if (!userId) { setBusy(false); setGrants([]); return; }
    setBusy(true);
    setLoadError("");
    setDynamicRegistrationReady(false);
    setOauthReady(false);
    setMcpReady(false);
    try {
      const { data, error } = await supabase.auth.oauth.listGrants();
      if (error) throw error;
      setOauthReady(true);
      setNeedsSetup(false);
      setGrants(
        (data ?? []).map((grant) => ({
          client_id: grant.client.id,
          client_name: grant.client.name,
          scopes: grant.scopes,
          created_at: grant.granted_at,
        })),
      );
      if (!supabaseBase) throw new Error("Supabase URL is not configured.");
      const oauthMetadataResponse = await fetch(
        supabaseBase + "/.well-known/oauth-authorization-server/auth/v1",
      );
      if (!oauthMetadataResponse.ok) throw new Error("Couldn’t read OAuth server metadata.");
      const oauthMetadata = (await oauthMetadataResponse.json()) as {
        registration_endpoint?: unknown;
      } | null;
      setDynamicRegistrationReady(typeof oauthMetadata?.registration_endpoint === "string");

      const { data: initialized, error: mcpError } = await supabase.functions.invoke("bm-mcp", {
        body: {
          jsonrpc: "2.0",
          id: "settings-check",
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "scott-ai-settings", version: "1.0.0" },
          },
        },
        headers: { Accept: "application/json, text/event-stream" },
      });
      if (mcpError instanceof FunctionsHttpError && mcpError.context.status === 404) {
        setMcpReady(false);
      } else if (mcpError) {
        throw mcpError;
      } else {
        setMcpReady(
          !!initialized &&
            typeof initialized === "object" &&
            "result" in initialized &&
            !!(initialized as { result?: unknown }).result,
        );
      }
    } catch (error) {
      setGrants([]);
      if (isOAuthDisabled(error)) {
        setOauthReady(false);
        setMcpReady(false);
        setNeedsSetup(true);
      } else {
        setLoadError("Couldn’t check AI connections. Try again when your connection is steadier.");
      }
    } finally {
      setBusy(false);
    }
  }, [supabaseBase, userId]);

  useEffect(() => {
    if (bm.ready) void load();
  }, [bm.ready, load]);

  // A browser/provider may return to the app after OAuth approval. Refresh verified grants,
  // never infer a connection from opening an external URL.
  useEffect(() => {
    if (!bm.ready || !userId) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => sub.remove();
  }, [bm.ready, userId, load]);

  async function revoke(grant: Grant) {
    await action.run(async () => {
      const { error } = await supabase.auth.oauth.revokeGrant({ clientId: grant.client_id });
      if (error) throw error;
      await load();
      action.setMessage(grant.client_name + " is disconnected.");
    });
  }

  async function copyValue(value: string, kind: "server" | "project") {
    if (!value) {
      setSetupFeedback({
        message: "The connection details aren’t configured for this app yet.",
        error: true,
      });
      return;
    }
    try {
      await Clipboard.setStringAsync(value);
      setCopied(kind);
      setSetupFeedback({
        message: kind === "server" ? "Server address copied." : "Supabase project ID copied.",
        error: false,
      });
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setSetupFeedback({
        message: "Copy was blocked. Select the text above and copy it manually.",
        error: true,
      });
    }
  }

  async function copyPrompt() {
    try {
      await Clipboard.setStringAsync(setupPrompt);
      setCopied("prompt");
      setSetupFeedback({
        message: "Setup prompt copied. Paste it into your assistant after adding the server.",
        error: false,
      });
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setSetupFeedback({
        message: "Copy was blocked. Select the prompt and copy it manually.",
        error: true,
      });
    }
  }

  async function openGuide(url: string) {
    setLinkFeedback({ url, message: "Opening the guide…", error: false });
    try {
      await Linking.openURL(url);
      setLinkFeedback({ url, message: "Guide opened. Return here when you’re ready to connect.", error: false });
    } catch {
      setLinkFeedback({
        url,
        message: "Couldn’t open that guide. Check your browser and try again.",
        error: true,
      });
    }
  }

  async function connectProvider(provider: AIProvider) {
    if (!canConnect || connecting) return;
    setConnecting(provider.id);
    setLinkFeedback(null);
    try {
      const plan = connectionPlan(provider, mcpAddress);
      // Start both operations from the tap itself, so browsers can preserve user activation.
      // Only the public endpoint (not a token, API key or user ID) is copied.
      const copying = Clipboard.setStringAsync(plan.copy).then(() => true, () => false);
      const opening = plan.url ? Linking.openURL(plan.url).then(() => true, () => false) : Promise.resolve(true);
      const [copiedOk, opened] = await Promise.all([copying, opening]);
      const message = !opened
        ? copiedOk ? "Address copied, but the provider could not open. Open it manually and paste the address." : "Couldn’t open the provider or copy the address. Use the server details below."
        : !copiedOk ? "Copy was blocked. Use the server details below if you need the address."
        : provider.mode === "copy" ? "MCP address copied. Paste it into your chosen client and approve its sign-in request."
        : provider.mode === "install" ? "Installation page opened. Review the prefilled server and approve sign-in on your desktop."
        : "Address copied. Paste it in the provider’s custom MCP setup and approve the sign-in request.";
      setLinkFeedback({ url: provider.id, message, error: !opened || !copiedOk });
    } catch {
      setLinkFeedback({ url: provider.id, message: "Couldn’t start setup. Refresh and try again.", error: true });
    } finally {
      setConnecting(null);
    }
  }

  return (
    <Page>
      <Heading
        eyebrow="A little extra reach"
        title="AI connections"
        subtitle="Let a trusted assistant help with your Scott.AI space."
        icon="Sparkles"
      />

      <Card glow>
        <View className="flex-row items-start gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-xl bg-background/60">
            <Text className="text-h4">✦</Text>
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-h4">Your space, your say</Text>
            <Text className="text-body text-muted-foreground leading-6">
              Connected assistants use the permissions of the account you sign in with. Your
              partner can connect separately from their own account.
            </Text>
          </View>
        </View>
      </Card>

      <Section title="Connection status" action={{ label: busy ? "Checking…" : "Refresh", onPress: () => void load() }}>
        <Card>
          {busy ? (
            <Text className="text-body text-muted-foreground">Checking your connected apps…</Text>
          ) : needsSetup ? (
            <View className="gap-2">
              <Text className="text-h4">Connections aren’t switched on yet</Text>
              <Text className="text-body text-muted-foreground leading-6">
                Scott.AI’s secure sign-in for outside assistants is still off in the connected
                Supabase project. In Supabase Dashboard, open Authentication → OAuth Server and
                enable OAuth 2.1 plus dynamic client registration. Then this page can check the
                MCP service and show your approved apps.
              </Text>
              <SmallButton
                icon="ExternalLink"
                label="Open Supabase setup instructions"
                onPress={() => void openGuide(SUPABASE_OAUTH_GUIDE)}
              />
            </View>
          ) : loadError ? (
            <Action label="Try again" icon="RotateCcw" onPress={() => void load()} />
          ) : oauthReady && !dynamicRegistrationReady ? (
            <View className="gap-2">
              <Text className="text-h4">One connection switch is still off</Text>
              <Text className="text-body text-muted-foreground leading-6">
                Secure sign-in is on, but Supabase isn’t letting AI apps register themselves yet.
                In Supabase Dashboard, open Authentication → OAuth Server and enable dynamic client
                registration. Then assistants can begin their sign-in and ask for your approval.
              </Text>
              <SmallButton
                icon="ExternalLink"
                label="Open Supabase setup instructions"
                onPress={() => void openGuide(SUPABASE_OAUTH_GUIDE)}
              />
            </View>
          ) : oauthReady && !mcpReady ? (
            <View className="gap-2">
              <Text className="text-h4">The MCP service isn’t ready yet</Text>
              <Text className="text-body text-muted-foreground leading-6">
                Sign-in is available, but Scott.AI’s secure connection endpoint hasn’t been added
                to Supabase yet. Refresh to check again after it’s set up.
              </Text>
            </View>
          ) : grants.length === 0 ? (
            <View className="gap-2">
              <Text className="text-h4">Ready to connect</Text>
              <Text className="text-body text-muted-foreground leading-6">
                No assistants are connected yet. Choose your assistant below, then
                review and approve the request in your account.
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              {grants.map((grant) => (
                <View
                  key={grant.client_id}
                  className="flex-row items-center justify-between gap-3 border-b border-border pb-3 last:border-b-0 last:pb-0"
                >
                  <View className="flex-1 gap-1">
                    <Text className="text-h5">{grant.client_name}</Text>
                    <Text className="text-caption text-muted-foreground">
                      {grant.scopes.length ? grant.scopes.join(" · ") : "Scott.AI account access"}
                    </Text>
                  </View>
                  <SmallButton
                    icon="Unplug"
                    label={action.busy ? "Wait…" : "Disconnect"}
                    disabled={action.busy}
                    danger
                    onPress={() => void revoke(grant)}
                  />
                </View>
              ))}
            </View>
          )}
          <ErrorBox message={action.error || loadError} />
          {linkFeedback?.url === SUPABASE_OAUTH_GUIDE ? (
            linkFeedback.error ? (
              <ErrorBox message={linkFeedback.message} />
            ) : (
              <Text className="text-body text-secondary-foreground">
                {linkFeedback.message}
              </Text>
            )
          ) : null}
          {!!action.message && <Text className="text-body text-secondary-foreground">{action.message}</Text>}
        </Card>
      </Section>

      <Section title="Choose your assistant">
        <Card glow>
          <Text className="text-h4">Connect in one tap</Text>
          <Hint>
            Choose your assistant. We copy the public MCP address and open setup, or open a prefilled
            desktop installer where supported. You still review and approve the connection with your
            chosen provider. No connection is granted simply by opening a link.
          </Hint>
          {!canConnect && <Hint>Finish the connection status checks above before starting setup.</Hint>}
        </Card>
        <View className="gap-3">
          {AI_PROVIDERS.map((client) => (
            <Card key={client.id}>
              <View className="flex-row items-start gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-secondary">
                  <Text className="text-h5">{client.mark}</Text>
                </View>
                <View className="flex-1 gap-1">
                  <Text className="text-h4">{client.name}</Text>
                  <Text className="text-body text-muted-foreground leading-6">{client.note}</Text>
                </View>
              </View>
              <Action
                icon={client.mode === "copy" ? "Copy" : "ExternalLink"}
                label={connecting === client.id ? "Opening…" : client.action}
                disabled={!canConnect || !!connecting}
                onPress={() => void connectProvider(client)}
              />
              {!!client.guide && <SmallButton icon="ExternalLink" label="Setup instructions" onPress={() => void openGuide(client.guide)} />}
              {(linkFeedback?.url === client.id || (!!client.guide && linkFeedback?.url === client.guide)) ? (
                linkFeedback.error ? <ErrorBox message={linkFeedback.message} /> :
                  <Text className="text-body text-secondary-foreground">{linkFeedback.message}</Text>
              ) : null}
            </Card>
          ))}
        </View>
      </Section>

      {oauthReady && dynamicRegistrationReady && mcpReady && (
        <Section title="Your server details">
          <Card glow>
            <Text className="text-h4">Add Scott.AI to your assistant</Text>
            <Text className="text-body text-muted-foreground leading-6">Manual setup and troubleshooting:</Text>
            <View className="gap-2 rounded-2xl border border-border p-4">
              <Text className="text-body leading-6">1. Choose your assistant below and open its MCP settings.</Text>
              <Text className="text-body leading-6">2. Add the server address shown here.</Text>
              <Text className="text-body leading-6">3. Sign in to Scott.AI and approve the request when it opens.</Text>
            </View>
            <View className="gap-2 rounded-2xl bg-background/60 p-4">
              <Text className="text-caption text-muted-foreground">Server address</Text>
              <Text className="text-body leading-6" selectable numberOfLines={2}>
                {mcpAddress}
              </Text>
              <SmallButton
                icon="Copy"
                label={copied === "server" ? "Address copied" : "Copy server address"}
                onPress={() => void copyValue(mcpAddress, "server")}
              />
            </View>
            <View className="flex-row items-center justify-between gap-3 rounded-2xl border border-border p-4">
              <View className="flex-1 gap-1">
                <Text className="text-caption text-muted-foreground">Supabase project ID</Text>
                <Text className="text-body">{supabaseProjectId || "Not configured"}</Text>
              </View>
              <SmallButton
                icon="Copy"
                label={copied === "project" ? "Copied" : "Copy ID"}
                disabled={!supabaseProjectId}
                onPress={() => void copyValue(supabaseProjectId, "project")}
              />
            </View>
            <View className="gap-2 rounded-2xl border border-border p-4">
              <Text className="text-h5">Optional setup prompt</Text>
              <Text className="text-body text-muted-foreground leading-6" selectable>
                {setupPrompt}
              </Text>
              <SmallButton
                icon="Copy"
                label={copied === "prompt" ? "Prompt copied" : "Copy setup prompt"}
                onPress={() => void copyPrompt()}
              />
            </View>
            {setupFeedback ? (
              setupFeedback.error ? (
                <ErrorBox message={setupFeedback.message} />
              ) : (
                <Text className="text-body text-secondary-foreground">
                  {setupFeedback.message}
                </Text>
              )
            ) : null}
            <Hint>
              The prompt helps explain the setup; it can’t turn on MCP in an assistant that doesn’t
              support it. You don’t need a separate consent link, Supabase password or secret key.
              Each partner connects their own account, and you can disconnect an assistant here at
              any time.
            </Hint>
          </Card>
        </Section>
      )}


      <Card>
        <Text className="text-h5">Before you connect</Text>
        <Hint>
          An assistant may read private information and make changes through your account. Review
          what that assistant can do, and disconnect it here any time.
        </Hint>
      </Card>
    </Page>
  );
}

type AuthorizationRequest = {
  authorization_id: string;
  client?: { name?: string };
  client_name?: string;
  redirect_uri?: string;
  scope?: string;
};

function getAuthorizationId(value: unknown) {
  return value && typeof value === "object" && "authorization_id" in value
    ? (value as { authorization_id?: unknown }).authorization_id
    : undefined;
}

/** Supabase Auth returns here after an AI client starts OAuth authorization. */
export function OAuthConsentScreen() {
  const bm = useBM();
  const params = useLocalSearchParams<{ authorization_id?: string }>();
  const action = useAction();
  const [request, setRequest] = useState<AuthorizationRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const authorizationId = params.authorization_id;

  useEffect(() => {
    if (!bm.ready) return;
    if (!authorizationId) {
      setError("This connection request is missing its sign-in details.");
      setLoading(false);
      return;
    }
    if (!bm.session) {
      const returnTo = "/oauth/consent?authorization_id=" + encodeURIComponent(authorizationId);
      router.replace(("/auth?returnTo=" + encodeURIComponent(returnTo)) as Href);
      return;
    }

    let live = true;
    void (async () => {
      try {
        const { data, error: authError } =
          await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (authError) throw authError;
        if (data && typeof data === "object" && "redirect_url" in data) {
          const url = (data as { redirect_url?: unknown }).redirect_url;
          if (typeof url === "string") {
            if (Platform.OS === "web") globalThis.location.assign(url);
            else await Linking.openURL(url);
            return;
          }
        }
        const returnedId = getAuthorizationId(data);
        if (typeof returnedId !== "string")
          throw new Error("This connection request has expired. Start again from the AI app.");
        if (live) setRequest(data as AuthorizationRequest);
      } catch {
        if (live)
          setError("We couldn’t load this connection request. Go back to the AI app and try again.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [authorizationId, bm.ready, bm.session]);

  async function decide(approve: boolean) {
    if (!authorizationId) return;
    await action.run(async () => {
      const response = approve
        ? await supabase.auth.oauth.approveAuthorization(authorizationId)
        : await supabase.auth.oauth.denyAuthorization(authorizationId);
      if (response.error) throw response.error;
      const destination = response.data?.redirect_url;
      if (!destination) throw new Error("The connection service didn’t return a sign-in link.");
      if (Platform.OS === "web") globalThis.location.assign(destination);
      else await Linking.openURL(destination);
    });
  }

  const clientName = request?.client?.name || request?.client_name || "An AI assistant";
  const scopes = request?.scope?.split(/\s+/).filter(Boolean) ?? [];

  return (
    <Page>
      <Heading
        eyebrow="Your permission"
        title="Connect an AI app"
        subtitle="Take a moment to see what you’re sharing."
        icon="ShieldCheck"
      />
      {loading ? (
        <Card>
          <Text className="text-body text-muted-foreground">Checking the request…</Text>
        </Card>
      ) : error ? (
        <Card>
          <ErrorBox message={error} />
        </Card>
      ) : request ? (
        <>
          <Card glow>
            <Text className="text-h3">{clientName} wants access</Text>
            <Text className="text-body text-muted-foreground leading-6">
              This assistant may read private details and make changes using your Scott.AI account.
              Only continue if you trust the app and want to give it that access.
            </Text>
            {!!scopes.length && (
              <View className="gap-1 rounded-2xl bg-background/60 p-4">
                <Text className="text-h6">Requested account details</Text>
                <Text className="text-body text-muted-foreground">{scopes.join(" · ")}</Text>
              </View>
            )}
            {!!request.redirect_uri && (
              <Text className="text-caption text-muted-foreground" numberOfLines={2}>
                Return address: {request.redirect_uri}
              </Text>
            )}
          </Card>
          <ErrorBox message={action.error} />
          <View className="gap-3">
            <Action
              label={action.busy ? "Connecting…" : "Allow this connection"}
              icon="ShieldCheck"
              disabled={action.busy}
              onPress={() => void decide(true)}
            />
            <Action
              label="Not now"
              secondary
              disabled={action.busy}
              onPress={() => void decide(false)}
            />
          </View>
        </>
      ) : null}
    </Page>
  );
}
