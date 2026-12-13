package expo.modules.brazenguidance

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Local, fixed timer cues. Never accepts arbitrary text or a remote voice. */
class GuidanceModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var engine: TextToSpeech? = null
  private var ready = false
  private var ticket = 0
  private var pending: Promise? = null
  private fun voices(): List<Voice> = if (!ready) emptyList() else runCatching {
    engine?.voices.orEmpty().filter {
      !it.isNetworkConnectionRequired && it.locale.language == "en" &&
        !it.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
    }.sortedWith(compareByDescending<Voice> { it.quality }.thenBy { it.latency }.thenBy { it.name }).take(12)
  }.getOrDefault(emptyList())
  private fun finishPreparation() {
    val p = pending
    pending = null
    p?.resolve(voices().map { it.name })
  }
  private fun dispose() {
    ticket++
    ready = false
    runCatching { engine?.stop() }
    runCatching { engine?.shutdown() }
    engine = null
    finishPreparation()
  }
  override fun definition() = ModuleDefinition {
    Name("BrazenGuidance")
    AsyncFunction("prepare") { promise: Promise ->
      if (ready) promise.resolve(voices().map { it.name })
      else if (pending != null) promise.resolve(emptyList<String>())
      else {
        val context = appContext.reactContext
        if (context == null) promise.resolve(emptyList<String>())
        else {
          pending = promise
          val current = ++ticket
          try {
            engine = TextToSpeech(context.applicationContext) { status ->
              handler.post {
                if (current == ticket) {
                  ready = status == TextToSpeech.SUCCESS
                  if (ready) finishPreparation() else dispose()
                }
              }
            }
            handler.postDelayed({ if (current == ticket && pending != null) dispose() }, 6000)
          } catch (_: Exception) { dispose() }
        }
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("speak") { voiceName: String, cue: String, volume: Double ->
      val phrase = when (cue) {
        "step" -> "Step started."
        "preview" -> "Your timer is ready."
        else -> null
      }
      val voice = voices().firstOrNull { it.name == voiceName }
      val tts = engine
      if (phrase == null || voice == null || tts == null || !volume.isFinite() ||
          volume <= 0 || appContext.currentActivity?.hasWindowFocus() != true) false
      else if (tts.setVoice(voice) != TextToSpeech.SUCCESS) false
      else tts.speak(phrase, TextToSpeech.QUEUE_FLUSH, Bundle().apply {
        putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.coerceIn(0.0, 1.0).toFloat())
      }, "brazen-timer-cue") == TextToSpeech.SUCCESS
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") { engine?.stop(); Unit }.runOnQueue(Queues.MAIN)
    OnActivityEntersBackground { handler.post { engine?.stop() } }
    OnDestroy { handler.post { dispose() } }
  }
}
