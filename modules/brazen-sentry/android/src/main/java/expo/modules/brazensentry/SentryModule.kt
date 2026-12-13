package expo.modules.brazensentry

import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

class SentryModule : Module() {
  private fun context(): Context = requireNotNull(appContext.reactContext)
  private fun store() = SentryStore(context())

  override fun definition() = ModuleDefinition {
    Name("BrazenSentry")

    Function("state") {
      val ctx = context()
      val store = store()
      SentryService.ensureChannels(ctx)
      val sensors = ctx.getSystemService(SensorManager::class.java)
      val audio = ctx.getSystemService(AudioManager::class.java)
      mapOf(
        "phase" to SentryService.phase(store),
        "pinReady" to store.pinReady(),
        "paired" to (store.pairing() != null),
        "stopBoth" to store.prefs.getBoolean("stopBoth", false),
        "strobe" to store.prefs.getBoolean("strobe", false),
        "flash" to SentryService.hasFlash(ctx),
        "notifications" to SentryService.notificationUsable(ctx),
        "fullScreen" to SentryService.fullScreenAllowed(ctx),
        "motion" to (sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null),
        "wakeSensor" to (SentryService.wakeSensor(sensors) != null),
        "charging" to SentryService.hasExternalPower(ctx),
        "alarmVolume" to audio.getStreamVolume(AudioManager.STREAM_ALARM),
        "lastTrigger" to store.prefs.getString("lastTrigger", null),
        "lastTime" to store.prefs.getLong("lastTime", 0).toDouble(),
        "partnerStatus" to store.prefs.getString("partnerStatus", null),
      )
    }

    AsyncFunction("selectOwner") { owner: String -> switchOwner(owner) }.runOnQueue(Queues.MAIN)
    AsyncFunction("clearOwner") { switchOwner("") }.runOnQueue(Queues.MAIN)
    AsyncFunction("prepareAccount") { uid: String ->
      if (store().owner()?.startsWith(uid + ":") != true) switchOwner("")
    }.runOnQueue(Queues.MAIN)

    Function("setStrobe") { enabled: Boolean ->
      store().prefs.edit().putBoolean("strobe", enabled).apply()
    }

    Function("screenVisible") { visible: Boolean -> SentryService.setScreenVisible(visible) }

    AsyncFunction("pinScreen") { setup: Boolean ->
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(activity, SentryActivity::class.java).putExtra("setup", setup))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("arm") { strobe: Boolean -> start(SentryService.ARM, strobe, false) }.runOnQueue(Queues.MAIN)
    AsyncFunction("testAlarm") { strobe: Boolean, partner: Boolean ->
      start(SentryService.TEST, strobe, partner)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("settings") { target: String ->
      val activity = requireNotNull(appContext.currentActivity)
      val uri = Uri.parse("package:" + activity.packageName)
      val intent = when (target) {
        "fullScreen" -> if (Build.VERSION.SDK_INT >= 34)
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, uri)
          else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        "dnd" -> Intent(Settings.ACTION_ZEN_MODE_PRIORITY_SETTINGS)
        "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        else -> Intent(Settings.ACTION_SOUND_SETTINGS)
      }
      if (runCatching { activity.startActivity(intent) }.isFailure)
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri))
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pair") { url: String, key: String, jwt: String, relationship: String,
                            token: String, stopBoth: Boolean, owner: String ->
      val store = store()
      check(owner.endsWith(":" + relationship) && store.owner() == owner && store.pinReady()) { "Set your Sentry PIN first." }
      val secret = store.pairing()?.optString("secret")?.takeIf(String::isNotEmpty) ?: SentryStore.randomSecret()
      val response = SentryRelay.request(url, key, jwt, JSONObject()
        .put("action", "register").put("relationship", relationship)
        .put("deviceSecret", secret).put("token", token).put("stopBoth", stopBoth))
      val pairing = JSONObject().put("url", url).put("key", key).put("secret", secret)
      if (!store.savePairing(owner, pairing, stopBoth)) {
        runCatching { SentryRelay.revoke(pairing) }
        error("Sentry account or relationship changed.")
      }
      response.optBoolean("partnerReady")
    }

    AsyncFunction("partnerReady") {
      SentryRelay(store()).call("status")?.optBoolean("partnerReady") ?: false
    }

    AsyncFunction("unpair") {
      val store = store()
      val owner = store.owner()
      val pairing = store.pairing(owner)
      try {
        if (pairing != null) SentryRelay.revoke(pairing)
      } finally {
        store.clearPairing(owner, pairing?.optString("secret"))
      }
      Unit
    }

    AsyncFunction("checkPartner") { SentryService.requestCheck(context()) }.runOnQueue(Queues.MAIN)
  }

  private fun switchOwner(owner: String) {
    val store = store()
    if (store.owner() == owner) return
    val previousPairing = store.pairing()
    SentryService.stopForAccountChange()
    store.selectOwner(owner)
    if (previousPairing != null) Thread { runCatching { SentryRelay.revoke(previousPairing) } }.start()
  }

  private fun start(action: String, strobe: Boolean, partner: Boolean) {
    val ctx = context()
    val store = store()
    check(appContext.currentActivity != null && store.pinReady()) { "Set your Sentry PIN first." }
    check(!store.owner().isNullOrEmpty()) { "Open Sentry Mode from your account." }
    check(SentryService.phase(store) in listOf("off", "interrupted")) { "Disarm Sentry first." }
    check(!partner || store.pairing() != null) { "Connect partner alarms first." }
    check(SentryService.notificationUsable(ctx)) { "Allow Sentry alarm notifications first." }
    check(ctx.getSystemService(AudioManager::class.java).getStreamVolume(AudioManager.STREAM_ALARM) > 0) { "Set a comfortable Android alarm volume first." }
    store.prefs.edit().putBoolean("strobe", strobe).commit()
    ContextCompat.startForegroundService(ctx, Intent(ctx, SentryService::class.java)
      .setAction(action).putExtra("partner", partner))
  }
}
