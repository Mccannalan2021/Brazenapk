const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const configPath = require.resolve("../app.config.js");
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "brazen-firebase-"));
const validFile = path.join(tempDir, "google-services-valid.json");
const invalidFile = path.join(tempDir, "google-services-wrong-package.json");

fs.writeFileSync(validFile, JSON.stringify({
  client: [{ client_info: { android_client_info: { package_name: "brazen.scott.dev" } } }],
}));
fs.writeFileSync(invalidFile, JSON.stringify({
  client: [{ client_info: { android_client_info: { package_name: "brazen.scott" } } }],
}));

function config(variant, googleFile, envName = "BRAZEN_DEV_GOOGLE_SERVICES_FILE") {
  if (variant) process.env.APP_VARIANT = variant; else delete process.env.APP_VARIANT;
  delete process.env.BRAZEN_DEV_GOOGLE_SERVICES_FILE;
  delete process.env.BRAZEN_DEV_GOOGLE_SERVICES;
  if (googleFile) process.env[envName] = googleFile;
  delete require.cache[configPath];
  return require(configPath);
}

try {
  const appConfigSource = fs.readFileSync(configPath, "utf8");
  assert.match(appConfigSource, /play-services-cast:22\.3\.1/);
  assert.match(appConfigSource, /play-services-cast-framework:22\.3\.1/);
  assert.match(appConfigSource, /org\.gradle\.jvmargs/);
  assert.match(appConfigSource, /-Xmx4g/);
  assert.match(appConfigSource, /org\.gradle\.workers\.max/);
  assert.match(appConfigSource, /kotlin\.compiler\.execution\.strategy/);

  const production = config();
  assert(production.plugins.some(plugin => typeof plugin === "function" && plugin.name === "withAndroidBuildMemory"));
  assert.equal(production.android.package, "brazen.scott");
  assert(production.plugins.includes("./plugins/withBrazenSentry"));
  assert.equal(production.android.runtimeVersion, "6.0.59-sentry-voice-standard");
  assert.equal(production.android.googleServicesFile, "./google-services.json");
  assert.equal(production.extra.androidRemotePushEnabled, true);
  assert.equal(production.extra.androidRemotePushDisabled, undefined);

  const dev = config("devapk");
  assert.equal(dev.android.package, "brazen.scott.dev");
  assert.equal(dev.android.runtimeVersion, "6.0.59-sentry-voice-dev");
  assert.equal(dev.android.googleServicesFile, "./google-services.dev.json");
  assert.equal(dev.extra.androidRemotePushEnabled, true);
  assert.equal(dev.extra.androidRemotePushDisabled, undefined);
  assert.notEqual(dev.version, production.version, "Native Firebase changes require a separate dev runtime");
  assert.equal(production.version, "6.0.55");
  assert.equal(dev.version, "6.0.56");
  const firebase = JSON.parse(fs.readFileSync(path.join(path.dirname(configPath), dev.android.googleServicesFile), "utf8"));
  assert.equal(firebase.project_info.project_id, "brazen-c1bbb");
  assert.equal(firebase.client.length, 1);
  assert.equal(firebase.client[0].client_info.android_client_info.package_name, "brazen.scott.dev");
  assert.equal(firebase.client[0].client_info.mobilesdk_app_id, "1:996315264932:android:bb43df613c2c7c1317f331");
  assert.ok(firebase.client[0].api_key?.length);
  assert.equal(firebase.private_key, undefined);

  process.env.BRAZEN_LEGACY_DEV_OTA = "1";
  const legacyOta = config("devapk");
  assert.equal(legacyOta.version, "6.0.55");
  assert.equal(legacyOta.android.runtimeVersion, undefined);
  assert.equal(legacyOta.android.package, "brazen.scott.dev");
  assert.equal(legacyOta.android.googleServicesFile, undefined);
  assert.equal(legacyOta.extra.androidRemotePushEnabled, false);
  assert.equal(legacyOta.extra.androidRemotePushDisabled, true);
  process.env.EAS_BUILD = "true";
  assert.throws(() => config("devapk"), /Legacy dev OTA flag/);
  delete process.env.EAS_BUILD;
  delete process.env.BRAZEN_LEGACY_DEV_OTA;

  process.env.BRAZEN_PRE_SENTRY_OTA = "1";
  const preSentryDev = config("devapk");
  assert.equal(preSentryDev.version, "6.0.56");
  assert.equal(preSentryDev.android.runtimeVersion, undefined);
  assert.equal(preSentryDev.extra.androidRemotePushEnabled, true);
  assert(!preSentryDev.plugins.includes("./plugins/withBrazenSentry"));
  const preSentryStandard = config();
  assert.equal(preSentryStandard.version, "6.0.55");
  assert.equal(preSentryStandard.android.runtimeVersion, undefined);
  process.env.EAS_BUILD = "true";
  assert.throws(() => config("devapk"), /Pre-Sentry OTA flag/);
  delete process.env.EAS_BUILD;
  delete process.env.BRAZEN_PRE_SENTRY_OTA;

  const registered = config("devapk", validFile);
  assert.equal(registered.android.googleServicesFile, validFile);
  assert.equal(registered.extra.androidRemotePushEnabled, true);
  assert.equal(registered.extra.androidRemotePushDisabled, undefined);

  const legacy = config("devapk", validFile, "BRAZEN_DEV_GOOGLE_SERVICES");
  assert.equal(legacy.android.googleServicesFile, validFile);
  assert.equal(legacy.extra.androidRemotePushEnabled, true);

  assert.throws(
    () => config("devapk", invalidFile),
    /must include a Firebase client for brazen\.scott\.dev/
  );
  console.log("Android production and isolated dev Firebase configuration checks passed.");
} finally {
  delete process.env.APP_VARIANT;
  delete process.env.BRAZEN_DEV_GOOGLE_SERVICES_FILE;
  delete process.env.BRAZEN_DEV_GOOGLE_SERVICES;
  delete process.env.BRAZEN_LEGACY_DEV_OTA;
  delete process.env.BRAZEN_PRE_SENTRY_OTA;
  fs.rmSync(tempDir, { recursive: true, force: true });
}

