/**
 * Display-safe text: Unicode-normalised, control characters removed, and the stray
 * y-diaeresis artifact some keyboards/encodings produce at the start of a word repaired
 * ("ÿellow" → "Yellow"). Use on safewords and any short user text shown as a label.
 */
export function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return (
    value
      .normalize("NFC")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F�]/g, "")
      .replace(/(^|[\s"'(])[ÿŸ](?=[a-z])/g, (_m, pre: string) => pre + "Y")
      .replace(/(^|[\s"'(])[ÿŸ](?=[A-Z])/g, (_m, pre: string) => pre + "Y")
      .trim()
  );
}
