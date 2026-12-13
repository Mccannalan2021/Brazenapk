package expo.modules.brazensentry

import org.json.JSONObject
import java.net.URL
import java.nio.charset.StandardCharsets.UTF_8
import javax.net.ssl.HttpsURLConnection

internal class SentryRelay(private val store: SentryStore, private val owner: String? = store.owner()) {
  fun call(action: String, arguments: JSONObject = JSONObject()): JSONObject? {
    val pairing = store.pairing(owner) ?: return null
    return request(pairing.getString("url"), pairing.getString("key"), null,
      arguments.put("action", action).put("deviceSecret", pairing.getString("secret")))
  }

  companion object {
    fun revoke(pairing: JSONObject) {
      request(pairing.getString("url"), pairing.getString("key"), null, JSONObject()
        .put("action", "revoke").put("deviceSecret", pairing.getString("secret")))
    }

    fun request(base: String, key: String, jwt: String?, body: JSONObject): JSONObject {
      val endpoint = URL(base.trimEnd('/') + "/functions/v1/bm-sentry")
      require(endpoint.protocol == "https" && endpoint.userInfo == null && endpoint.query == null &&
        endpoint.ref == null && endpoint.path == "/functions/v1/bm-sentry") { "Sentry requires a valid HTTPS backend." }
      val connection = endpoint.openConnection() as HttpsURLConnection
      return try {
        connection.instanceFollowRedirects = false
        connection.requestMethod = "POST"
        connection.connectTimeout = 4_000
        connection.readTimeout = 4_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setRequestProperty("apikey", key)
        jwt?.let { connection.setRequestProperty("Authorization", "Bearer " + it) }
        connection.outputStream.use { it.write(body.toString().toByteArray(UTF_8)) }
        if (connection.responseCode !in 200..299) {
          throw IllegalStateException(when (connection.responseCode) {
            401, 403 -> "Sentry pairing expired. Reconnect this phone in Sentry Mode."
            404 -> "The Sentry partner service is unavailable on this backend."
            429 -> "Wait a moment before retrying the partner alert."
            else -> "Could not reach Sentry partner protection."
          })
        }
        JSONObject(connection.inputStream.bufferedReader(UTF_8).use { it.readText() })
      } finally {
        connection.disconnect()
      }
    }
  }
}
