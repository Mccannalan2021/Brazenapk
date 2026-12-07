import { useEffect, useState } from "react";
import { useRemoteMediaClient } from "react-native-google-cast";
import {
  clearPendingCastMedia,
  getPendingCastMedia,
  subscribeCastMedia,
} from "~/lib/bm/cast";

/**
 * Bridges a user-selected private Live video to an established Google Cast session.
 * A canceled device picker or failed load expires the pending request instead of
 * unexpectedly casting that private video during a later Cast session.
 */
export function CastBridge() {
  const client = useRemoteMediaClient();
  const [revision, refresh] = useState(0);

  useEffect(() => subscribeCastMedia(() => refresh((value) => value + 1)), []);

  useEffect(() => {
    const request = getPendingCastMedia();
    if (!request) return;
    if (request.expiresAt <= Date.now()) {
      clearPendingCastMedia(request.id);
      return;
    }

    if (!client) {
      const remaining = Math.max(0, request.expiresAt - Date.now());
      const timer = setTimeout(() => clearPendingCastMedia(request.id), remaining);
      return () => clearTimeout(timer);
    }

    let active = true;
    void client
      .loadMedia({
        mediaInfo: {
          contentUrl: request.url,
          contentType: request.contentType,
          metadata: { type: "generic", title: request.title },
        },
      })
      .then(() => {
        if (active) clearPendingCastMedia(request.id);
      })
      .catch((error: unknown) => {
        console.warn("Could not start Live video on Cast device", error);
        if (active) clearPendingCastMedia(request.id);
      });
    return () => {
      active = false;
    };
  }, [client, revision]);

  return null;
}
