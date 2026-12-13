package expo.modules.brazensentry

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets.UTF_8
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec

internal class SentryStore(context: Context) {
  val prefs = context.getSharedPreferences("brazen_sentry", Context.MODE_PRIVATE)

  fun owner() = prefs.getString("owner", null)
  fun pinReady() = read("pin") != null

  fun selectOwner(owner: String) {
    synchronized(lock) {
      if (owner() != owner) check(prefs.edit().clear().putString("owner", owner).commit())
    }
  }

  fun savePairing(expectedOwner: String, value: JSONObject, stopBoth: Boolean): Boolean = synchronized(lock) {
    if (owner() != expectedOwner) return@synchronized false
    check(prefs.edit().putString("pairing", encrypt("pairing", value.toString())).putBoolean("stopBoth", stopBoth).commit())
    true
  }

  fun clearPairing(expectedOwner: String?, expectedSecret: String?): Boolean = synchronized(lock) {
    if (owner() != expectedOwner || pairing()?.optString("secret") != expectedSecret) return@synchronized false
    check(prefs.edit().remove("pairing").remove("stopBoth").remove("outbox").commit())
    true
  }

  fun savePin(expectedOwner: String?, first: String, second: String): Boolean = synchronized(lock) {
    if (expectedOwner.isNullOrEmpty() || owner() != expectedOwner || pinReady()) return@synchronized false
    if (first != second || !first.matches(Regex("[0-9]{6}"))) return@synchronized false
    val salt = ByteArray(16).also(SecureRandom()::nextBytes)
    write("pin", encode(salt) + "." + encode(hash(first, salt)))
    prefs.edit().remove("pinFailures").remove("retryAfter").commit()
  }

  fun verifyPin(expectedOwner: String?, pin: String): String? = synchronized(lock) {
    if (expectedOwner.isNullOrEmpty() || owner() != expectedOwner) return@synchronized "Sentry account changed."
    val now = System.currentTimeMillis()
    val remaining = (prefs.getLong("retryAfter", 0) - now).coerceIn(0, 30_000)
    if (remaining > 0) return@synchronized "Try again in ${(remaining + 999) / 1_000} seconds."
    val values = read("pin")?.split('.') ?: return@synchronized "Set a Sentry PIN first."
    val matches = pin.matches(Regex("[0-9]{6}")) && values.size == 2 &&
      MessageDigest.isEqual(hash(pin, decode(values[0])), decode(values[1]))
    if (matches) {
      prefs.edit().remove("pinFailures").remove("retryAfter").commit()
      return@synchronized null
    }
    val count = (prefs.getInt("pinFailures", 0) + 1).coerceAtMost(12)
    val delay = if (count < 3) 0 else ((count - 2) * 5_000L).coerceAtMost(30_000)
    prefs.edit().putInt("pinFailures", count).putLong("retryAfter", now + delay).commit()
    "Incorrect PIN."
  }

  fun clearPin(expectedOwner: String?): Boolean = synchronized(lock) {
    if (expectedOwner.isNullOrEmpty() || owner() != expectedOwner) return@synchronized false
    prefs.edit().remove("pin").remove("pinFailures").remove("retryAfter").commit()
  }

  fun clearInterrupted(expectedOwner: String?): Boolean = synchronized(lock) {
    if (expectedOwner.isNullOrEmpty() || owner() != expectedOwner) return@synchronized false
    prefs.edit().putBoolean("engaged", false).remove("outbox").commit()
  }

  fun pairing(expectedOwner: String? = owner()): JSONObject? = synchronized(lock) {
    if (owner() == expectedOwner) read("pairing")?.let { runCatching { JSONObject(it) }.getOrNull() }
    else null
  }

  fun write(key: String, plaintext: String) = synchronized(lock) {
    check(prefs.edit().putString(key, encrypt(key, plaintext)).commit()) { "Sentry settings could not be saved." }
  }

  private fun encrypt(key: String, plaintext: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    cipher.updateAAD((owner().orEmpty() + ":" + key).toByteArray(UTF_8))
    return encode(cipher.iv) + "." + encode(cipher.doFinal(plaintext.toByteArray(UTF_8)))
  }

  private fun read(key: String): String? = synchronized(lock) {
    val value = prefs.getString(key, null) ?: return@synchronized null
    runCatching {
      val (iv, bytes) = value.split('.')
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, decode(iv)))
      cipher.updateAAD((owner().orEmpty() + ":" + key).toByteArray(UTF_8))
      String(cipher.doFinal(decode(bytes)), UTF_8)
    }.getOrNull()
  }

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build())
      generateKey()
    }
  }

  private fun hash(pin: String, salt: ByteArray): ByteArray {
    val spec = PBEKeySpec(pin.toCharArray(), salt, 210_000, 256)
    return try {
      SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    } finally {
      spec.clearPassword()
    }
  }

  companion object {
    private const val KEY_ALIAS = "brazen_sentry_v1"
    private val lock = Any()
    internal fun randomSecret(): String = encode(ByteArray(32).also(SecureRandom()::nextBytes))
    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP or Base64.URL_SAFE or Base64.NO_PADDING)
    private fun decode(text: String) = Base64.decode(text, Base64.NO_WRAP or Base64.URL_SAFE)
  }
}
