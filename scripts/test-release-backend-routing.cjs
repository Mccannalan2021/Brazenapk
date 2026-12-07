const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const release = read(".github/workflows/android-release.yml");
const ota = read(".github/workflows/publish-ota-update.yml");
const apk = read(".github/workflows/android-apk.yml");

const previewUrl = "https://ponctxvihhgtkxeyczcu.supabase.co";
const productionUrl = "https://qpvtzwxqogklwpdkwknc.supabase.co";

// Native release must fail closed and map each build profile to its own backend.
assert.match(release, /BUILD_PROFILE.*production/);
assert.ok(release.includes(productionUrl), "production EAS build must pin the production Supabase project");
assert.ok(release.includes(previewUrl), "preview EAS build must pin the development Supabase project");
assert.match(release, /PRODUCTION_SUPABASE_PUBLISHABLE_KEY/);
assert.match(release, /PRODUCTION_BACKEND_RELEASE_READY/);
assert.match(release, /PREVIEW_SUPABASE_PUBLISHABLE_KEY/);

// OTA publication must apply the same backend identity check per channel.
assert.ok(ota.includes(productionUrl), "production OTA must pin the production Supabase project");
assert.ok(ota.includes(previewUrl), "preview OTA must pin the development Supabase project");
assert.match(ota, /matrix\.channel == 'production'/);
assert.match(ota, /PRODUCTION_BACKEND_RELEASE_READY/);

// Public beta APK must never target production.
assert.ok(apk.includes(previewUrl), "Android beta APK must pin the development Supabase project");
assert.ok(!apk.includes(productionUrl), "Android beta APK workflow must not contain production backend routing");

console.log("Android release, OTA, and beta backend-routing checks passed.");
