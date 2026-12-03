const CACHE_NAME = "brazen-scott-shell-v1";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: "You have a private update." };
  }

  const title = typeof payload.title === "string" ? payload.title : "Brazen.Scott";
  const options = {
    body: typeof payload.body === "string" ? payload.body : "You have a private update.",
    icon: "https://v2-assets.draftbit.media/a461e2d45e/icon-2026-10-08T06:49:01.693Z.png",
    badge: "https://v2-assets.draftbit.media/a461e2d45e/icon-2026-10-08T06:49:01.693Z.png",
    data: { url: typeof payload.url === "string" ? payload.url : "/notifications" },
    tag: typeof payload.tag === "string" ? payload.tag : "brazen-private-update"
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    event.notification.data && event.notification.data.url
      ? event.notification.data.url
      : "/notifications",
    self.location.origin
  ).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
