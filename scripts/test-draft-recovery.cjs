const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(file,requires={}) {
  const ex={}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:ex,require:n=>requires[n]});return ex;
}
const draft=load("lib/bm/life-draft.ts");
const {createDraftStore}=load("lib/bm/life-draft-store-core.ts",{"./life-draft":draft});
const {sharedPending}=load("lib/bm/shared-pending.ts");
(async()=>{
 const data=new Map();const store=createDraftStore({async getItem(k){return data.get(k)??null},async setItem(k,v){data.set(k,v)},async removeItem(k){data.delete(k)}});
 const scope={user_id:"a",relationship_id:"r1",mode:"family"};
 const entry={id:"00000000-0000-0000-0000-000000000001",title:"Test",category:"Home",detail:"",done:false};
 await store.save(scope,entry);assert.equal((await store.read(scope)).title,"Test");
 assert.equal(await store.read({...scope,user_id:"b"}),null);assert.equal(await store.read({...scope,relationship_id:"r2"}),null);
 await store.remove({...scope,user_id:"b"},entry.id);assert.ok(await store.read(scope));
 const pending=store.save(scope,entry);const clear=store.clear();await Promise.all([pending,clear]);assert.equal(await store.read(scope),null);
 let calls=0;const share=sharedPending();const load=async()=>++calls;
 const a=share("a:r1:path",load),b=share("a:r1:path",load),c=share("b:r1:path",load);
 assert.equal(a,b);assert.notEqual(a,c);await Promise.all([a,b,c]);assert.equal(calls,2);
 await share("a:r1:path",load);assert.equal(calls,3,"no completed URL cache");
 await assert.rejects(share("x",async()=>{throw Error("failed")}));assert.equal(await share("x",async()=>7),7);
 console.log("Draft recovery and private photo request tests passed.");
})().catch(e=>{console.error(e);process.exitCode=1});

const guard=load("lib/bm/editor-conflict.ts");
assert.equal(guard.matchesSavedFields({due_at:null,title:"a"},{due_at:null,title:"a"}),true);
assert.equal(guard.matchesSavedFields({due_at:"2026-12-13T07:00:00+00:00"},{due_at:"2026-12-13T07:00:00Z"}),true);
assert.equal(guard.matchesSavedFields({due_at:"bad"},{due_at:"other bad"}),false);
assert.equal(guard.matchesSavedFields({active:false},{active:true}),false);
for(const name of ["note","habit","reward","penance"]){const source=fs.readFileSync("components/bm/editor-"+name+".tsx","utf8");assert.match(source,/\.eq\("updated_at",baseline.current!?\)/);assert.match(source,/\.eq\("relationship_id",relationship.relationship_id\)/);}
console.log("Editor compare-and-set and retry matching contracts passed.");

const familySearch=load("lib/bm/archive-search.ts");
assert.equal(familySearch.archiveMatches(" school  plan ","School","Plan for tomorrow","Family"),true);
assert.equal(familySearch.archiveMatches("missing","School","Plan"),false);
assert.match(fs.readFileSync("components/bm/life-details.tsx","utf8"),/archiveMatches\(search,r.entry.title,r.entry.detail,r.entry.category\)/);

assert.match(fs.readFileSync("components/bm/editor.tsx","utf8"),/if \(kind === "note" && !params.id\) return <NoteEditor key="new"\/>/);
const noteCompose=fs.readFileSync("components/bm/editor-note.tsx","utf8");
assert.match(noteCompose,/if\(!d.ready\|\|!onlineManager.isOnline\(\)\)throw/);
assert.match(noteCompose,/saveDisabled=\{!d.ready\}/);
assert.match(noteCompose,/TextDraftControls kind="note"/);

const recordDraftSource=fs.readFileSync("components/bm/record-draft-controls.tsx","utf8");
assert.match(recordDraftSource,/draft.baseline!==baseline/);
assert.match(recordDraftSource,/readOfflineDatabase/);
assert.match(recordDraftSource,/saveRecordDraft/);
assert.match(fs.readFileSync("components/bm/editor-note.tsx","utf8"),/RecordDraftControls kind="note"/);
assert.match(fs.readFileSync("components/bm/editor-habit.tsx","utf8"),/id&&item&&task&&allowed&&baseline.current/);

const draftRestore=fs.readFileSync("components/bm/text-draft.tsx","utf8");
assert.match(draftRestore,/if\(!alive.current\)return/);
assert.match(draftRestore,/form.current.title.trim\(\)\|\|form.current.detail.trim\(\)/);
assert.match(fs.readFileSync("components/bm/record-draft-controls.tsx","utf8"),/JSON.stringify\(\[uid,rid,props.kind,props.recordId,props.baseline\]\)/);
assert.match(fs.readFileSync("lib/bm/records.ts","utf8"),/\.order\("day"\)\s*\.order\("reminder_id"\)/);
