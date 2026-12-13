type OfflineEntry={label:string;detail:string};
const PAGE_SIZE=30;
/** Search only the caller's already validated, decrypted device-local summaries. */
export function offlineBrowsePage<T extends OfflineEntry>(rows:readonly T[],search:string,page:number){
 const words=search.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const matching=words.length?rows.filter(row=>{
  const text=(row.label+" "+row.detail).toLowerCase();
  return words.every(word=>text.includes(word));
 }):rows;
 const pages=Math.max(1,Math.ceil(matching.length/PAGE_SIZE));
 const safePage=Math.min(pages-1,Math.max(0,Number.isFinite(page)?Math.floor(page):0));
 return {rows:matching.slice(safePage*PAGE_SIZE,(safePage+1)*PAGE_SIZE),total:matching.length,page:safePage,pages};
}
