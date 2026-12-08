import http from "k6/http";
import { check, sleep } from "k6";

// A small, explicit preview-only connectivity baseline, not a production load test.
if (__ENV.BRAZEN_SYNTHETIC_QA !== "1") throw new Error("Explicit synthetic QA confirmation required");
const url = "https://ponctxvihhgtkxeyczcu.supabase.co/auth/v1/settings";
const key = __ENV.BRAZEN_PREVIEW_PUBLISHABLE_KEY;
if (!key || key.startsWith("sb_secret_")) throw new Error("Use a preview publishable key only");
export const options = {
  vus: 1, iterations: 10,
  thresholds: { http_req_failed: ["rate==0"], http_req_duration: ["p(95)<1000"], checks: ["rate==1"] },
  discardResponseBodies: true,
};
export default function () {
  const res = http.get(url, { headers: { apikey: key }, redirects: 0, timeout: "5s", tags: { name: "preview_auth_settings" } });
  check(res, { "preview auth settings is available": r => r.status === 200 });
  sleep(1);
}
