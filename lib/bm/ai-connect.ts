/** Public endpoint only. Never embed a JWT, secret, API key, or account identifier in an install link. */
export function mcpEndpoint(base: string): string {
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        (url.pathname !== "/" && url.pathname !== "")) return "";
    return url.origin + "/functions/v1/bm-mcp";
  } catch { return ""; }
}
export const AI_PROVIDERS = [
  { id: "claude", name: "Claude", mark: "C", mode: "copy-open", url: "https://claude.ai/customize/connectors",
    note: "Custom remote MCP connectors. Choose Add custom connector, paste the copied URL and approve access.",
    action: "Connect Claude", guide: "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp" },
  { id: "chatgpt", name: "ChatGPT", mark: "GPT", mode: "copy-open", url: "https://chatgpt.com/plugins",
    note: "Custom MCP creation requires eligible web access. Full write actions require a supported workspace and permission.",
    action: "Connect ChatGPT", guide: "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt" },
  { id: "gemini", name: "Gemini Spark", mark: "G", mode: "copy-open", url: "https://gemini.google.com/",
    note: "For eligible Gemini Spark accounts: Settings & help → Connected Apps → Custom apps for Spark. Availability varies; ordinary Gemini chat is not equivalent.",
    action: "Open Gemini setup", guide: "https://support.google.com/gemini/answer/17209137" },
  { id: "vscode", name: "VS Code / Copilot", mark: "VS", mode: "install", url: "https://code.visualstudio.com/docs/agent-customization/mcp-servers",
    note: "Desktop: open the prefilled MCP installation link and review it in VS Code. On a phone, use a desktop or copy the URL.",
    action: "Install in VS Code", guide: "https://code.visualstudio.com/api/extension-guides/ai/mcp" },
  { id: "cursor", name: "Cursor", mark: "CU", mode: "install", url: "https://cursor.com/install-mcp",
    note: "Desktop: open a prefilled installation page, review the server in Cursor, then sign in.",
    action: "Install in Cursor", guide: "https://cursor.com/docs" },
  { id: "other", name: "Other MCP assistant", mark: "+", mode: "copy", url: "",
    note: "Copy the remote HTTPS server URL into any client that supports authenticated remote MCP. No server or credentials are sent to a third party by this option.",
    action: "Copy MCP address", guide: "" },
] as const;
export type AIProvider = (typeof AI_PROVIDERS)[number];
/** Cursor uses Base64 of its JSON configuration. Endpoint is restricted to an ASCII URL. */
function base64ASCII(value: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let result = "";
  for (let i = 0; i < value.length; i += 3) {
    const a = value.charCodeAt(i), b = value.charCodeAt(i + 1) || 0, c = value.charCodeAt(i + 2) || 0;
    if (a > 127 || b > 127 || c > 127) throw new Error("Invalid installation address.");
    const n = (a << 16) | (b << 8) | c;
    result += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63]
      + (i + 1 < value.length ? alphabet[(n >> 6) & 63] : "=")
      + (i + 2 < value.length ? alphabet[n & 63] : "=");
  }
  return result;
}
export function connectionPlan(provider: AIProvider, endpoint: string) {
  const suffix = "/functions/v1/bm-mcp";
  if (!endpoint.endsWith(suffix) || mcpEndpoint(endpoint.slice(0, -suffix.length)) !== endpoint) throw new Error("A configured HTTPS MCP endpoint is required.");
  if (provider.id === "vscode") {
    const deepLink = "vscode:mcp/install?" + encodeURIComponent(JSON.stringify({ name: "scott-ai", type: "http", url: endpoint }));
    return { copy: endpoint, url: "https://vscode.dev/redirect?url=" + encodeURIComponent(deepLink) };
  }
  if (provider.id === "cursor") {
    return { copy: endpoint, url: "https://cursor.com/install-mcp?name=Scott.AI&config=" + encodeURIComponent(base64ASCII(JSON.stringify({ url: endpoint }))) };
  }
  return { copy: endpoint, url: provider.url };
}
