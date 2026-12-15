import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { games, puzzle, quick, lands, type World } from "../lib/bm/pet-world.ts";
const db = new PGlite();
const id = (n: number) => "00000000-0000-0000-0000-00000000000" + n;
await db.exec(
  `
create schema auth;create role anon;create role authenticated;create publication supabase_realtime;
create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
create table bm_relationships(id uuid primary key,closed_at timestamp);
create table bm_members(user_id uuid,relationship_id uuid);
grant usage on schema auth to authenticated;
grant select on bm_members,bm_relationships to authenticated;
insert into bm_relationships values('${id(0)}',null);
insert into bm_members values('${id(1)}','${id(0)}'),('${id(2)}','${id(0)}');
` + readFileSync("docs/backend/pet-world.sql", "utf8"),
);
let world: World = { revision: 0, xp: 0, daily: 0 };
async function move(user: number, op: string, n = 0, v = 0, rev = world.revision) {
  await db.exec("set app.uid='" + id(user) + "'");
  world = (
    await db.query<{ w: World }>("select bm_pet_world_move($1,$2,$3,$4,$5) w", [
      id(0),
      rev,
      op,
      n,
      v,
    ])
  ).rows[0].w;
}
await assert.rejects(move(3, "read"));
await move(1, "read");
await db.exec("set role authenticated");
assert.equal((await db.query("select * from bm_pet_world")).rows.length, 1);
await db.exec("set app.uid='" + id(3) + "'");
assert.equal((await db.query("select * from bm_pet_world")).rows.length, 0);
await assert.rejects(db.exec("update bm_pet_world set revision=99"));
await db.exec("reset role");
await move(1, "care");
await move(1, "care");
assert.equal(world.xp, 0);
await move(2, "care");
assert.equal(world.xp, 10);
await assert.rejects(move(2, "care", 0, 0, 2));
await move(1, "quest");
await assert.rejects(move(1, "quest"));
await move(2, "quest");
await assert.rejects(move(2, "quest"));
await assert.rejects(move(2, "place", 0, 7));
await move(1, "wall", 1, 2);
await move(2, "side", 1, 1);
assert.equal(world.wall?.[1], 2);
assert.equal(world.side?.[1], 1);
await move(1, "invite", 2);
await move(2, "dismiss");
assert.equal(world.invite, undefined);
assert.equal(games.length + quick.length, 24);
for (const g of games.keys()) {
  await move(1, "start", g);
  const saved = world.round;
  await move(1, "pause");
  await move(2, "start", g);
  assert.deepEqual(world.round, saved);
  await assert.rejects(move(2, "play", g));
  await assert.rejects(move(1, "play", g, 5));
  for (let i = 0; i < (g < 10 ? 8 : 24); i++) {
    const round = world.round!;
    assert.equal(round.step, i);
    const turn = puzzle(round);
    await move((i % 2) + 1, "play", g, turn.free ? (turn.answer + 1) % 4 : turn.answer);
  }
  assert.equal(world.wins?.[g], 1);
  assert.equal(world.round, undefined);
}
assert.equal(world.xp, 150);
await db.exec('update bm_pet_world set body=body||\'{"day":"old","xp":900}\'');
await move(2, "story", 0, 1);
await move(1, "story", 0, 0);
assert.equal(world.chapter, undefined);
for (let i = 0; i < lands.length * 5; i++) {
  await move(2, "story", i);
  await move(1, "story", i);
}
assert.equal(world.chapter, 40);
assert.equal(world.daily, 150);
await db.exec("update bm_relationships set closed_at=now()");
await assert.rejects(move(1, "read"));
await db.close();
console.log("Pet world checks passed");
