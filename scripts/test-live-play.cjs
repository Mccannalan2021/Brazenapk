const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("lib/bm/live-play-prompts.ts","utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const e = {};
vm.runInNewContext(compiled,{exports:e});
assert.equal(e.builtInPrompts.length,900);
assert.equal(new Set(e.builtInPrompts.map(p=>p.id)).size,900);
assert.equal(new Set(e.builtInPrompts.map(p=>p.text)).size,300);
assert.ok(e.builtInPrompts.every(e.validPrompt));
assert.equal(e.categories.length,10);
const prompt=e.builtInPrompts[0];
assert.equal(e.validPrompt({...prompt,seconds:0}),false);
assert.equal(e.validPrompt({...prompt,seconds:1.5}),false);
assert.equal(e.validPrompt({...prompt,partner:"invalid"}),false);
assert.equal(e.validPrompt({...prompt,text:" "}),false);
assert.equal(e.durationLabel(125),"2:05");
assert.equal(e.secondsRemaining(5000,3999),2);
assert.equal(e.secondsRemaining(5000,5001),0);
assert.equal(e.movePrompt(["a","b","c"],1,-1).join(","),"b,a,c");
assert.equal(e.movePrompt(["a","b"],0,-1).join(","),"a,b");
for(const name of ["midnight","dark-romance","slow-connection","energy","relaxation"]){
  const audio=fs.readFileSync("assets/live-play/"+name+".wav");
  assert.equal(audio.toString("ascii",0,4),"RIFF");
  assert.equal(audio.toString("ascii",8,12),"WAVE");
  assert.equal(audio.readUInt32LE(24),16000);
  assert.equal(audio.readUInt32LE(40),384000);
  assert.equal(audio.length,384044);
}
console.log("Live Play prompt model and original audio assets verified.");

assert.equal(e.builtInSequences.length,10);
assert.ok(e.builtInSequences.every(e.validSequence));
assert.equal(e.builtInSequences[0].steps.reduce((n,p)=>n+p.seconds,0),600);
assert.equal(e.builtInSequences[3].steps.reduce((n,p)=>n+p.seconds,0),2700);
assert.equal(e.validSequence({...e.builtInSequences[0],steps:[]}),false);
assert.equal(e.validSequence({...e.builtInSequences[0],steps:[prompt,prompt]}),false);
const original=["a","b","c"];const shuffled=e.shuffled(original,()=>0);
assert.equal(original.join(","),"a,b,c");
assert.equal(shuffled.join(","),"b,c,a");

const me={};
const musicCode=ts.transpileModule(fs.readFileSync("lib/bm/live-play-music.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInNewContext(musicCode,{exports:me});
assert.equal(me.generatedMusic.length,45);
assert.equal(new Set(me.generatedMusic.map(t=>t.id)).size,45);
(async()=>{const a=Buffer.from(await me.synthesizeAmbient(0));const b=Buffer.from(await me.synthesizeAmbient(44));assert.equal(a.length,256044);assert.equal(a.toString("ascii",0,4),"RIFF");assert.equal(a.readUInt32LE(40),256000);assert.equal(a.readInt16LE(44),0);assert.equal(a.readInt16LE(a.length-2),0);assert.notDeepEqual(a,b);await assert.rejects(me.synthesizeAmbient(45));})().catch(e=>{console.error(e);process.exitCode=1;});

for(const name of ["create-voice-profile","delete-voice-profile","design-character-voice","save-character-voice","preview-character-voice","partner-greeting"]){
 const text=fs.readFileSync("supabase/functions/"+name+"/index.ts","utf8");
 const line=text.split("\n").find(l=>l.includes("const token ="));
 assert.ok(line,name+" bearer parser");
 const parse=vm.runInNewContext("(value)=>{const req={headers:{get:()=>value}};"+line+"return token;}");
 assert.equal(parse("Bearer abc.def.ghi"),"abc.def.ghi");
 assert.equal(parse("bearer  abc"),"abc");
 for(const bad of ["","abc","Basic abc","Bearer abc def","Bearer"])assert.equal(parse(bad),"",name);
 if(name!=="delete-voice-profile")assert.match(text,/!relationship\s*\|\|\s*relationship\.closed_at\s*!==\s*null/);
}
console.log("Voice endpoint bearer and active relationship guards verified.");

const narration={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/narration-contract.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:narration,URL});
const voicePrompt={text:"A neutral reading line",narrator:"voice-1"};
assert.equal(narration.matchesNarration(voicePrompt,{text:voicePrompt.text,voiceId:"voice-1"}),true);
assert.equal(narration.matchesNarration({...voicePrompt,text:"Changed"},{text:voicePrompt.text,voiceId:"voice-1"}),false);
assert.equal(narration.matchesNarration({...voicePrompt,narrator:"voice-2"},{text:voicePrompt.text,voiceId:"voice-1"}),false);
const origin="https://example.supabase.co",path="/storage/v1/object/sign/bm-voice-greetings/rid/uid/saved-preview-123.mp3?token=example";
assert.equal(narration.validNarrationUrl(origin+path,origin,"rid","uid"),true);
assert.equal(narration.validNarrationUrl("https://wrong.example"+path,origin,"rid","uid"),false);
assert.equal(narration.validNarrationUrl(origin+path,origin,"other","uid"),false);
assert.equal(narration.validNarrationUrl(origin+path.replace("?token=example",""),origin,"rid","uid"),false);
console.log("Narration clip matching and signed origin constraints passed.");

const consent=narration.narrationConsent({...voicePrompt,id:"p1"});
assert.equal(narration.matchesConsent({...voicePrompt,id:"p1"},consent),true);
assert.equal(narration.matchesConsent({...voicePrompt,id:"p2"},consent),false);
assert.equal(narration.matchesConsent({...voicePrompt,id:"p1",text:"changed"},consent),false);
assert.equal(narration.narrationUri(voicePrompt,undefined,{uri:"local",text:voicePrompt.text,voiceId:"voice-1"}),"local");
assert.equal(narration.narrationUri({...voicePrompt,text:"changed"},undefined,{uri:"local",text:voicePrompt.text,voiceId:"voice-1"}),null);
assert.equal(narration.narrationUri(voicePrompt,{uri:"manual"},undefined),"manual");
(async()=>{const response={headers:{get:()=> "3"},body:null,arrayBuffer:async()=>Uint8Array.from([1,2,3]).buffer};
assert.equal((await narration.boundedAudio(response,4)).length,3);
await assert.rejects(narration.boundedAudio(response,2));
await assert.rejects(narration.boundedAudio({...response,headers:{get:()=>null}},4));
await assert.rejects(narration.boundedAudio({...response,headers:{get:()=> "2"}},4));
})().catch(e=>{console.error(e);process.exitCode=1;});
const deviceCueSource=fs.readFileSync("modules/brazen-guidance/android/src/main/java/expo/modules/brazenguidance/GuidanceModule.kt","utf8");
assert.match(deviceCueSource,/!it.isNetworkConnectionRequired/);
assert.match(deviceCueSource,/OnActivityEntersBackground/);
assert.match(deviceCueSource,/when \(cue\)/);
assert.match(fs.readFileSync("components/bm/midnight-studio.tsx","utf8"),/matchesConsent\(p,generateConfirm\)/);
assert.match(fs.readFileSync("components/bm/shared-live-timer.tsx","utf8"),/latest.current.row\?\.session_id===session/);
console.log("Narration consent, file matching and local guidance contracts passed.");

// Shared library cards round-trip as readable steps without personal voice IDs or audio.
const guided = {};
const libraryJs = ts.transpileModule(fs.readFileSync("lib/bm/guided-library.ts","utf8"), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
vm.runInNewContext(libraryJs,{exports:guided,require:(name)=>{
  assert.equal(name,"./live-play-prompts");
  return e;
}});
const sharedSteps = ["wife","husband","both"].map((partner,i)=>({
  ...prompt,partner,id:String(i),text:"Line one · keep\nLine two 🎵",
  seconds:[1,75,10800][i],countdownBeep:[3,5,10][i],narrator:["female","male","private-id"][i],
  recording:"private-file",
}));
const asCard = idea => ({...idea,id:idea.entry_id,custom:true,mine:false});
for(const step of sharedSteps){
  const card = asCard(guided.promptIdea(step,"shared-uuid"));
  const imported = guided.readSharedPrompt(card);
  assert.equal(imported.partner,step.partner);
  assert.equal(imported.seconds,step.seconds);
  assert.equal(imported.text,step.text);
  assert.equal(imported.countdownBeep,step.countdownBeep);
  assert.equal(imported.narrator,step.partner==="both"?"silent":step.narrator);
  assert.doesNotMatch(JSON.stringify(card),/private-id|private-file/);
  assert.equal(guided.readSharedPrompt({...card,custom:false}),null);
  assert.equal(guided.readSharedPrompt({...card,time_needed:"2:65 · silent · 3s beep"}),null);
}
const sharedSeq = {id:"example",name:"Our steps",steps:sharedSteps};
const templateCard = asCard(guided.templateIdea(sharedSeq));
assert.doesNotMatch(JSON.stringify(templateCard),/private-id|private-file/);
const restoredSteps = guided.readSharedTemplate(templateCard).steps;
assert.ok(restoredSteps.every((step,i)=>step.text===sharedSteps[i].text &&
  step.seconds===sharedSteps[i].seconds && step.partner===sharedSteps[i].partner &&
  step.countdownBeep===sharedSteps[i].countdownBeep));
assert.throws(()=>guided.readSharedTemplate({...templateCard,steps:["broken",...templateCard.steps]}));
const fullSteps=Array.from({length:21},(_,i)=>({...prompt,id:String(i),text:"x".repeat(250)}));
assert.equal(guided.templateIdea({...sharedSeq,steps:fullSteps.slice(0,20)}).steps.length,20);
assert.throws(()=>guided.templateIdea({...sharedSeq,steps:fullSteps}));
console.log("Guided library prompt and template imports verified.");
