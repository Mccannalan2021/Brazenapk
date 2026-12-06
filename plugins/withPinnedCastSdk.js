// react-native-google-cast 4.9.1 defaults to a dynamic "+" Cast SDK.
// 23.0.0 pulls MediaRouter 1.9.0-beta01 (requires compile SDK 37 / AGP 9.1).
// 22.3.1 predates that change. Keep the native toolchain unchanged until a
// compatible Expo upgrade is validated. This is a native runtime change.
// https://developers.google.com/cast/docs/release-notes
const { withProjectBuildGradle } = require("@expo/config-plugins");

const marker = "// BRAZEN_PINNED_CAST_SDK";
const pin = marker + "\nrootProject.ext.set('castFrameworkVersion', '22.3.1')\n";

function pinCastSdk(contents) {
  if (contents.includes(marker)) return contents;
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
