import { GUI_COPY_CATALOG } from "./gui-copy-catalog";
import { TABS } from "./routes";
const catalog = new Set([...GUI_COPY_CATALOG, ...TABS.map((tab) => tab.title)]);
// Fail closed for safety, consent, account actions and consequential status labels.
const protectedWords = /\b(?:stop|pause|resume|safe(?:ty|word|words)?|consent|permission|limit(?:s)?|emergency|abort|cancel|delete|remove|leave|logout|log out|sign out|password|security|account|confirm|accept|decline|deny|allow|approve|reject|yes|no|not|never|warning|danger|error|lock|unlock|agree|disagree|submit|save|send|continue|back|close|reset|done|edit|pregnan\w*|contraception|medical|health|payment|charge|claim|complete|pending|failed|success|disabled|enabled|on|off|break|start|end|finish|skip|mark|award|deduct|redeem|assign|verdict|proof|withdraw|revoke|report|block|unblock)\b/i;
export const protectedGuiRoute = (path: string) =>
  /^\/(?:auth|setup|partner-profile|profile|partner|account|house|permission|live|toy-control|alerts|notify-partner|focus|partner-now|family-planning|contraception|get-pregnant|oauth|approvals|backups|editor|notifications)(?:\/|$)/.test(path);
export function editableGuiCopy(value: unknown): value is string {
  return typeof value === "string" && catalog.has(value) && !protectedWords.test(value);
}
function hasUnsafeFormatting(value: string) {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}

export function validGuiReplacement(value: string) {
  return value.trim().length > 0 && value.length <= 240 && !hasUnsafeFormatting(value);
}
export function parseGuiCopy(raw: string | null): Record<string,string> {
  const result: Record<string,string> = Object.create(null);
  if (!raw) return result;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return result;
    for (const [key, replacement] of Object.entries(value).slice(0, 500))
      if (editableGuiCopy(key) && typeof replacement === "string" && validGuiReplacement(replacement)) result[key] = replacement;
  } catch { /* Invalid stored copies fall back to default UI. */ }
  return result;
}
