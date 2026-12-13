package expo.modules.brazensentry

import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.PowerManager
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

internal class SentryOutputs(private val context: Context, private val handler: Handler) {
  private val camera = context.getSystemService(CameraManager::class.java)
  private val vibrator = if (Build.VERSION.SDK_INT >= 31)
    context.getSystemService(VibratorManager::class.java).defaultVibrator
  else {
    @Suppress("DEPRECATION")
    context.getSystemService(Vibrator::class.java)
  }
  private var player: MediaPlayer? = null
  private var torchId: String? = null
  private var torchOn = false
  private var flashes = 0
  private var playing = false
  private val flash = object : Runnable {
    override fun run() {
      val id = torchId ?: return
      if (!playing) return
      val turnOn = !torchOn
      if (runCatching { camera.setTorchMode(id, turnOn) }.isFailure) {
        handler.postDelayed(this, 4_000)
        return
      }
      torchOn = turnOn
      if (turnOn) flashes++
      handler.postDelayed(this, if (turnOn) 200 else if (flashes % 4 == 0) 2_800 else 800)
    }
  }

  fun start(strobe: Boolean) {
    if (playing) return
    playing = true
    val audio = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    val alarm = MediaPlayer()
    runCatching {
      context.resources.openRawResourceFd(R.raw.sentry_alarm).use { sound ->
        alarm.setAudioAttributes(audio)
        alarm.setDataSource(sound.fileDescriptor, sound.startOffset, sound.length)
      }
      alarm.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
      alarm.isLooping = true
      alarm.prepare()
      alarm.start()
      player = alarm
    }.onFailure { alarm.release() }
    runCatching {
      val effect = VibrationEffect.createWaveform(longArrayOf(0, 360, 180, 360, 1_050), 0)
      if (Build.VERSION.SDK_INT >= 33) {
        vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM))
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(effect, audio)
      }
    }
    if (strobe) {
      torchId = runCatching {
        camera.cameraIdList.firstOrNull {
          camera.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        }
      }.getOrNull()
      handler.post(flash)
    }
  }

  fun stop() {
    playing = false
    handler.removeCallbacks(flash)
    torchId?.takeIf { torchOn }?.let { runCatching { camera.setTorchMode(it, false) } }
    torchId = null
    torchOn = false
    flashes = 0
    player?.release()
    player = null
    runCatching { vibrator.cancel() }
  }
}
