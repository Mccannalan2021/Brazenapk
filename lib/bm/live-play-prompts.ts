export type Partner = "wife" | "husband" | "both";
export type LivePrompt = { id: string; text: string; seconds: number; partner: Partner; narrator: string; category: string; countdownBeep?: 0|3|5|10 };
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
const additionalTopics:Record<string,string[]> = {
  "Atmosphere": [
    "Choose a place to leave your phones.",
    "Pick a soft light to read by.",
    "Set out a favorite snack.",
    "Choose a comfortable chair.",
    "Open a window if the air feels pleasant.",
    "Arrange a few pillows.",
    "Agree on a comfortable sound level.",
    "Choose a spot away from distractions.",
    "Make a small space feel welcoming.",
    "Choose a simple opening ritual.",
    "Put a favorite photo nearby.",
    "Pick a color for the room's mood.",
    "Agree on how much time you have.",
    "Prepare a cozy corner.",
    "Choose a clean and comfortable surface.",
    "Set a gentle reminder for the end.",
    "Gather a notebook and pen.",
    "Choose a favorite mug.",
    "Make a playlist of three songs.",
    "Take a minute to enjoy the space."
  ],
  "Romance": [
    "Describe a small moment you treasure.",
    "Share a compliment about character.",
    "Remember a favorite outing.",
    "Plan a picnic menu.",
    "Choose a song to dedicate.",
    "Write a tiny thank-you note.",
    "Describe an ideal rainy afternoon.",
    "Talk about a tradition you enjoy.",
    "Recall a gift that made you smile.",
    "Share a favorite shared photograph.",
    "Choose a flower that fits the day.",
    "Offer to make a favorite dessert.",
    "Describe a future anniversary idea.",
    "Share a favorite quality in each other.",
    "Suggest a simple weekend adventure.",
    "Recall a moment you felt understood.",
    "Describe a place that feels like home.",
    "Pick a film to enjoy together.",
    "Share a small wish for the future.",
    "Say something kind without expecting an answer."
  ],
  "Connection": [
    "Ask about a highlight of the week.",
    "Share a challenge you overcame.",
    "Describe a skill you want to learn.",
    "Talk about a meaningful book.",
    "Ask about a favorite season.",
    "Share a small victory from today.",
    "Describe your ideal day off.",
    "Talk about a memory of kindness.",
    "Ask what makes a conversation enjoyable.",
    "Choose a question to ask each other.",
    "Share a goal for the coming month.",
    "Name a household routine you appreciate.",
    "Talk about a dream you remember.",
    "Describe a favorite family tradition.",
    "Ask what helps you recharge.",
    "Share a recent funny moment.",
    "Discuss a hobby you could try.",
    "Name something you want to make.",
    "Share a lesson from this year.",
    "Listen to a story without offering advice."
  ],
  "Sensory": [
    "Choose a favorite sound of nature.",
    "Notice the color of the sky.",
    "Compare the feel of two blankets.",
    "Describe a familiar scent from childhood.",
    "Listen for a quiet detail in a song.",
    "Notice the warmth of a mug.",
    "Choose a favorite fruit aroma.",
    "Observe the pattern on a piece of fabric.",
    "Describe a pleasant sound from today.",
    "Look for three colors nearby.",
    "Enjoy a comfortable stretch.",
    "Notice the softness of a pillow.",
    "Compare the sound of two instruments.",
    "Choose a calming landscape to imagine.",
    "Describe the taste of a favorite snack.",
    "Listen to the rain or wind if present.",
    "Notice the shape of an object nearby.",
    "Choose a favorite type of weather.",
    "Look for a pleasing pattern in the room.",
    "Enjoy a moment of quiet without a task."
  ],
  "Challenges": [
    "Invent a name for an imaginary town.",
    "Draw a favorite animal from memory.",
    "Take turns naming songs by a theme.",
    "Describe a movie without naming it.",
    "Make up a three-word poem.",
    "Name a food for each letter of a word.",
    "Choose a friendly riddle.",
    "Invent a fictional holiday.",
    "Create a two-line story together.",
    "Guess a sound someone makes.",
    "Name three unusual ice cream flavors.",
    "Sketch a dream house.",
    "Create a cheerful imaginary mascot.",
    "Take turns naming interesting places.",
    "Invent a fun title for today.",
    "Try a gentle seated rhythm game.",
    "Make up a silly weather forecast.",
    "Choose a word and find three rhymes.",
    "Describe a fictional superhero power.",
    "Invent a harmless mini mystery to solve."
  ],
  "Relaxation": [
    "Let your hands rest comfortably.",
    "Find a comfortable way to support your back.",
    "Take a break from bright screens.",
    "Listen quietly for one minute.",
    "Enjoy a sip of cool water.",
    "Notice a comfortable seated posture.",
    "Gently unclench your jaw.",
    "Take time to read a short page.",
    "Choose a peaceful picture to look at.",
    "Enjoy a slow walk if comfortable.",
    "Rest with your feet supported.",
    "Let conversation settle naturally.",
    "Choose a quiet activity for later.",
    "Put on a comfortable sweater.",
    "Listen to a familiar calming melody.",
    "Take a moment without a timer if preferred.",
    "Notice where you feel comfortable.",
    "Choose a pleasant memory to revisit.",
    "Set aside a worry to revisit later.",
    "Allow yourself a moment without expectations."
  ],
  "Trust": [
    "Ask what would make a plan feel easier.",
    "Explain a preference kindly.",
    "Practice accepting a change of plans.",
    "Ask before sharing a personal story.",
    "Name a topic you prefer to avoid today.",
    "Discuss how to ask for space.",
    "Agree that silence is not agreement.",
    "Share what helps you feel respected.",
    "Practice hearing a different opinion.",
    "Choose a way to ask for a break.",
    "Name an expectation you can release.",
    "Discuss a comfortable level of privacy.",
    "Ask whether advice or listening is preferred.",
    "Agree to revisit an uncertain plan later.",
    "Practice giving a clear choice.",
    "Share a way to repair a misunderstanding.",
    "Ask what kind of encouragement helps.",
    "Discuss how to respond to a change of mind.",
    "Acknowledge that preferences can change.",
    "Choose a kind way to end a conversation."
  ],
  "Transitions": [
    "Check the time together.",
    "Pause to choose a different activity.",
    "Set aside an unfinished idea.",
    "Take a moment to tidy the space.",
    "Ask if a shorter activity is preferred.",
    "Switch to a quieter playlist.",
    "Choose whether to sit or stand comfortably.",
    "Take a break before starting something new.",
    "Review what is left on the timeline.",
    "Choose a different room if desired.",
    "Check whether you need a snack.",
    "Change the plan if the mood has shifted.",
    "Take a moment to collect your thoughts.",
    "Put away anything no longer needed.",
    "Choose one final activity.",
    "Check whether the next timer is suitable.",
    "Give each other space to decide.",
    "Pause the music for a conversation.",
    "Agree on a comfortable stopping point.",
    "Move on only if everyone wants to."
  ],
  "Check-ins": [
    "Ask whether the room feels comfortable.",
    "Check if the current activity is still welcome.",
    "Ask if the session should be shorter.",
    "Check whether someone needs privacy.",
    "Ask if a slower pace would feel better.",
    "Check whether a different topic is preferred.",
    "Ask whether a silent break would help.",
    "Confirm that changing your mind is okay.",
    "Ask if the next prompt should be skipped.",
    "Check whether the lighting works for everyone.",
    "Ask what kind of support is wanted.",
    "Check if an interruption needs attention.",
    "Ask whether to change the soundscape.",
    "Check if anyone needs to rest.",
    "Ask if there is anything to adjust.",
    "Check whether it is a good time to talk.",
    "Ask whether to end on a quiet note.",
    "Check if the plan still feels mutual.",
    "Offer a choice between continuing and resting.",
    "Confirm that stopping needs no explanation."
  ],
  "Aftercare": [
    "Take time to settle back into your routine.",
    "Choose a comfortable place to rest.",
    "Offer a favorite snack if wanted.",
    "Ask whether company or space is preferred.",
    "Share a small thank-you.",
    "Put on a familiar quiet playlist.",
    "Decide what to do with any private notes.",
    "Make a simple plan for the next day.",
    "Enjoy a quiet conversation if wanted.",
    "Choose a restful evening activity.",
    "Ask whether a later message would be welcome.",
    "Put away the items used during the session.",
    "Share one thing you would repeat.",
    "Name one thing you might change next time.",
    "Take a moment to appreciate the time together.",
    "Choose a comfortable bedtime routine.",
    "Offer to refill a water glass.",
    "Leave feedback optional.",
    "Agree to revisit a topic another day.",
    "Finish with an unhurried goodbye."
  ]
};
export const categories = Object.keys(topics);
export const builtInPrompts: LivePrompt[] = categories.flatMap((category, ci) => [...topics[category],...additionalTopics[category]].flatMap((text, ti) => (["both","wife","husband"] as const).map((partner, pi) => ({ id: "builtin-"+ci+"-"+ti+"-"+pi, text, seconds: [30,60,120][(ti+ci)%3], partner, narrator: "silent", category }))));
export function validPrompt(p: unknown): p is LivePrompt {
  if (!p || typeof p !== "object") return false;
  const v = p as LivePrompt;
  return typeof v.id === "string" && v.id.length <= 100 && typeof v.text === "string" && !!v.text.trim() && v.text.length <= 250 && Number.isInteger(v.seconds) && v.seconds >= 1 && v.seconds <= 10800 && ["wife","husband","both"].includes(v.partner) && typeof v.narrator === "string" && v.narrator.length <= 100 && typeof v.category === "string" && v.category.length <= 60 && (v.countdownBeep===undefined||[0,3,5,10].includes(v.countdownBeep));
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

export function scaleTimeline(steps:LivePrompt[],factor:number):LivePrompt[]{
 if(!Number.isFinite(factor)||factor<=0)return steps;
 return steps.map(p=>({...p,seconds:Math.max(1,Math.min(10800,Math.round(p.seconds*factor)))}));
}
export function remainingTimeline(steps:LivePrompt[],index:number,currentRemaining:number){
 return Math.max(0,currentRemaining)+steps.slice(index+1).reduce((n,p)=>n+p.seconds,0);
}
