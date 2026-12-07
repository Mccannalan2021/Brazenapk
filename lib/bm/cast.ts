export type CastMediaRequest = {
  id: number;
  url: string;
  title: string;
  contentType: string;
  expiresAt: number;
};

type NewCastMediaRequest = Omit<CastMediaRequest, "id" | "expiresAt">;

let pendingRequest: CastMediaRequest | null = null;
let nextRequestId = 0;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function selectCastMedia(request: NewCastMediaRequest) {
  pendingRequest = {
    ...request,
    id: ++nextRequestId,
    expiresAt: Date.now() + 90_000,
  };
  notify();
}

export function getPendingCastMedia() {
  return pendingRequest;
}

export function clearPendingCastMedia(requestId: number) {
  if (pendingRequest?.id !== requestId) return;
  pendingRequest = null;
  notify();
}

export function subscribeCastMedia(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
