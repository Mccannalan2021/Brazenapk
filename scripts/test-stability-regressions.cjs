const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pinCastSdk } = require("../plugins/withPinnedCastSdk");
const gradle = "buildscript { }\n";
const pinned = pinCastSdk(gradle);
assert.ok(pinned.includes("rootProject.ext.set('castFrameworkVersion', '22.3.1')"));
assert.equal(pinCastSdk(pinned), pinned);
assert.ok(pinned.includes("resolutionStrategy.force 'com.google.android.gms:play-services-cast-framework:22.3.1'"));
assert.ok(pinned.includes("allprojects {"));
assert.ok(pinned.includes("configurations.configureEach {"));
const legacy = gradle + "// BRAZEN_PINNED_CAST_SDK\nrootProject.ext.set('castFrameworkVersion', '22.3.1')\n";
const migrated = pinCastSdk(legacy);
assert.ok(migrated.includes("resolutionStrategy.force"));
assert.equal(pinCastSdk(migrated), migrated);
assert.equal((migrated.match(/\/\/ BRAZEN_PINNED_CAST_SDK/g) || []).length, 1);

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
// Source regression checks for the crash and privacy defaults. These do not
// replace rendering the component or receiving push on a physical device.
const guided = read("components/bm/guided-experiences.tsx");
assert.ok(guided.includes("useState<number>(() => experiences[selected]?.minutes ?? 30)"));
assert.ok(guided.includes("() => { setMusicChoice(i); resetReady(); }"));
const push = read("lib/bm/push.ts");
assert.ok(push.includes("shouldShowBanner: false"));
assert.ok(push.includes("shouldPlaySound: false"));
assert.ok(push.indexOf("setNotificationChannelAsync") < push.indexOf("requestPermissionsAsync"));
console.log("Cast pin and source regression guards passed.");
