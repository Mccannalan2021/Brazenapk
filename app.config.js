const { withProjectBuildGradle, withGradleProperties } = require("expo/config-plugins");

const withAndroidBuildMemory = config => withGradleProperties(config, config => {
  const settings = {
    "org.gradle.jvmargs": "-Xmx4g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8",
    "org.gradle.workers.max": "2",
    "org.gradle.parallel": "false",
    "kotlin.compiler.execution.strategy": "in-process"
  };
  for (const [key, value] of Object.entries(settings)) {
    const existing = config.modResults.find(item => item.type === "property" && item.key === key);
    if (existing) existing.value = value;
    else config.modResults.push({ type: "property", key, value });
  }
  return config;
});
const withMediaRouterCompatibility = config => withProjectBuildGradle(config, config => {
  const marker = "// Brazen MediaRouter SDK 36 compatibility";
  if (config.modResults.language !== "groovy") throw new Error("Expected Groovy project Gradle file");
  if (!config.modResults.contents.includes(marker)) {
    config.modResults.contents += `\n${marker}\nallprojects {
    configurations.configureEach {
        // Cast 23.0.0 ships Kotlin 2.4.0 metadata, newer than the SDK 57 compiler.
        // Keep the last compatible Cast 22.3.x patch until the Expo toolchain is upgraded.
        resolutionStrategy.force 'androidx.mediarouter:mediarouter:1.8.1',
            'com.google.android.gms:play-services-cast:22.3.1',
            'com.google.android.gms:play-services-cast-framework:22.3.1'
    }
}\n`;
  }
  return config;
});

const isDevApk = process.env.APP_VARIANT === "devapk";
// Only the OTA publication job sets this flag. Legacy native binaries lack Firebase.
const legacyDevOta = isDevApk && process.env.BRAZEN_LEGACY_DEV_OTA === "1";
if (legacyDevOta && process.env.EAS_BUILD === "true") throw new Error("Legacy dev OTA flag is not a native build profile.");
// Bundle-only compatibility for binaries without the Sentry native module.
const preSentryOta = process.env.BRAZEN_PRE_SENTRY_OTA === "1";
if (preSentryOta && process.env.EAS_BUILD === "true") throw new Error("Pre-Sentry OTA flag is not a native build profile.");
const devAndroidPackage = "brazen.scott.dev";
// The dev package has its own registered Firebase Android client.
// Keep the production configuration unchanged. Optional EAS file variables override
// the checked-in client configuration (which contains no service-account private key).
const devGoogleServicesFile = isDevApk && !legacyDevOta
  ? ((process.env.BRAZEN_DEV_GOOGLE_SERVICES_FILE ?? process.env.BRAZEN_DEV_GOOGLE_SERVICES)?.trim() || "./google-services.dev.json")
  : undefined;
if (devGoogleServicesFile) {
  const fs = require("node:fs");
  const path = require("node:path");
  const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, devGoogleServicesFile), "utf8"));
  if (!config.client?.some(
    client => client.client_info?.android_client_info?.package_name === devAndroidPackage
  )) {
    throw new Error("BRAZEN_DEV_GOOGLE_SERVICES_FILE must include a Firebase client for " + devAndroidPackage);
  }
}
const googleServicesFile = isDevApk ? devGoogleServicesFile : "./google-services.json";

