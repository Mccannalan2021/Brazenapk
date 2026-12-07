/** Local, ephemeral title search. Never index raw internal records or private message bodies. */
export type SearchEntry = { key: string; title: string; category: string; path: string };
export function searchEntries(entries: SearchEntry[], query: string, limit = 30) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return entries.filter(entry => terms.every(term => (entry.title + " " + entry.category).toLowerCase().includes(term))).slice(0,limit);
}
