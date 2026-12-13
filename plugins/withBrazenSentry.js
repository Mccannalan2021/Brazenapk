const { withAndroidManifest, withMainActivity } = require("expo/config-plugins");

module.exports = function withBrazenSentry(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    const app = manifest.application?.[0];
    if (!app) throw new Error("Android application manifest entry is missing.");
    const name = "expo.modules.notifications.service.ExpoFirebaseMessagingService";
    app.service ??= [];
    if (!app.service.some((entry) => entry.$["android:name"] === name)) {
      app.service.push({ $: { "android:name": name, "tools:node": "remove" } });
    }
    return mod;
  });

  return withMainActivity(config, (mod) => {
    const marker = "// Brazen Sentry input dispatch";
    const { contents, language } = mod.modResults;
    if (language !== "kt") throw new Error("Sentry requires a Kotlin MainActivity.");
    const declaration = "class MainActivity : ReactActivity() {";
    if (!contents.includes(marker)) {
      if (!contents.includes(declaration))
        throw new Error("Could not locate the MainActivity declaration.");
      mod.modResults.contents = contents.replace(
        declaration,
        `${declaration}
  ${marker}
  override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
    if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
      expo.modules.brazensentry.SentryService.appInput("button")
    }
    return super.dispatchKeyEvent(event)
  }

  override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean {
    if (event.actionMasked == android.view.MotionEvent.ACTION_DOWN) {
      expo.modules.brazensentry.SentryService.appInput("touch")
    }
    return super.dispatchTouchEvent(event)
  }
`,
      );
    }
    return mod;
  });
};
