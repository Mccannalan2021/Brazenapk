/** Cosmetic layout metadata only. IDs are developer-owned and stable, never
 * record contents, user-entered labels or positions in a dynamic list. */
export type WidgetLayout={order:string[];hidden:string[];compact:string[];half:string[]};
export type WidgetSpec={id:string;fixed?:boolean;halfSafe?:boolean};
export function normalizeLayout(raw:unknown,widgets:readonly WidgetSpec[]):WidgetLayout{
  const ids=widgets.map(w=>w.id);
  const known=new Set(ids);
  const fixed=new Set(widgets.filter(w=>w.fixed).map(w=>w.id));
  const v=raw&&typeof raw==="object"?raw as Partial<WidgetLayout>:{};
  const valid=(x:unknown)=>Array.isArray(x)?[...new Set(x.filter((id):id is string=>typeof id==="string"&&known.has(id)))]:[];
  const optional=(x:unknown)=>valid(x).filter(id=>!fixed.has(id));
  return {order:[...new Set([...valid(v.order),...ids])],hidden:optional(v.hidden),compact:optional(v.compact),half:optional(v.half)};
}
export function moveWidget(layout:WidgetLayout,id:string,delta:number):WidgetLayout{
  const order=[...layout.order],i=order.indexOf(id),j=i+delta;
  if(i<0||j<0||j>=order.length)return layout;
  [order[i],order[j]]=[order[j],order[i]];
  return {...layout,order};
}
export function widgetWidth(available:number,half:boolean,safe:boolean){
  if(!Number.isFinite(available)||available<=0)return "100%" as const;
  if(!half||available<(safe?340:560))return available;
  return Math.floor((available-12)/2);
}

/** Only essential/explicitly requested widgets mount while storage is loading. */
export function visibleWidgetIds(layout:WidgetLayout,widgets:readonly WidgetSpec[],ready:boolean,forceVisible?:string):string[]{
  const byId=new Map(widgets.map(w=>[w.id,w]));
  const hidden=new Set(layout.hidden);
  return layout.order.filter(id=>{
    const widget=byId.get(id);
    if(!widget)return false;
    if(widget.fixed||id===forceVisible)return true;
    return ready&&!hidden.has(id);
  });
}
