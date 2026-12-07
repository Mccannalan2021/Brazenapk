/** Unknown network status is not evidence of a disconnect. Only a confirmed
 * offline -> online transition triggers catch-up. No writes are queued here. */
export function reconnectMonitor(onReconnect:()=>void) {
  let offline=false;
  return (state:{isConnected?:boolean;isInternetReachable?:boolean})=>{
    if(state.isConnected===false||state.isInternetReachable===false){offline=true;return;}
    if(state.isConnected!==true||state.isInternetReachable===false)return;
    if(!offline)return;
    offline=false;
    onReconnect();
  };
}
