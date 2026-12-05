const assert = require("node:assert/strict");
const configPath = require.resolve("../app.config.js");
function config(variant, googleFile) {
  if (variant) process.env.APP_VARIANT = variant; else delete process.env.APP_VARIANT;
  if (googleFile) process.env.BRAZEN_DEV_GOOGLE_SERVICES = googleFile; else delete process.env.BRAZEN_DEV_GOOGLE_SERVICES;
  delete require.cache[configPath];
  return require(configPath);
}
const production = config();
assert.equal(production.android.package, "brazen.scott");
assert.equal(production.android.googleServicesFile, "./google-services.json");
assert.equal(production.extra.androidRemotePushEnabled, true);
const dev = config("devapk");
assert.equal(dev.android.package, "brazen.scott.dev");
assert.equal(dev.android.googleServicesFile, undefined);
assert.equal(dev.extra.androidRemotePushEnabled, false);
const registered = config("devapk", "/path/to/dev-firebase.json");
assert.equal(registered.android.googleServicesFile, "/path/to/dev-firebase.json");
assert.equal(registered.extra.androidRemotePushEnabled, true);
console.log("Android production and dev configuration checks passed.");
