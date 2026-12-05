const isDevApk = process.env.APP_VARIANT === "devapk";
const devAndroidPackage = "brazen.scott.dev";
// In EAS Preview, set this file variable to the Firebase config for the dev app.
// Without it the internal APK still builds, but Android remote push is disabled.
const devGoogleServicesFile = isDevApk
  ? process.env.BRAZEN_DEV_GOOGLE_SERVICES_FILE?.trim()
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

module.exports = {
  android: {
    adaptiveIcon: {
      foregroundImage: "./assets/images/adaptive-icon.png",
      backgroundColor: "#0D0507"
    },
    ...(isDevApk
      ? (devGoogleServicesFile ? { googleServicesFile: devGoogleServicesFile } : {})
      : { googleServicesFile: "./google-services.json" }),
    package: isDevApk ? devAndroidPackage : "brazen.scott",
    versionCode: 129,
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
  icon: "https://v2-assets.draftbit.media/a461e2d45e/icon-2026-10-08T06:49:01.693Z.png",
  ios: {
    supportsTablet: true,
    bundleIdentifier: isDevApk ? "brazen.scott.dev" : "brazen.scott",
    buildNumber: "129",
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
    [
      "expo-image-picker",
      {
        photosPermission: "Allow $(PRODUCT_NAME) to share your photos and videos privately with your partner.",
        cameraPermission: "Allow $(PRODUCT_NAME) to take photos and videos to share privately with your partner.",
        microphonePermission: "Allow $(PRODUCT_NAME) to record sound with the videos you share."
      }
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: false } }],
    ["expo-router", {}]
  ],
  scheme: isDevApk ? ["brazenmalice-dev", "brazenmalice", "brazenmallice"] : ["brazenmalice", "brazenmallice"],
  owner: "almc00039s-team",
  slug: "alan-man",
  splash: { image: "./assets/images/splash.png", resizeMode: "cover", backgroundColor: "#0D0507" },
  userInterfaceStyle: "automatic",
  version: "6.0.53",
  updates: {
    url: "https://u.expo.dev/5f85ad4f-0842-4cb5-8f81-248a4c0fcab6",
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0
  },
  runtimeVersion: { policy: "appVersion" },
  web: {
    bundler: "metro",
    output: "single",
    favicon: "./assets/images/favicon.png",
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
    ...(isDevApk && !devGoogleServicesFile ? { androidRemotePushDisabled: true } : {}),
    eas: {
      projectId: "5f85ad4f-0842-4cb5-8f81-248a4c0fcab6"
    }
  },
  jsEngine: undefined
};
