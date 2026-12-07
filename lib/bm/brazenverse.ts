/** Experimental cosmetic world. Derived only from authorized love-note metadata;
 * no purchases, balances, task penalties, private body text or extra backend writes. */
export const VERSE_TESTING=process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/,"")==="https://ponctxvihhgtkxeyczcu.supabase.co";
export const WORLDS=[
  {id:"ember",title:"Ember Gate",subtitle:"Where every adventure begins",stars:0,icon:"Flame",companion:"Ember Fox",keepsake:"First light"},
  {id:"moon",title:"Moonlit Garden",subtitle:"Little gestures bloom here",stars:1,icon:"MoonStar",companion:"Moon Moth",keepsake:"Silver petal"},
  {id:"comet",title:"Comet Harbor",subtitle:"A place for bright surprises",stars:3,icon:"Sparkles",companion:"Comet Cat",keepsake:"Comet shard"},
  {id:"library",title:"Starlight Library",subtitle:"A constellation of kind words",stars:6,icon:"BookHeart",companion:"Aurora Owl",keepsake:"Golden bookmark"},
  {id:"aurora",title:"Aurora Keep",subtitle:"A sky painted by two people",stars:12,icon:"Crown",companion:"Aurora Dragon",keepsake:"Aurora crown"},
  {id:"nebula",title:"Nebula Observatory",subtitle:"A new horizon to explore",stars:24,icon:"Telescope",companion:"Nebula Rabbit",keepsake:"Nebula crystal"},
] as const;
export type WorldId=(typeof WORLDS)[number]["id"];
export type NoteMeta={id:string;relationship_id:string;author_id:string|null};
export function verseProgress(notes:readonly NoteMeta[],rid:string,members:readonly string[]){
  const allowed=new Set(members);
  const seen=new Set<string>(),authors=new Set<string>();
  if(rid&&allowed.size===2)for(const note of notes){
    if(note.relationship_id!==rid||!note.author_id||!allowed.has(note.author_id)||!note.id||seen.has(note.id))continue;
    seen.add(note.id);authors.add(note.author_id);
  }
  const stars=seen.size;
  const worlds=WORLDS.filter(w=>stars>=w.stars);
  return {stars,worlds,mutual:authors.size===2,next:WORLDS.find(w=>stars<w.stars),level:worlds.length};
}
export const QUESTS=[
  {title:"Tiny treasure hunt",text:"Each choose an everyday object that reminds you of a happy memory. Share its story if you want."},
  {title:"Soundtrack of us",text:"Pick one song for a shared playlist and explain why you chose it."},
  {title:"The cozy expedition",text:"Choose a favorite drink or snack, and spend a few quiet minutes together."},
  {title:"Postcard from the future",text:"Imagine a fun outing you might enjoy together someday. No booking or commitment needed."},
  {title:"Two-minute museum",text:"Show each other a picture or keepsake that makes you smile."},
  {title:"Kindness constellation",text:"Tell each other one small thing you appreciated recently, if you both feel like it."},
  {title:"The mystery choice",text:"Each suggest a low-cost activity. Pick one together or save both for later."},
] as const;
export function dailyQuest(day:string,offset=0){
  const parsed=Date.parse(day+"T00:00:00Z");
  const base=Number.isFinite(parsed)?Math.floor(parsed/86_400_000):0;
  return QUESTS[((base+Math.max(0,Math.trunc(offset)))%QUESTS.length+QUESTS.length)%QUESTS.length];
}
export type VersePreferences={world:WorldId;exploredDay:string};
export const DEFAULT_VERSE:VersePreferences={world:"ember",exploredDay:""};
export function readVersePreferences(raw:string|null):VersePreferences{
  try{
    const v=JSON.parse(raw??"null");
    if(v&&WORLDS.some(w=>w.id===v.world)&&typeof v.exploredDay==="string"&&(v.exploredDay===""||/^\d{4}-\d{2}-\d{2}$/.test(v.exploredDay)))return {world:v.world,exploredDay:v.exploredDay};
  }catch{/* invalid local preference */}
  return {...DEFAULT_VERSE};
}
