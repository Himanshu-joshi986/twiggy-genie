// Only for notifications: Chrome on Android shows them through a service worker and nowhere else. Nothing is cached.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => (tabs[0] ? tabs[0].focus() : self.clients.openWindow("/"))));
});
