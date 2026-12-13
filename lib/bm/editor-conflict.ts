/** Retry equivalence is limited to fields explicitly submitted; never overwrite a newer row. */
export function matchesSavedFields(row:object,value:object):boolean{
 const actual=row as Record<string,unknown>;
 return Object.entries(value).every(([key,expected])=>{
  const observed=actual[key];
  if(observed===expected)return true;
  if(key!=="due_at"||typeof observed!=="string"||typeof expected!=="string")return false;
  const a=Date.parse(observed),b=Date.parse(expected);
  return Number.isFinite(a)&&a===b;
 });
}
