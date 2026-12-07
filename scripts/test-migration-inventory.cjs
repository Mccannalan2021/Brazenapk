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
  ...manifest.production_only_hotfixes.map(x => x.version)
].sort();
assert.deepEqual(activeVersions.slice().sort(), expected, "active migration files must exactly match the development ledger plus production-only hotfixes");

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
