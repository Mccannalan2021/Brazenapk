import { assertResult,supabase } from "./client";
/** Bounded, idempotent read acknowledgements. The batch calls the same ownership-checked RPC
 * in a single transaction. Older backends fall back only when the new RPC is absent. */
export async function markNotificationsRead(ids:string[]){
  const unique=[...new Set(ids)];
  for(let i=0;i<unique.length;i+=100){
    const chunk=unique.slice(i,i+100);
    if(chunk.length===1){assertResult(await supabase.rpc("bm_mark_notification_read",{notification_id:chunk[0]}));continue;}
    const r=await supabase.rpc("bm_mark_notifications_read" as "bm_mark_notification_read",{notification_ids:chunk} as never);
    if(r.error?.code==="PGRST202"||r.error?.code==="42883"){
      for(let j=0;j<chunk.length;j+=8){
        const results=await Promise.allSettled(chunk.slice(j,j+8).map(async id=>assertResult(await supabase.rpc("bm_mark_notification_read",{notification_id:id}))));
        if(results.some(x=>x.status==="rejected"))throw new Error("Some read acknowledgements could not sync. Try again.");
      }
    }else assertResult(r);
  }
}
