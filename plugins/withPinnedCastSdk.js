// react-native-google-cast 4.9.1 defaults to a dynamic "+" Cast SDK.
// 23.0.0 pulls MediaRouter 1.9.0-beta01 (requires compile SDK 37 / AGP 9.1).
// 22.3.1 predates that change. Keep the native toolchain unchanged until a
// compatible Expo upgrade is validated. This is a native runtime change.
// https://developers.google.com/cast/docs/release-notes
const { withProjectBuildGradle } = require("@expo/config-plugins");

const marker = "// BRAZEN_PINNED_CAST_SDK";
const endMarker = "// END_BRAZEN_PINNED_CAST_SDK";
const version = "22.3.1";
// The Cast config plugin also declares an app-level dynamic dependency.
// The root extension alone cannot override Gradle conflict resolution.
const pin = [
  marker,
  "rootProject.ext.set('castFrameworkVersion', '" + version + "')",
  "allprojects {",
  "    configurations.configureEach {",
  "        resolutionStrategy.force 'com.google.android.gms:play-services-cast-framework:" + version + "'",
  "    }",
  "}",
  endMarker,
  "",
].join("\n");

function pinCastSdk(contents) {
  const start = contents.indexOf(marker);
  if (start >= 0) {
    const end = contents.indexOf(endMarker, start);
    if (end >= 0) {
      return contents.slice(0, start) + pin + contents.slice(end + endMarker.length).replace(/^\r?\n/, "");
    }
    // Upgrade the original one-line pin without deleting unrelated Gradle code.
    const legacy = marker + "\nrootProject.ext.set('castFrameworkVersion', '22.3.1')\n";
    if (!contents.includes(legacy)) throw new Error("Unexpected existing Cast SDK pin");
    return contents.replace(legacy, pin);
  }
  return contents.trimEnd() + "\n\n" + pin;
}

module.exports = function withPinnedCastSdk(config) {
  return withProjectBuildGradle(config, mod => {
    if (mod.modResults.language !== "groovy") {
      throw new Error("Brazen Cast SDK pin requires a Groovy root build.gradle");
    }
    mod.modResults.contents = pinCastSdk(mod.modResults.contents);
    return mod;
  });
};
module.exports.pinCastSdk = pinCastSdk;
