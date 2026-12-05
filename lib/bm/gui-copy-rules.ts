import { GUI_COPY_CATALOG } from "./gui-copy-catalog";
const catalog = new Set<string>(GUI_COPY_CATALOG);
export const guiCopyRoute = (path: string) => path === "/home" || path === "/preferences";
export function editableGuiCopy(value: unknown): value is string {
  return typeof value === "string" && catalog.has(value);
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
