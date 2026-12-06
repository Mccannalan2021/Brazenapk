export type CastMediaRequest = {
  url: string;
  title: string;
  contentType: string;
};

let pendingRequest: CastMediaRequest | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function selectCastMedia(request: CastMediaRequest) {
  pendingRequest = request;
  notify();
}

export function getPendingCastMedia() {
  return pendingRequest;
}

export function clearPendingCastMedia(url: string) {
  if (pendingRequest?.url !== url) return;
  pendingRequest = null;
  notify();
}

export function subscribeCastMedia(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