module.exports = {
  android: {
    adaptiveIcon: {
      foregroundImage: "./assets/images/brazen-heart-check.png",
      backgroundColor: "#0D0507"
    },
    ...(googleServicesFile ? { googleServicesFile } : {}),
    package: isDevApk ? devAndroidPackage : "brazen.scott",
    // Sentry has a distinct native runtime; preserve legacy OTA mapping.
    ...(!legacyDevOta && !preSentryOta ? { runtimeVersion: isDevApk ? "6.0.59-sentry-voice-dev" : "6.0.59-sentry-voice-standard" } : {}),
    versionCode: 131,
    allowBackup: false,
    permissions: [
      "android.permission.BLUETOOTH",
      "android.permission.BLUETOOTH_ADMIN",
      "android.permission.BLUETOOTH_ADVERTISE",
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.BLUETOOTH_CONNECT",
      "android.permission.BLUETOOTH_SCAN"
    ],
    blockedPermissions: undefined
  },
  assetBundlePatterns: ["**/*"],
  experiments: { typedRoutes: true, tsconfigPaths: true },
  icon: "./assets/images/brazen-heart-check.png",
  ios: {
    supportsTablet: true,
    bundleIdentifier: isDevApk ? "brazen.scott.dev" : "brazen.scott",
    buildNumber: "131",
    usesAppleSignIn: false,
    requireFullScreen: false,
    associatedDomains: undefined,
    appStoreUrl: undefined,
    isTabletOnly: undefined,
    infoPlist: {
      NSCameraUsageDescription: undefined,
      NSMicrophoneUsageDescription: undefined,
      NSPhotoLibraryUsageDescription: undefined,
      NSPhotoLibraryAddUsageDescription: undefined,
      NSLocationWhenInUseUsageDescription: undefined,
      NSLocationAlwaysUsageDescription: undefined,
      NSContactsUsageDescription: undefined,
      NSCalendarsUsageDescription: undefined,
      NSRemindersUsageDescription: undefined,
      NSMotionUsageDescription: undefined,
      NSFaceIDUsageDescription: undefined,
      NSSpeechRecognitionUsageDescription: undefined,
      NSBluetoothAlwaysUsageDescription: "This app uses Bluetooth to control my device.",
      NSBluetoothPeripheralUsageDescription: "This app uses Bluetooth to control my device.",
      NSAppleMusicUsageDescription: undefined,
      NSUserTrackingUsageDescription: undefined
    },
    privacyManifests: undefined,
    bitcode: undefined
  },
  name: isDevApk ? "Brazen Dev APK" : "Brazen.Scott",
  orientation: "portrait",
  plugins: [
    "expo-font",
    "expo-secure-store",
    "expo-asset",
    "expo-notifications",
    "expo-video",
    "expo-web-browser",
    "expo-image",
    "expo-sharing",
    "expo-splash-screen",
    "expo-status-bar",
    [
      "expo-image-picker",
      {
        photosPermission: "Allow $(PRODUCT_NAME) to share your photos and videos privately with your partner.",
        cameraPermission: "Allow $(PRODUCT_NAME) to take photos and videos to share privately with your partner.",
        microphonePermission: "Allow $(PRODUCT_NAME) to record sound with the videos you share."
      }
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: false } }],
    withAndroidBuildMemory,
    "./plugins/withIntifaceLoopback",
    ...(!legacyDevOta && !preSentryOta ? ["./plugins/withBrazenSentry"] : []),
    withMediaRouterCompatibility,
    ["react-native-google-cast", { receiverAppId: "CC1AD845" }],
    ["expo-router", {}]
  ],
  scheme: isDevApk ? ["brazenmalice-dev", "brazenmalice", "brazenmallice"] : ["brazenmalice", "brazenmallice"],
  owner: "almc00039s-team",
  slug: "alan-man",
  splash: { image: "./assets/images/splash.png", resizeMode: "cover", backgroundColor: "#0D0507" },
  userInterfaceStyle: "automatic",
  // A new native Firebase capability requires a new runtime. Do not deliver this
  // dev bundle to an older dev APK which was compiled without Firebase.
  version: isDevApk && !legacyDevOta ? "6.0.56" : "6.0.55",
  updates: {
    url: "https://u.expo.dev/5f85ad4f-0842-4cb5-8f81-248a4c0fcab6",
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0
  },
  runtimeVersion: { policy: "appVersion" },
  web: {
    bundler: "metro",
    output: "single",
    favicon: "./assets/images/brazen-heart-check.png",
    themeColor: undefined,
    name: "Scott.AI",
    shortName: "Brazen.Scott",
    lang: undefined,
    backgroundColor: undefined,
    description: undefined,
    orientation: undefined,
    startUrl: undefined
  },
  platforms: ["ios", "android", "web"],
  description: undefined,
  locales: undefined,
  extra: {
    androidRemotePushEnabled: !!googleServicesFile,
    ...(isDevApk && !devGoogleServicesFile ? { androidRemotePushDisabled: true } : {}),
    eas: {
      projectId: "5f85ad4f-0842-4cb5-8f81-248a4c0fcab6"
    }
  },
  jsEngine: undefined
};
