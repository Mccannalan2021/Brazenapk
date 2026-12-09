const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const dir = path.join(root, "supabase", "migrations");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const active = fs.readdirSync(dir).filter(name => name.endsWith(".sql")).sort();
const activeVersions = active.map(name => name.match(/^(\d{14})_/ )?.[1]);
assert.ok(activeVersions.every(Boolean), "every active migration must use a 14-digit version prefix");
assert.equal(new Set(activeVersions).size, activeVersions.length, "migration version prefixes must be unique");

const expected = [
  ...manifest.development_migrations.map(x => x.version),
  ...(manifest.pending_development_migrations ?? []).map(x => x.version),
  ...manifest.production_only_hotfixes.map(x => x.version)
].sort();
assert.deepEqual(activeVersions.slice().sort(), expected, "active migration files must exactly match the development ledger, pending migrations, and production-only hotfixes");

for (const item of manifest.historical_placeholders_without_recovered_sql) {
  const file = path.join(dir, `${item.version}_${item.name}.sql`);
  assert.ok(fs.existsSync(file), `missing historical placeholder ${item.version}`);
  assert.match(fs.readFileSync(file, "utf8"), /Historical migration placeholder/);
}
for (const name of manifest.archived_noncanonical_or_development_only_files) {
  assert.ok(!active.includes(name), `noncanonical or development-only migration must stay out of active migrations: ${name}`);
}
assert.ok(manifest.production_review_blockers.some(x => x.version === "20261201073544"));
assert.ok(manifest.production_review_blockers.some(x => x.version === "20261201073652"));
assert.ok(manifest.production_review_blockers.some(x => x.version === "20261205212407"));
assert.ok(manifest.production_review_blockers.some(x => x.version === "20261206210231"));
assert.ok(manifest.production_review_blockers.some(x => x.version === "20261207051110"));
const definerHardening = fs.readFileSync(path.join(dir, "20261207051110_harden_public_security_definer_search_paths.sql"), "utf8");
assert.equal((definerHardening.match(/SET search_path = ''/g) ?? []).length, 9, "all nine new SECURITY DEFINER functions must use an empty search_path");

console.log(`Migration inventory passed: ${active.length} active files, ${manifest.production_missing_development_migrations.length} production-pending versions documented.`);

// Family-life cards must not use a partner-readable account-wide JSON record.
const life = fs.readFileSync(path.join(dir, "20261207075526_relationship_scoped_life_details.sql"), "utf8");
assert.match(life, /alter table public\.bm_life_details enable row level security/i);
for (const op of ["read", "insert", "update", "delete"]) assert.match(life, new RegExp("create policy life_details_" + op, "i"));
assert.match(life, /r\.closed_at is null/i);
assert.match(life, /grant update\(category,title,detail,done\)/i);
assert.match(life, /create trigger reject_legacy_life_details/i);
const lifeScreen = fs.readFileSync(path.join(root, "components/bm/life-details.tsx"), "utf8");
assert.match(lifeScreen, /from\("bm_life_details"\)/);
assert.doesNotMatch(lifeScreen, /patchDesireAnswers|useDesire/);
assert.match(lifeScreen, /dataKey\(uid \?\? "", rid \?\? ""/);

// Reciprocal penance is separate from legacy deadline/point controls and role-restricted.
const hisPenance = fs.readFileSync(path.join(dir,"20261207224343_husband_penance_requests.sql"),"utf8");
assert.match(hisPenance,/alter table public\.bm_husband_penance enable row level security/i);
assert.match(hisPenance,/grant update\(state\)/i);
assert.match(hisPenance,/w\.role='wife'/);
assert.match(hisPenance,/h\.role='husband'/);
assert.match(hisPenance,/r\.closed_at is null/i);
assert.match(hisPenance,/old\.state='pending' and new\.state in \('accepted','declined'\)/);
assert.match(hisPenance,/old\.state in \('pending','accepted','completed'\) and new\.state='cancelled'/);
assert.doesNotMatch(hisPenance,/security definer/i);
const hisPenanceUI = fs.readFileSync(path.join(root,"components/bm/husband-penance.tsx"),"utf8");
assert.match(hisPenanceUI,/\.eq\("state",row\.state\)/);
assert.match(hisPenanceUI,/dataKey\(uid,rid,"husband-penance"\)/);
assert.match(hisPenanceUI,/uid !== wife/);
assert.match(hisPenanceUI,/enabledInDev/);
