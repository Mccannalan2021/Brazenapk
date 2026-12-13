/** Serial, bounded cooperative work for expensive noncritical tasks. */
export function createWorkQueue<T>(maxPending=3){
 let running=false;
 const pending:{run:()=>Promise<T>;resolve:(v:T)=>void;reject:(e:unknown)=>void}[]=[];
 async function drain(){
  if(running)return;
  running=true;
  try{while(pending.length){const next=pending.shift()!;try{next.resolve(await next.run());}catch(e){next.reject(e);}}}
  finally{running=false;}
 }
 return (run:()=>Promise<T>):Promise<T>=>new Promise((resolve,reject)=>{
  if(pending.length>=maxPending){reject(new Error("Work queue is busy. Try again shortly."));return;}
  pending.push({run,resolve,reject});void drain();
 });
}
