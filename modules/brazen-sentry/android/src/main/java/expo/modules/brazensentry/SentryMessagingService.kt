package expo.modules.brazensentry

import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

class SentryMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val data = remoteMessage.data
    val body = data["body"]
    // Expo's Android push relay encodes custom payload data as JSON in the body field.
    if (data["brazen_sentry"] == "wake" || body?.let { runCatching {
      org.json.JSONObject(it).optString("brazen_sentry") == "wake"
    }.getOrDefault(false) } == true) {
      SentryService.requestCheck(this, showFallback = true)
    } else {
      super.onMessageReceived(remoteMessage)
    }
  }
}