const sentryScopeSource = fs.readFileSync(path.join(path.dirname(configPath),"lib/bm/sentry.ts"),"utf8");
assert.match(sentryScopeSource,/uid \+ ":" \+ rid/);
assert.match(sentryScopeSource,/sentryScope\(owner, relationship\)/);
const sentryProvider = fs.readFileSync(path.join(path.dirname(configPath),"lib/bm/provider.tsx"),"utf8");
assert.match(sentryProvider,/selectSentryAccount\(uid, context.relationship_id\)/);
assert.match(sentryProvider,/prepareSentryAccount\(next\?\.user.id/);
const sentryModule = fs.readFileSync(path.join(path.dirname(configPath),"modules/brazen-sentry/android/src/main/java/expo/modules/brazensentry/SentryModule.kt"),"utf8");
assert.match(sentryModule,/store.savePairing\(owner, pairing, stopBoth\)/);
assert.match(sentryModule,/SentryRelay.revoke\(pairing\)/);

assert.match(sentryModule,/store.clearPairing\(owner, pairing\?\.optString\("secret"\)\)/);

const sentryRoot=path.join(path.dirname(configPath),"modules/brazen-sentry/android/src/main/java/expo/modules/brazensentry/");
const sentryService=fs.readFileSync(path.join(sentryRoot,"SentryService.kt"),"utf8");
const sentryActivity=fs.readFileSync(path.join(sentryRoot,"SentryActivity.kt"),"utf8");
const sentryStore=fs.readFileSync(path.join(sentryRoot,"SentryStore.kt"),"utf8");
assert.match(sentryActivity,/store.verifyPin\(owner, pin\)/);
assert.match(sentryActivity,/store.savePin\(owner, pin, confirm\)/);
assert.match(sentryActivity,/SentryService.stopFromPin\(store, owner, stopBoth\)/);
assert.match(sentryStore,/fun clearInterrupted\(expectedOwner: String\?\)/);
assert.match(sentryService,/else store.clearInterrupted\(expectedOwner\)/);
assert.match(sentryService,/age in 0L\.\.45_000L/);
assert.match(sentryService,/listOf\(STATUS_CHANNEL, ALARM_CHANNEL\).all/);
assert.match(sentryService,/handler.removeCallbacks\(overnightExpiry\)/);
console.log("Sentry scoped recovery, stale delivery and notification readiness contracts passed.");

assert.match(sentryService,/SystemClock.elapsedRealtime\(\) >= monitoringExpiresAt/);
