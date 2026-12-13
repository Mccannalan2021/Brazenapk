/** Local search only. Never fetch or expose a row outside the screen's authorized filter. */
export function archiveMatches(search:string,...values:unknown[]):boolean{
 const words=search.trim().toLowerCase().split(/\s+/).filter(Boolean);
 if(!words.length)return true;
 const text=values.filter((v):v is string=>typeof v==="string").join(" ").toLowerCase();
 return words.every(word=>text.includes(word));
}
