export type Partner = "wife" | "husband" | "both";
export type LivePrompt = { id: string; text: string; seconds: number; partner: Partner; narrator: string; category: string };
export const partnerColors = { wife: { background: "#321725", border: "#b85f8d", accent: "#f2a9ce" }, husband: { background: "#14253a", border: "#518dc8", accent: "#a5ccff" }, both: { background: "#281d36", border: "#a58ac5", accent: "#d4b8ff" } };
export const partnerLabels = { wife: "Wife", husband: "Husband", both: "Both" };
const topics: Record<string,string[]> = {
  Atmosphere: ["Choose a comfortable place to sit.", "Adjust the lighting together.", "Choose a background playlist.", "Put unnecessary notifications on silent.", "Set out two glasses of water.", "Make the room a comfortable temperature.", "Choose a pleasant scent if both enjoy it.", "Set aside time without distractions.", "Choose a comfortable blanket.", "Decide on a mood for tonight."],
  Romance: ["Share a favorite memory.", "Say one thing you appreciate.", "Choose a song that reminds you of each other.", "Describe a dream date.", "Write a short affectionate note.", "Recall a funny first impression.", "Offer a hug if welcomed.", "Share a small gesture of kindness.", "Plan a breakfast together.", "Choose a photo that brings a smile."],
  Connection: ["Ask how the day went.", "Share a current hope.", "Name one thing that helped today.", "Listen without interrupting.", "Ask what would make tomorrow easier.", "Share a favorite childhood game.", "Talk about a place you want to visit.", "Describe one thing you learned recently.", "Choose a shared goal.", "Share something you are grateful for."],
  Sensory: ["Notice the sounds in the room.", "Compare two favorite scents.", "Choose a soft fabric to hold.", "Listen to a quiet instrumental track.", "Take a sip of a favorite drink.", "Notice the temperature of the room.", "Describe a favorite color.", "Look at a candle or soft lamp.", "Find a texture that feels comfortable.", "Notice the rhythm of the music."],
  Challenges: ["Invent a silly nickname.", "Draw a picture in one minute.", "Guess a favorite song.", "Name five things of one color.", "Try a word association game.", "Tell a tiny improvised story.", "Make up a friendly trivia question.", "Choose a lighthearted dance move.", "Describe an imaginary holiday.", "Try to make each other laugh."],
  Relaxation: ["Take a comfortable seated break.", "Relax your shoulders.", "Stretch gently if comfortable.", "Listen to a calming song.", "Take a few natural breaths.", "Rest your eyes for a moment.", "Offer a hand massage if welcomed.", "Enjoy a warm drink.", "Notice a quiet moment.", "Choose a restful activity."],
  Trust: ["Name a boundary you want respected.", "Ask what feels comfortable right now.", "Describe a gesture that helps you feel cared for.", "Agree on a simple pause signal.", "Share one thing you value about trust.", "Choose a way to communicate discomfort.", "Ask what would help you feel heard.", "Make a small promise you can keep.", "Discuss a preference without judgment.", "Practice saying no and accepting it kindly."],
  Transitions: ["Take a water break.", "Check whether to continue or change plans.", "Choose the next song.", "Adjust the room lighting.", "Take a short stretch break.", "Review the next optional activity.", "Settle into a comfortable position.", "Reset the timer if desired.", "Choose a quieter moment.", "Make time for an unhurried pause."],
  "Check-ins": ["Check whether both want to continue.", "Ask if the music volume feels comfortable.", "Check if a pause would help.", "Ask whether the current pace works.", "Discuss whether to skip the next activity.", "Check in about energy levels.", "Ask whether a quieter activity would be better.", "Confirm that either person can stop.", "Ask what feels good emotionally.", "Agree on whether to end the session."],
  Aftercare: ["Get comfortable and rest.", "Offer a glass of water.", "Share one positive moment.", "Ask what would help now.", "Choose a quiet song.", "Make a warm drink.", "Share feedback without pressure.", "Decide whether to journal privately.", "Plan a later check-in.", "End with a kind word."]
};
export const categories = Object.keys(topics);
export const builtInPrompts: LivePrompt[] = categories.flatMap((category, ci) => topics[category].flatMap((text, ti) => (["both","wife","husband"] as const).map((partner, pi) => ({ id: "builtin-"+ci+"-"+ti+"-"+pi, text, seconds: [30,60,120][(ti+ci)%3], partner, narrator: "silent", category }))));
export function validPrompt(p: unknown): p is LivePrompt {
  if (!p || typeof p !== "object") return false;
  const v = p as LivePrompt;
  return typeof v.id === "string" && v.id.length <= 100 && typeof v.text === "string" && !!v.text.trim() && v.text.length <= 250 && Number.isInteger(v.seconds) && v.seconds >= 1 && v.seconds <= 10800 && ["wife","husband","both"].includes(v.partner) && typeof v.narrator === "string" && v.narrator.length <= 100 && typeof v.category === "string" && v.category.length <= 60;
}
export function durationLabel(seconds: number) { return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"); }
export function movePrompt<T>(items: T[], index: number, delta: number) {
  const target = index + delta; if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; return next;
}
export function secondsRemaining(deadline: number, now: number) { return Math.max(0, Math.ceil((deadline-now)/1000)); }

export type LiveSequence = { id:string; name:string; steps:LivePrompt[] };
export function validSequence(p:unknown):p is LiveSequence {
  if(!p||typeof p!=="object")return false;
  const v=p as LiveSequence;
  return typeof v.id==="string"&&v.id.length<=100&&typeof v.name==="string"&&!!v.name.trim()&&v.name.length<=60&&Array.isArray(v.steps)&&v.steps.length>0&&v.steps.length<=100&&v.steps.every(validPrompt)&&new Set(v.steps.map(s=>s.id)).size===v.steps.length;
}
const templateSpecs: [string,number,string[]][]=[
 ["Morning connection",10,["Atmosphere","Connection","Romance","Connection","Aftercare"]],
 ["Romantic evening",30,["Atmosphere","Romance","Connection","Sensory","Romance","Aftercare"]],
 ["After-work relaxation",20,["Check-ins","Relaxation","Connection","Relaxation","Aftercare"]],
 ["Mystery date night",45,["Atmosphere","Challenges","Romance","Sensory","Challenges","Connection","Aftercare"]],
 ["Sensory discovery",30,["Check-ins","Sensory","Relaxation","Sensory","Transitions","Aftercare"]],
 ["Playful couples challenge",20,["Check-ins","Challenges","Challenges","Connection","Aftercare"]],
 ["Reconnecting together",25,["Atmosphere","Trust","Connection","Romance","Check-ins","Aftercare"]],
 ["Slow and relaxing",60,["Atmosphere","Relaxation","Sensory","Relaxation","Connection","Transitions","Aftercare"]],
 ["Bedtime connection",15,["Atmosphere","Connection","Relaxation","Romance","Aftercare"]],
 ["Shared discoveries",20,["Check-ins","Connection","Challenges","Sensory","Aftercare"]]
];
export const builtInSequences:LiveSequence[]=templateSpecs.map(([name,minutes,cats],i)=>{
 const base=Math.floor(minutes*60/cats.length);
 return {id:"sequence-"+i,name,steps:cats.map((cat,j)=>{
   const choices=builtInPrompts.filter(p=>p.category===cat&&p.partner==="both");
   return {...choices[(i+j*3)%choices.length],id:"sequence-"+i+"-"+j,seconds:base+(j===cats.length-1?minutes*60-base*cats.length:0)};
 })};
});
export function shuffled<T>(items:readonly T[], random:()=>number=Math.random):T[]{
 const result=[...items];for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;
}
