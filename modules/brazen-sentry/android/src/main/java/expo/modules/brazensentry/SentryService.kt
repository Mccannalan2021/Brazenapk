package expo.modules.brazensentry

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.sqrt

class SentryService : Service(), SensorEventListener {
  private data class Incident(val id: String, val trigger: String, val test: Boolean, val remote: Boolean,
                              val startedAt: Long = System.currentTimeMillis())

  private val handler = Handler(Looper.getMainLooper())
  private val network = Executors.newSingleThreadExecutor()
  private val active = linkedMapOf<String, Incident>()
  private val seen = linkedSetOf<String>()
  private val placementLock by lazy { wakeLock("placement") }
  private val sensorLock by lazy { wakeLock("motion") }
  private val alarmLock by lazy { wakeLock("alarm") }
  private lateinit var store: SentryStore
  private lateinit var relay: SentryRelay
  private lateinit var outputs: SentryOutputs
  private lateinit var sensors: SensorManager
  private var baseline: FloatArray? = null
  private var receiverRegistered = false
  private var monitoring = false
  private var sending = false
  private var resync = false
  @Volatile private var stopping = false
  private var armedAt = 0L
  private var monitoringExpiresAt = 0L
  private var latched: Incident? = null
  private var alarmAt = 0L
  private var owner: String? = null
  private var remoteTest = false
  private val powerEvents = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      when (intent.action) {
        Intent.ACTION_SCREEN_ON -> trigger("wake")
        Intent.ACTION_POWER_DISCONNECTED -> trigger("charger")
      }
    }
  }
  private val place = Runnable { armSensors() }
  private val sound = Runnable { soundWhenDue() }
  private val poll = Runnable { syncRelay() }
  private val overnightExpiry = Runnable { if (monitoring) { stopSensing(); recordPhase("interrupted"); updateServiceNotice("Overnight protection ended. Open Sentry to re-arm."); stopSelf() } }

  override fun onCreate() {
    super.onCreate()
    store = SentryStore(this)
    owner = store.owner()
    relay = SentryRelay(store, owner)
    outputs = SentryOutputs(this, handler)
    sensors = getSystemService(SensorManager::class.java)
    seen.addAll(store.prefs.getString("seen", "").orEmpty().split(',').filter(String::isNotEmpty))
    instance = this
    ensureChannels(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (stopping || owner.isNullOrEmpty() || store.owner() != owner || !store.pinReady() || !notificationUsable(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    val foregroundText = if (active.isNotEmpty()) alarmMessage() else "Sentry Mode is running"
    startForeground(SERVICE_NOTIFICATION, notification(foregroundText))
    when (intent?.action) {
      ARM -> if (!engaged()) {
        armedAt = SystemClock.elapsedRealtime() + 15_000
        recordPhase("placement")
        // Handler delays use uptime; keep the CPU awake while the owner locks the screen.
        placementLock.acquire(25_000L)
        handler.postDelayed(place, 15_000)
        updateServiceNotice("Place and lock the phone to arm it.")
        syncRelay()
      }
      TEST -> if (!engaged()) {
        val test = Incident(UUID.randomUUID().toString(), "test", test = true, remote = false)
        remoteTest = intent.getBooleanExtra("partner", false)
        begin(test)
      }
      CHECK -> {
        syncRelay()
        // A revoked or unavailable pairing should never leave a spare service running.
        handler.postDelayed({ if (!engaged() && !sending) stopSelf() }, 15_000)
      }
    }
    return START_NOT_STICKY
  }

  private fun armSensors() {
    try {
      if (stopping || store.owner() != owner) return
      startMonitoring()
    } finally {
      releasePlacementLock()
    }
  }

  private fun startMonitoring() {
    armedAt = 0
    baseline = null
    monitoring = true
    monitoringExpiresAt = SystemClock.elapsedRealtime() + OVERNIGHT_LIMIT
    val wake = wakeSensor(sensors)
    var motion = wake ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    var registered = motion != null && sensors.registerListener(this, motion, SensorManager.SENSOR_DELAY_GAME, 0)
    if (!registered && wake != null) {
      motion = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
      registered = motion != null && sensors.registerListener(this, motion, SensorManager.SENSOR_DELAY_GAME, 0)
    }
    if (registered && motion?.isWakeUpSensor == false) sensorLock.acquire(OVERNIGHT_LIMIT)
    handler.removeCallbacks(overnightExpiry)
    handler.postDelayed(overnightExpiry, OVERNIGHT_LIMIT)
    ContextCompat.registerReceiver(this, powerEvents,
      IntentFilter().apply {
        addAction(Intent.ACTION_POWER_DISCONNECTED)
        addAction(Intent.ACTION_SCREEN_ON)
      }, ContextCompat.RECEIVER_EXPORTED)
    receiverRegistered = true
    recordPhase("armed")
    updateServiceNotice(if (registered) "Armed for movement, wake and charger removal." else "Armed for wake and charger removal; motion sensor unavailable.")
  }

  override fun onSensorChanged(event: SensorEvent) {
    if (!monitoring || latched != null) return
    val reference = baseline ?: event.values.copyOf().also { baseline = it }
    val dx = event.values[0] - reference[0]
    val dy = event.values[1] - reference[1]
    val dz = event.values[2] - reference[2]
    if (sqrt(dx * dx + dy * dy + dz * dz) >= 0.9f) trigger("motion")
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  private fun trigger(reason: String) {
    if (!monitoring || latched != null || active.isNotEmpty()) return
    if (SystemClock.elapsedRealtime() >= monitoringExpiresAt) { overnightExpiry.run(); return }
    latched = Incident(UUID.randomUUID().toString(), reason, test = false, remote = false)
    alarmAt = SystemClock.elapsedRealtime() + TRIGGER_DELAY
    alarmLock.acquire(15_000)
    stopSensing()
    recordPhase("pending")
    handler.postDelayed(sound, TRIGGER_DELAY)
  }

  private fun soundWhenDue() {
    val incident = latched ?: return
    val remaining = alarmAt - SystemClock.elapsedRealtime()
    if (remaining > 0) {
      handler.postDelayed(sound, remaining)
      return
    }
    latched = null
    begin(incident.copy(startedAt = System.currentTimeMillis()))
  }

  private fun begin(incident: Incident) {
    if (incident.id in seen) return
    markSeen(incident.id)
    active[incident.id] = incident
    stopSensing()
    armedAt = 0
    handler.removeCallbacks(place)
    releasePlacementLock()
    recordPhase(if (incident.test) "test" else "alarm")
    store.prefs.edit().putString("lastTrigger", incident.trigger).putLong("lastTime", incident.startedAt)
      .putString("partnerStatus", if (store.pairing() != null) "Waiting for delivery" else "Local alarm").commit()
    if (!incident.remote && (!incident.test || remoteTest)) {
      store.prefs.edit().putString("outbox", JSONObject().put("id", incident.id)
        .put("trigger", incident.trigger).put("test", incident.test).put("startedAt", incident.startedAt)
        .toString()).commit()
    }
    outputs.start(store.prefs.getBoolean("strobe", false))
    updateServiceNotice(alarmMessage())
    val alarmNotice = Notification.Builder(this, ALARM_CHANNEL)
      .setSmallIcon(R.drawable.sentry_notification).setContentTitle("Sentry Mode alarm")
      .setContentText(alarmMessage()).setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true).setOnlyAlertOnce(true)
      .setContentIntent(pinScreen())
    if (fullScreenAllowed(this)) alarmNotice.setFullScreenIntent(pinScreen(), true)
    getSystemService(NotificationManager::class.java).notify(ALARM_NOTIFICATION, alarmNotice.build())
    if (incident.remote) acknowledge(incident.id)
    if (incident.test) handler.postDelayed({ stopIncident(incident.id) }, 10_000)
    syncRelay()
  }

  private fun alarmMessage(): String {
    val incident = active.values.firstOrNull()
    return when {
      incident?.test == true -> "Readiness test. Ends automatically."
      incident?.remote == true -> "Partner Sentry alarm. Tap to enter your PIN."
      else -> "Tap to enter your Sentry PIN."
    }
  }

  internal fun disarm(stopPartner: Boolean) {
    if (stopping) return
    stopping = true
    currentPhase = "off"
    val ids = active.values.filterNot(Incident::test).map(Incident::id)
    store.clearInterrupted(owner)
    if (stopPartner && ids.isNotEmpty() && store.prefs.getBoolean("stopBoth", false)) {
      network.execute {
        ids.forEach { runCatching { relay.call("stop", JSONObject().put("id", it)) } }
        handler.post { stopSelf() }
      }
    } else {
      stopSelf()
    }
    stopSensing()
    handler.removeCallbacks(place)
    releasePlacementLock()
    handler.removeCallbacks(sound)
    handler.removeCallbacks(poll)
    latched = null
    armedAt = 0
    active.clear()
    outputs.stop()
    if (alarmLock.isHeld) alarmLock.release()
    getSystemService(NotificationManager::class.java).cancel(ALARM_NOTIFICATION)
  }

  private fun stopIncident(id: String) {
    if (active.remove(id) == null) return
    if (active.isEmpty() && latched == null) disarm(false)
  }

  private fun syncRelay() {
    if (stopping || instance !== this) return
    if (monitoring && SystemClock.elapsedRealtime() >= monitoringExpiresAt) { overnightExpiry.run(); return }
    handler.removeCallbacks(poll)
    if (store.pairing() == null) {
      if (!engaged()) stopSelf()
      return
    }
    if (sending) {
      resync = true
      return
    }
    sending = true
    val pendingOutbox = store.prefs.getString("outbox", null)
    val outbox = pendingOutbox?.takeIf {
      val age = System.currentTimeMillis() - runCatching { JSONObject(it).getLong("startedAt") }.getOrDefault(0)
      age in 0L..45_000L
    }
    if (pendingOutbox != null && outbox == null) {
      store.prefs.edit().remove("outbox").putString("partnerStatus", "Partner delivery window expired").apply()
    }
    val incidentId = active.values.firstOrNull { !it.remote }?.id
    network.execute {
      val sent = outbox?.takeIf { !stopping && store.owner() == owner }?.let { runCatching { relay.call("publish", JSONObject(it)) }.getOrNull() }
      val status = runCatching { relay.call("pull", JSONObject().putOpt("id", incidentId)) }.getOrNull()
      handler.post {
        sending = false
        if (stopping || instance !== this || store.owner() != owner) return@post
        if (sent != null && store.prefs.getString("outbox", null) == outbox)
          store.prefs.edit().remove("outbox").apply()
        if (status == null && active.values.any { !it.remote }) store.prefs.edit().putString("partnerStatus", "Partner delivery unverified; checking connection").apply()
        status?.let(::applyRelay)
        if (resync) {
          resync = false
          syncRelay()
        } else if (engaged()) handler.postDelayed(poll, 15_000)
        else stopSelf()
      }
    }
  }

  private fun applyRelay(status: JSONObject) {
    val outgoingState = status.optString("delivery")
    if (outgoingState.isNotEmpty()) {
      val remoteReport = when (outgoingState) {
        "acknowledged" -> "Partner alarm started"
        "expired" -> "Partner alarm was missed"
        "unavailable" -> "Partner protection unavailable"
        else -> "Waiting for delivery"
      }
      store.prefs.edit().putString("partnerStatus", remoteReport).apply()
    }
    val events = status.optJSONArray("events") ?: return
    for (index in 0 until events.length()) {
      val event = events.getJSONObject(index)
      val id = event.getString("id")
      val test = event.optBoolean("test")
      when {
        event.optBoolean("stopped") -> { markSeen(id); stopIncident(id) }
        id in seen -> if (active[id]?.remote == true) acknowledge(id)
        event.optBoolean("expired") -> {
          markSeen(id)
          if (!test) store.prefs.edit().putString("partnerStatus", "Missed a partner alarm while offline")
            .putString("lastTrigger", "missed").putLong("lastTime", event.optLong("startedAt")).apply()
          acknowledge(id, missed = true)
        }
        // A partner readiness test must not consume an already armed local session.
        test && engaged() -> {
          markSeen(id)
          acknowledge(id, missed = true)
        }
        else -> begin(Incident(id, event.getString("trigger"), test, remote = true))
      }
    }
  }

  private fun markSeen(id: String) {
    seen.add(id)
    while (seen.size > 96) seen.remove(seen.first())
    store.prefs.edit().putString("seen", seen.joinToString(",")).commit()
  }

  private fun acknowledge(id: String, missed: Boolean = false) {
    network.execute {
      runCatching { relay.call("ack", JSONObject().put("id", id).put("missed", missed)) }
    }
  }

  private fun releasePlacementLock() {
    if (placementLock.isHeld) placementLock.release()
  }

  private fun wakeLock(suffix: String) =
    getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "brazen:sentry-" + suffix)
      .apply { setReferenceCounted(false) }

  private fun engaged() = armedAt != 0L || monitoring || latched != null || active.isNotEmpty()

  private fun recordPhase(phase: String) {
    currentPhase = phase
    store.prefs.edit().putBoolean("engaged", phase != "test").commit()
  }

  private fun stopSensing() {
    monitoring = false
    monitoringExpiresAt = 0L
    handler.removeCallbacks(overnightExpiry)
    if (receiverRegistered) {
      unregisterReceiver(powerEvents)
      receiverRegistered = false
    }
    if (this::sensors.isInitialized) sensors.unregisterListener(this)
    if (sensorLock.isHeld) sensorLock.release()
  }

  private fun pinScreen(): PendingIntent = PendingIntent.getActivity(
    this, 805, Intent(this, SentryActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  private fun notification(message: String): Notification = Notification.Builder(this, STATUS_CHANNEL)
    .setSmallIcon(R.drawable.sentry_notification).setContentTitle("BrazenMalice Sentry Mode")
    .setContentText(message).setOnlyAlertOnce(true).setOngoing(true)
    .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(pinScreen()).build()

  private fun updateServiceNotice(message: String) {
    getSystemService(NotificationManager::class.java).notify(SERVICE_NOTIFICATION, notification(message))
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    releasePlacementLock()
    stopSensing()
    if (alarmLock.isHeld) alarmLock.release()
    outputs.stop()
    network.shutdown()
    getSystemService(NotificationManager::class.java).cancel(ALARM_NOTIFICATION)
    if (instance === this) {
      instance = null
      currentPhase = "off"
    }
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  companion object {
    const val ARM = "sentry.arm"
    const val TEST = "sentry.test"
    const val CHECK = "sentry.check"
    const val STATUS_CHANNEL = "brazen-sentry-status"
    const val ALARM_CHANNEL = "brazen-sentry-alarm"
    private const val SERVICE_NOTIFICATION = 801
    private const val ALARM_NOTIFICATION = 802
    private const val PARTNER_NOTIFICATION = 803
    private const val TRIGGER_DELAY = 3_000L
    private const val OVERNIGHT_LIMIT = 12 * 60 * 60 * 1_000L
    @Volatile private var instance: SentryService? = null
    @Volatile private var currentPhase = "off"
    @Volatile private var sentryScreenVisible = false

    fun setScreenVisible(visible: Boolean) { sentryScreenVisible = visible }

    fun appInput(reason: String) {
      if (sentryScreenVisible) instance?.trigger(reason)
    }

    fun stopForAccountChange() { instance?.disarm(false) }
    internal fun stopFromPin(store: SentryStore, expectedOwner: String?, stopBoth: Boolean) {
      if (expectedOwner.isNullOrEmpty() || store.owner() != expectedOwner) return
      val running = instance
      if (running != null && running.owner == expectedOwner) running.disarm(stopBoth)
      else store.clearInterrupted(expectedOwner)
    }
    internal fun phase(store: SentryStore) =
      if (instance == null && store.prefs.getBoolean("engaged", false)) "interrupted" else currentPhase

    internal fun wakeSensor(sensors: SensorManager): Sensor? =
      sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER, true)

    fun ensureChannels(context: Context) {
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(STATUS_CHANNEL, "Sentry status", NotificationManager.IMPORTANCE_LOW)
        .apply { setShowBadge(false) })
      manager.createNotificationChannel(NotificationChannel(ALARM_CHANNEL, "Sentry alarm", NotificationManager.IMPORTANCE_HIGH)
        .apply { setSound(null, null); enableVibration(false); setShowBadge(false) })
    }

    fun notificationUsable(context: Context): Boolean {
      val manager = context.getSystemService(NotificationManager::class.java)
      return manager.areNotificationsEnabled() && listOf(STATUS_CHANNEL, ALARM_CHANNEL).all { channel ->
        manager.getNotificationChannel(channel)?.importance?.let { it > NotificationManager.IMPORTANCE_NONE } == true
      }
    }

    fun fullScreenAllowed(context: Context): Boolean =
      Build.VERSION.SDK_INT < 34 || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    fun hasFlash(context: Context) = context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)

    internal fun hasExternalPower(context: Context): Boolean {
      val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      return (battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
    }

    internal fun requestCheck(context: Context, showFallback: Boolean = false) {
      if (Build.VERSION.SDK_INT < 26) return
      val store = SentryStore(context)
      if (!store.pinReady() || store.pairing() == null || !notificationUsable(context)) return
      val running = instance
      if (running != null && !running.stopping) {
        running.handler.post { running.syncRelay() }
        return
      }
      try {
        ContextCompat.startForegroundService(context, Intent(context, SentryService::class.java).setAction(CHECK))
      } catch (_: IllegalStateException) {
        if (showFallback) showPartnerFallback(context)
      }
    }

    private fun showPartnerFallback(context: Context) {
      val launch = Intent(context, SentryActivity::class.java).putExtra("check_partner", true)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val action = PendingIntent.getActivity(context, 806, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val notice = Notification.Builder(context, ALARM_CHANNEL).setSmallIcon(R.drawable.sentry_notification)
        .setContentTitle("Check partner Sentry").setContentText("Open to check for a partner alarm.")
        .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(action).setAutoCancel(true).build()
      getNotificationManager(context).notify(PARTNER_NOTIFICATION, notice)
    }

    private fun getNotificationManager(context: Context) = context.getSystemService(NotificationManager::class.java)
  }
}
