// Usage: node cleanup.mjs <label>  — deletes both disposable accounts through delete-account.
import { createRequire } from "module";const require = createRequire("/tmp/bmtest/");
const { createClient } = require("@supabase/supabase-js");import fs from "fs";
const C = JSON.parse(fs.readFileSync(`/tmp/p5/couple-${process.argv[2]}.json`));
if (!/^delivered\+bm-.*@resend\.dev$/.test(C.wife.email) || !/^delivered\+bm-.*@resend\.dev$/.test(C.husband.email)) throw new Error("not a disposable couple");
const URL = "https://ponctxvihhgtkxeyczcu.supabase.co",KEY = "sb_publishable_nUyxd9-lmqKDbZ6Lq3BRBQ_q_rJevne";
for (const role of ["wife", "husband"]) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email: C[role].email, password: C.pw });if (error) {console.log(role, "signin", error.message);continue;}
  const r = await fetch(URL + "/functions/v1/delete-account", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json", Origin: "https://a461e2d45e.draftbit.page:5101" }, body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT" }) });
  console.log(role, r.status, (await r.text()).slice(0, 100));
}
