import { queryClient,dataKey } from "./query";
/** Update existing warm lists with an authoritative saved row, never inventing missing datasets.
 * Account/relationship key and row scope must match. Refetch still reconciles other server effects. */
export function mergeConfirmedRow<T extends {id:string;relationship_id:string}>(uid:string,rid:string,set:"tasks"|"rewards"|"penance",field:"habits"|"rewards"|"punishments",row:T){
  if(!uid||!rid||row.relationship_id!==rid)return;
  const key=dataKey(uid,rid,set);
  // Do not resurrect removed cache after sign-out or account switch.
  if(!queryClient.getQueryState(key))return;
  queryClient.setQueryData<Record<string,unknown>>(key,previous=>{
    if(!previous||!Array.isArray(previous[field]))return previous;
    const rows=previous[field] as T[];
    const has=rows.some(item=>item.id===row.id);
    return {...previous,[field]:has?rows.map(item=>item.id===row.id?row:item):[...rows,row].sort((a,b)=>a.id.localeCompare(b.id))};
  });
}
