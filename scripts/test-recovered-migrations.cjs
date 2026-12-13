// Optional offline test. Use PGlite 0.6.3 in a temporary directory as documented in docs/backend/edge-function-deployment-notes.md.
// No live connection. auth.uid and role_in are synthetic fixtures.
const { PGlite } = require("@electric-sql/pglite"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const db = new PGlite();
  const sql = (version) =>
    fs.readFileSync(
      "supabase/migrations/" +
        fs.readdirSync("supabase/migrations").find((x) => x.startsWith(version)),
      "utf8",
    );
  const base = sql("20261008064956").match(
    /create function public.bm_mark_notification_read\([\s\S]*?\$\$;/,
  )[0];
  await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create schema bm_private; create table auth.users(id uuid primary key);
 create table bm_relationships(id uuid primary key);
 create table bm_notifications(id uuid primary key,user_id uuid,relationship_id uuid,read_at timestamptz,created_at timestamptz);
 create table bm_reminder_completions(relationship_id uuid,day date,reminder_id uuid);
 create function auth.uid() returns uuid language sql as $$select md5('alice')::uuid$$;
 grant usage on schema auth to authenticated;
 create function bm_private.role_in(uuid) returns text language sql as $$select case when $1=md5('active')::uuid then 'member' end$$;
 ${base}
 insert into bm_notifications(id,user_id,relationship_id) select md5(i::text)::uuid,md5(case when i=2 then 'bob' else 'alice' end)::uuid,md5(case when i=3 then 'old' else 'active' end)::uuid from generate_series(1,3) i;
 ${sql("20261208025257")}
 ${sql("20261208025332")}
 ${sql("20261209031018")}`);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.exec("select * from bm_sentry_devices"), { code: "42501" });
    await assert.rejects(db.exec("select bm_sentry_dispatch('test','dummy')"), { code: "42501" });
    if (role === "anon")
      await assert.rejects(db.exec("select bm_mark_notifications_read('{}')"), { code: "42501" });
    await db.exec("reset role");
  }
  await db.exec("set role authenticated");
  await assert.rejects(
    db.exec("select bm_mark_notifications_read(array_fill(md5('1')::uuid,array[101]))"),
    { code: "22023" },
  );
  await db.exec(
    "select bm_mark_notifications_read(array[md5('1')::uuid,md5('2')::uuid,md5('3')::uuid,md5('1')::uuid,null]); reset role",
  );
  assert.deepEqual(
    (
      await db.query(
        "select id=md5('1')::uuid as own from bm_notifications where read_at is not null",
      )
    ).rows,
    [{ own: true }],
  );
  console.log(
    "Isolated migration, synthetic recipient and relationship filters, batch limit and role grants passed.",
  );
  await db.close();
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
