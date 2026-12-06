import { useEffect, useState } from "react";
import { useRemoteMediaClient } from "react-native-google-cast";
import {
  clearPendingCastMedia,
  getPendingCastMedia,
  subscribeCastMedia,
} from "~/lib/bm/cast";

/**
 * Bridges a user-selected private Live video to an established Google Cast session.
 * The Cast SDK handles discovery and the native device picker.
 */
export function CastBridge() {
  const client = useRemoteMediaClient();
  const [revision, refresh] = useState(0);

  useEffect(() => subscribeCastMedia(() => refresh((value) => value + 1)), []);

  useEffect(() => {
    if (!client) return;
    const request = getPendingCastMedia();
    if (!request) return;
    let active = true;
    void client
      .loadMedia({
        mediaInfo: {
          contentUrl: request.url,
          contentType: request.contentType,
        },
      })
      .then(() => {
        if (active) clearPendingCastMedia(request.url);
      })
      .catch((error: unknown) => {
        console.warn("Could not start Live video on Cast device", error);
      });
    return () => {
      active = false;
    };
  }, [client, revision]);

  return null;
}
