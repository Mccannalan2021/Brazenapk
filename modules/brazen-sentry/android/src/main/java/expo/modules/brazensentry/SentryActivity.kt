package expo.modules.brazensentry

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.text.InputFilter
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class SentryActivity : Activity() {
  private lateinit var store: SentryStore
  private var configuring = false
  private var owner: String? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    store = SentryStore(this)
    owner = store.owner()
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    show()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    show()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus && intent.getBooleanExtra("check_partner", false)) {
      intent.removeExtra("check_partner")
      SentryService.requestCheck(this)
    }
  }

  private fun show() {
    if (owner.isNullOrEmpty() || store.owner() != owner) { finish(); return }
    configuring = intent.getBooleanExtra("setup", false) && !store.pinReady()
    val layout = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      val padding = (24 * resources.displayMetrics.density).toInt()
      setPadding(padding, padding * 2, padding, padding)
      importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
    }
    val title = TextView(this).apply {
      text = if (configuring) "Set your Sentry PIN" else "BrazenMalice Sentry Mode"
      textSize = 26f
    }
    val instructions = TextView(this).apply {
      text = if (configuring) "Choose a six-digit PIN for this phone. You can use Android screen-lock recovery."
        else "Enter your six-digit Sentry PIN to stop the alarm or disarm this phone."
    }
    val first = pinField("Six-digit PIN")
    val second = if (configuring) pinField("Confirm PIN") else null
    val both = CheckBox(this).apply {
      text = "Also stop the paired phone"
      visibility = if (!configuring && store.prefs.getBoolean("stopBoth", false) &&
        SentryService.phase(store) == "alarm") View.VISIBLE else View.GONE
    }
    val result = TextView(this).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    val submit = Button(this).apply { text = if (configuring) "Save PIN" else "Stop Sentry" }
    val recovery = Button(this).apply {
      text = "Recover with Android screen lock"
      visibility = if (configuring) View.GONE else View.VISIBLE
      setOnClickListener { recover(result) }
    }
    submit.setOnClickListener {
      val pin = first.text.toString()
      val confirm = second?.text?.toString().orEmpty()
      val setup = configuring
      val stopBoth = both.isChecked
      submit.isEnabled = false
      Thread {
        val error = runCatching {
          if (store.owner() != owner) "Open Sentry Mode from the current account."
          else if (!setup) store.verifyPin(owner, pin)
          else if (store.savePin(owner, pin, confirm)) null else "Use six digits and enter the same PIN twice."
        }.getOrElse { "The PIN could not be verified on this phone." }
        runOnUiThread {
          if (isFinishing || isDestroyed) return@runOnUiThread
          if (store.owner() != owner) { finish(); return@runOnUiThread }
          if (error == null) {
            if (!setup) SentryService.stopFromPin(store, owner, stopBoth)
            finish()
          } else {
            result.text = error
            first.text.clear()
            second?.text?.clear()
            submit.isEnabled = true
          }
        }
      }.start()
    }
    layout.addView(title)
    layout.addView(instructions)
    layout.addView(first)
    second?.let(layout::addView)
    layout.addView(both)
    layout.addView(result)
    layout.addView(submit)
    layout.addView(recovery)
    setContentView(ScrollView(this).apply { addView(layout) })
  }

  private fun pinField(label: String): EditText = EditText(this).apply {
    hint = label
    contentDescription = label
    inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
    filters = arrayOf(InputFilter.LengthFilter(6))
    isSaveEnabled = false
  }

  private fun recover(result: TextView) {
    @Suppress("DEPRECATION")
    val prompt = getSystemService(KeyguardManager::class.java)
      .createConfirmDeviceCredentialIntent("Sentry PIN recovery", "Verify the owner’s Android screen lock.")
    if (prompt == null) result.text = "Set up an Android screen lock to use PIN recovery."
    else {
      @Suppress("DEPRECATION")
      startActivityForResult(prompt, RECOVERY_REQUEST)
    }
  }

  @Deprecated("Uses Android's device credential confirmation activity.")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == RECOVERY_REQUEST && resultCode == RESULT_OK && store.owner() == owner) {
      SentryService.stopFromPin(store, owner, false)
      store.clearPin(owner)
      finish()
    }
  }

  companion object { private const val RECOVERY_REQUEST = 329 }
}
