import {assertResult} from "./client";
import {experienceClient} from "./couple-experience";
export type SharedAction="create"|"read"|"ready"|"unready"|"start"|"pause"|"skip"|"advance"|"stop";
export type SharedStep={text:string;seconds:number;partner:"wife"|"husband"|"both";countdownBeep:number};
export type AudioFingerprints={music?:string;narration?:Array<string|null>};
export type SharedTimerRow={relationship_id:string;session_id:string;host_id:string;guest_id:string;durations:number[];step_index:number;state:"waiting"|"running"|"paused"|"ended";host_ready:boolean;guest_ready:boolean;remaining_ms:number;deadline_at:string|null;server_now:string;revision:number;shared_steps?:SharedStep[];ambient_track?:number|null;audio_fingerprints?:AudioFingerprints};
export async function createSharedTimeline(rid:string,steps:SharedStep[],track:number|null,audio:AudioFingerprints={}):Promise<SharedTimerRow>{
 const result=assertResult(await experienceClient.rpc("bm_live_play_create_shared_v2",{p_relationship_id:rid,p_steps:steps,p_audio:audio,...(track===null?{}:{p_ambient_track:track})}));
 if(!result||typeof result!=="object"||Array.isArray(result))throw new Error("Shared timeline could not be created.");
 return result as unknown as SharedTimerRow;
}
export async function sharedCommand(rid:string,action:SharedAction,id?:string,durations?:number[]):Promise<SharedTimerRow|null>{
 const result=assertResult(await experienceClient.rpc("bm_live_play_sync_command",{p_relationship_id:rid,p_action:action,...(id?{p_session_id:id}:{}),...(durations?{p_durations:durations}:{})}));
 if(result===null)return null;
 if(!result||typeof result!=="object"||Array.isArray(result))throw new Error("Invalid shared timer response.");
 const r=result as unknown as SharedTimerRow;
 if(r.relationship_id!==rid||typeof r.session_id!=="string"||!Array.isArray(r.durations)||!r.durations.length||!Number.isInteger(r.step_index)||!["waiting","running","paused","ended"].includes(r.state)||!Number.isFinite(r.revision)||!Number.isFinite(Date.parse(r.server_now)))throw new Error("Invalid shared timer response.");
 return r;
}
export function sharedRemaining(row:SharedTimerRow,received:number,now:number){
 if(row.state!=="running"||!row.deadline_at)return Math.max(0,Math.ceil(row.remaining_ms/1000));
 return Math.max(0,Math.ceil((Date.parse(row.deadline_at)-Date.parse(row.server_now)-(now-received))/1000));
}

/** Fractional elapsed time for drift correction. Never extrapolate beyond the selected step. */
export function sharedElapsedSeconds(row:SharedTimerRow,received:number,now:number){const total=row.durations[row.step_index-1]??0;let remaining=row.remaining_ms/1000;if(row.state==="running"&&row.deadline_at)remaining=(Date.parse(row.deadline_at)-Date.parse(row.server_now)-(now-received))/1000;return Math.min(total,Math.max(0,total-remaining));}
