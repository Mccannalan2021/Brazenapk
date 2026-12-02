import React from "react";

/**
 * Long-press quoting: any `<Text quote>` in the app calls requestQuote with its own words.
 * The single QuoteHost mounted in the root layout listens and opens the question modal.
 */
export type QuoteRequest = { excerpt: string; where?: string };
let listener: ((q: QuoteRequest) => void) | null = null;

export function requestQuote(q: QuoteRequest) {
  const excerpt = q.excerpt.replace(/\s+/g, " ").trim().slice(0, 600);
  if (excerpt.length < 2 || !listener) return false;
  listener({ excerpt, where: q.where });
  return true;
}

export function onQuoteRequest(fn: (q: QuoteRequest) => void) {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Plain words inside a React children tree (strings and numbers only). */
export function flattenText(children: React.ReactNode): string {
  let out = "";
  React.Children.forEach(children, (child) => {
    if (typeof child === "string" || typeof child === "number") out += String(child);
    else if (React.isValidElement<{ children?: React.ReactNode }>(child))
      out += flattenText(child.props.children);
  });
  return out;
}
