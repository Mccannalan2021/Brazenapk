// Run from repository root with @electric-sql/pglite on NODE_PATH. No remote connections.
const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const dir = "supabase/migrations/";
const migration = (version) =>
  fs.readFileSync(dir + fs.readdirSync(dir).find((name) => name.startsWith(version)), "utf8");
const base = migration("20261008064956");
const engine = migration("20261022150000");
const pet = migration("20261022160000");
const rewards = migration("20261024060000");
function extract(sql, prefix, suffix) {
  const start = sql.indexOf(prefix);
  const end = sql.indexOf(suffix, start);
  assert(start >= 0 && end > start, prefix);
  return sql.slice(start, end + suffix.length);
}
const fn = (sql, name) => extract(sql, "create function " + name + "(", "$$;");
const table = (sql, name) => extract(sql, "create table public.bm_" + name + " (", "\n);");

async function main() {
  const db = new PGlite();
  const run = (sql) => db.exec(sql);
  const one = async (sql) => (await db.query(sql)).rows[0];
  const rid = randomUUID(),
    h = randomUUID(),
    w = randomUUID();
  const login = (id) => run("set test.uid = '" + id + "'");
  await run(`
    create role anon; create role authenticated;
    create schema auth; create schema cron; create schema bm_private;
    create function cron.schedule(text,text,text) returns int language sql as 'select 1';
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    ${["profiles", "relationships", "members", "rewards", "reward_claims", "punishments", "activity", "notifications"].map((t) => table(base, t)).join("\n")}
    alter table bm_reward_claims add column currency text default 'points';
    alter table bm_punishments add column tier text;
    ${extract(rewards, "alter table public.bm_reward_claims drop", "check (length(feedback) <= 2000);")}
    ${table(migration("20261207224343"), "husband_penance")}
    ${table(pet, "pet_token_ledger")}
    create table bm_points_ledger(relationship_id uuid,user_id uuid,amount int,reason text,note text,
      idempotency_key text,authorized_by uuid,source_ref uuid,occurrence_id uuid,claim_id uuid unique,
      unique(relationship_id,idempotency_key));
    ${["role_in", "lock_relationship", "emit"].map((n) => fn(base, "bm_private." + n)).join("\n")}
    ${fn(migration("20261008103213"), "bm_private.notify_upsert")}
    ${["partner_of", "reward_giver", "ledger_post"].map((n) => fn(engine, "bm_private." + n)).join("\n")}
    ${fn(pet, "bm_private.token_post")}
    ${fn(rewards, "public.bm_reward_mark_done")}
    ${extract(migration("20261215230631"), "CREATE OR REPLACE FUNCTION bm_private.assignment_guard()", "$function$;")}
    create trigger guard before insert on bm_punishments for each row execute function bm_private.assignment_guard();
    insert into auth.users values ('${h}'), ('${w}');
    insert into bm_relationships(id) values ('${rid}');
    insert into bm_members(relationship_id,user_id,role) values ('${rid}','${h}','husband'), ('${rid}','${w}','wife');
    ${fs.readFileSync("docs/backend/reward-claim-timers.sql", "utf8")}
  `);
  const tick = async () => {
    await login("");
    await run("select bm_private.run_reward_timers(); select bm_private.run_reward_timers()");
  };
  for (const claimant of [h, w]) {
    const giver = claimant === h ? w : h;
    for (const scenario of ["early", "grace", "lateTick", "expired", "missedBoth"]) {
      const id = randomUUID(),
        item = randomUUID();
      const tokens = scenario === "missedBoth";
      const ledger = tokens ? "bm_pet_token_ledger" : "bm_points_ledger";
      const start = (minutes) => run(`select bm_reward_start_timer('${id}',${minutes})`);
      const done = () => run(`select bm_reward_mark_done('${id}')`);
      const claim = () => one(`select * from bm_reward_claims where id='${id}'`);
      const setAge = (elapsed) =>
        run(
          `update bm_reward_claims set timer_due_at=now()-interval '${elapsed}' where id='${id}'`,
        );
      const forceTick = async () => {
        // Move only the queue timestamp without running the transition trigger.
        await run(`alter table bm_reward_claims disable trigger bm_reward_timer_transition;
          update bm_reward_claims set timer_next_at=now() where id='${id}';
          alter table bm_reward_claims enable trigger bm_reward_timer_transition;`);
        await tick();
      };
      await run(`insert into bm_rewards(id,relationship_id,created_by,assigned_to,title,cost)
        values ('${item}','${rid}','${giver}','${claimant}','Sample',50);
        insert into bm_reward_claims(id,relationship_id,reward_id,claimed_by,request_id,cost,currency)
        values ('${id}','${rid}','${item}','${claimant}',gen_random_uuid(),50,'${tokens ? "tokens" : "points"}');`);
      await login(randomUUID());
      await assert.rejects(start(60), /claimant/);
      await login(giver);
      await assert.rejects(start(60), /claimant/);
      await login(claimant);
      await assert.rejects(start(0), /duration/);
      await start(63);
      const first = await claim();
      await start(120);
      assert.deepEqual((await claim()).timer_due_at, first.timer_due_at);
      await login(giver);
      await assert.rejects(done(), /claimed it/);
      await assert.rejects(
        run(`update bm_reward_claims set status='fulfilled' where id='${id}'`),
        /claimant/,
      );
      await forceTick();
      assert.equal((await claim()).timer_refunded_at, null);
      if (scenario !== "early") await setAge("1 minute");
      if (scenario === "expired" || scenario === "grace") {
        await forceTick();
        const grace = await claim();
        assert(grace.timer_refunded_at);
        assert.equal(grace.status, "claimed");
        assert.equal(grace.timer_penance_id, null);
      }
      if (scenario === "expired" || scenario === "missedBoth") {
        if (scenario === "expired") {
          await setAge("23 hours 30 minutes");
          await forceTick();
          assert.equal((await claim()).timer_penance_id, null);
        }
        await setAge("24 hours");
        await login(claimant);
        await assert.rejects(done(), /grace period/);
        await forceTick();
        const closed = await claim();
        assert.equal(closed.status, "expired");
        const tableName = giver === h ? "bm_husband_penance" : "bm_punishments";
        const penance = await one(
          `select * from ${tableName} where id='${closed.timer_penance_id}'`,
        );
        assert.equal(penance.assigned_to, giver);
        await login(claimant);
        await assert.rejects(done(), /expired/);
      } else {
        await login(claimant);
        await done();
        await done();
        assert.equal((await claim()).status, "done");
      }
      await tick();
      assert.equal((await claim()).timer_next_at, null);
      const events = (
        await db.query(`select event_type from bm_activity where item_id='${item}' order by id`)
      ).rows.map((row) => row.event_type);
      const expected = ["reward_timer_started", "reward_timer_warning"];
      if (scenario !== "early") expected.push("reward_refunded");
      if (scenario === "expired") expected.push("reward_grace_warning");
      if (scenario === "expired" || scenario === "missedBoth") expected.push("reward_expired");
      else expected.push("reward_done");
      assert.deepEqual(events, expected);
      const alerts = await one(`select count(*)::int n from bm_notifications
        where item_id='${item}' and kind='reward_timer_started'`);
      assert.equal(alerts.n, 2);
      const refunds = (await db.query(`select * from ${ledger} where source_ref='${id}'`)).rows;
      assert.equal(refunds.length, scenario === "early" ? 0 : 1);
      if (refunds.length) {
        assert.equal(refunds[0].amount, 50);
        assert.equal(refunds[0].user_id, claimant);
      }
    }
  }
  for (const name of ["bm_punishments", "bm_husband_penance"])
    assert.equal((await one("select count(*)::int n from " + name)).n, 2);
  await db.close();
  console.log("All 10 isolated PostgreSQL reward timer scenarios passed.");
}
main().catch((error) => {
  console.error(error.message, error.where, error.detail);
  process.exitCode = 1;
});
