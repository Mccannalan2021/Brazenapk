/* global __ENV:readonly */
import http from "k6/http";
import {check,sleep} from "k6";
if (__ENV.BRAZEN_SYNTHETIC_QA !== "1") throw Error("Explicit synthetic QA confirmation required");
const key=__ENV.BRAZEN_PREVIEW_PUBLISHABLE_KEY;
if (!key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) throw Error("Use a preview publishable key only");
const url="https://ponctxvihhgtkxeyczcu.supabase.co/auth/v1/settings";
export const options={vus:1,iterations:10,thresholds:{http_req_failed:["rate==0"],http_req_duration:["p(95)<1000"],checks:["rate==1"]},discardResponseBodies:true};
export default function(){
 const response=http.get(url,{headers:{apikey:key},redirects:0,timeout:"5s",tags:{name:"preview_auth_settings"}});
 check(response,{"preview auth settings available":r=>r.status===200});
 sleep(1);
}
