const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const release = read(".github/workflows/android-release.yml");
const ota = read(".github/workflows/publish-ota-update.yml");
const apk = read(".github/workflows/android-apk.yml");
const dev = read(".github/workflows/devapk.yml");
const eas = JSON.parse(read("eas.json"));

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

// Development APKs have a distinct update channel but share the preview backend.
assert.equal(eas.build.devapk.channel, "devapk");
assert.equal(eas.build.devapk.environment, "preview");
assert.equal(eas.build.devapk.env.APP_VARIANT, "devapk");
assert.match(ota, /name: Publish development APK OTA update\s+if: \$\{\{ matrix\.channel == 'preview' \}\}\s+env:[\s\S]*?APP_VARIANT: devapk\s+run: eas update --platform android --channel devapk --environment preview/);
assert.match(ota, /github\.event_name == 'push' && fromJSON\('\["preview"\]'\)/);
assert.ok(!ota.includes("--environment devapk"), "development OTA must not invent an EAS environment");

// Native builds must never be automatically dispatched.
for (const workflow of [release, apk, dev]) {
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s{2}(?:push|pull_request|schedule|workflow_run):/m);
}
assert.match(dev, /inputs\.confirm_build == true/);
assert.match(release, /inputs\.confirm_build == true/);
assert.match(apk, /inputs\.confirm_build == true/);
assert.match(apk, /confirm_build:[\s\S]*?default: false/);
assert.match(apk, /ref: App/);
assert.match(apk, /target_commitish: \$\{\{ steps\.source\.outputs\.sha \}\}/);

// Public beta APK must never target production.
assert.ok(apk.includes(previewUrl), "Android beta APK must pin the development Supabase project");
assert.ok(!apk.includes(productionUrl), "Android beta APK workflow must not contain production backend routing");

// Device troubleshooting must display the actual native version, runtime and channel.
const updateScreen = read("components/bm/updates.tsx");
for (const field of ["Updates.channel", "Updates.runtimeVersion", "Updates.updateId", "Updates.isEmbeddedLaunch", "Application.nativeBuildVersion"]) {
  assert.ok(updateScreen.includes(field), "missing installed update detail: " + field);
}
assert.match(updateScreen, /Updates\.isEnabled/);
assert.match(updateScreen, /if \(busy\.current\) return/);
assert.match(updateScreen, /disabled=\{checking \|\| !canUpdate\}/);
console.log("Android release, OTA, beta routing and update diagnostics checks passed.");

// Solo reflection is explicitly selected; shared mode still requires two local confirmations.
const guided = read("components/bm/guided-experiences.tsx");
assert.match(guided, /const ready = firstReady && \(solo \|\| secondReady\)/);
assert.match(guided, /chip\("Solo", solo, \(\) => \{ setSolo\(true\); resetReady\(\); \}\)/);
assert.match(guided, /solo \? soloCues\[selected\]/);
assert.match(guided, /if \(!ready \|\| phase !== "paused"\) return/);
assert.match(guided, /deadline\.current = null; pausedMs\.current = 0; resetReady\(\); setPhase\("ended"\)/);

// OTA quality checks are on the exact commit being published, not a moving branch.
assert.match(ota, /ref: \$\{\{ github\.sha \}\}/);
assert.ok(ota.indexOf("Validate exact release source") < ota.indexOf("Sync Supabase client settings to EAS environment"));
assert.ok(ota.indexOf("yarn typecheck") < ota.indexOf("Publish Android OTA update"));
assert.match(ota, /Reject outdated or wrong-branch releases/);
assert.match(ota, /\[\[ "\$latest" == "\$GITHUB_SHA" \]\]/);
const hostName = read("lib/bm/host-name.ts");
assert.match(hostName, /HOST_PAUSED_IN_DEVELOPMENT/);
assert.ok(hostName.includes(previewUrl));
assert.ok(!hostName.includes(productionUrl));
assert.match(read("components/bm/host.tsx"), /if \(HOST_PAUSED_IN_DEVELOPMENT\) return <PausedHostScreen/);
assert.match(read("components/bm/advice.tsx"), /if \(HOST_PAUSED_IN_DEVELOPMENT\) return <PausedHostScreen/);

assert.match(ota,/name: Publish compatible OTA for existing development APKs[\s\S]*?BRAZEN_LEGACY_DEV_OTA: "1"[\s\S]*?--channel devapk --environment preview/);
const notice = read("components/bm/update-notice.tsx");
assert.match(notice,/authStorage\.setItem\(key,release\)/);
assert.match(notice,/router\.push\(R\.updates\)/);
assert.match(read("components/bm/home.tsx"),/<UpdateNotice key=\{myId\} uid=\{myId\}/);

// First Home open must contain the entire recent release-day recap (not a summary).
assert.match(notice,/recentReleaseNotes\(\)/);
assert.match(notice,/recap\.map\(/);
assert.match(notice,/nestedScrollEnabled/);
assert.match(notice,/label="Got it" onPress=\{dismiss\}/);
assert.match(notice,/What's new in the last 24 hours/);
const tsRecap=require("typescript");
const vmRecap=require("node:vm");
const recapExports={};
vmRecap.runInNewContext(tsRecap.transpileModule(read("lib/bm/release-recap.ts"),{compilerOptions:{module:tsRecap.ModuleKind.CommonJS,target:tsRecap.ScriptTarget.ES2022}}).outputText,{exports:recapExports,require(name){if(name==="./updates")return {UPDATES:[]};throw Error(name);}});
const example=[{date:"2026-12-07",items:["one","two"]},{date:"2026-12-06",items:["older"]},{date:"2026-12-11",items:["future"]},{date:"2026-12-07",items:["three"]}];
assert.equal(recapExports.recentReleaseNotes(example).map(x=>x.text).join(","),"one,two,three");
assert.equal(recapExports.recentReleaseNotes([]).length,0);

// Preserve both existing development runtimes while adding the distinct Sentry runtime.
assert.match(ota, /name: Publish Android OTA update\s+env:[\s\S]*?BRAZEN_PRE_SENTRY_OTA: "1"\s+run: eas update/);
assert.match(ota, /name: Publish compatible OTA for existing Performance 3\.0 APKs[\s\S]*?APP_VARIANT: devapk\s+BRAZEN_PRE_SENTRY_OTA: "1"\s+run: eas update --platform android --channel devapk --environment preview/);

// Standard native runtime is distinct from the development runtime. Keep legacy mapping too.
assert.match(ota,/name: Publish standard Sentry and guidance OTA\s+env:[\s\S]*?run: eas update --platform android --channel "\$OTA_CHANNEL" --environment "\$OTA_CHANNEL"/);
assert.match(ota,/name: Publish compatible OTA for existing Performance 3\.0 APKs[\s\S]*?BRAZEN_PRE_SENTRY_OTA: "1"/);
const standardStep=ota.split("name: Publish standard Sentry and guidance OTA")[1].split("      - name:")[0];
assert.doesNotMatch(standardStep,/APP_VARIANT:|BRAZEN_PRE_SENTRY_OTA:|BRAZEN_LEGACY_DEV_OTA:/);
console.log("Standard and development native OTA routing contracts passed.");
