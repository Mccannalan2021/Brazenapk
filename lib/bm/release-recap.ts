import { UPDATES } from "./updates";

/**
 * Existing release notes have calendar dates, not individual timestamps.
 * Use the latest recorded release day as the anchor rather than the device
 * clock, so someone opening the OTA later still sees what shipped.
 * Include all daily buckets overlapping the 24-hour window preceding the
 * end of the release day. For the Dec 7 release, Git history verifies that
 * every Dec 7 note was added during the preceding 24 hours.
 */
export function recentReleaseNotes(entries:typeof UPDATES=UPDATES){
  const latest=entries[0];
  if(!latest)return [];
  const day=Date.parse(latest.date+"T00:00:00Z");
  if(!Number.isFinite(day))return [];
  const end=day+86_400_000;
  const start=end-86_400_000;
  return entries.filter(entry=>{
    const time=Date.parse(entry.date+"T00:00:00Z");
    return Number.isFinite(time)&&time>=start&&time<end;
  }).sort((a,b)=>b.date.localeCompare(a.date)).flatMap(entry=>entry.items.map(text=>({date:entry.date,text})));
}
