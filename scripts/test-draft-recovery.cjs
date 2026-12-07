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
