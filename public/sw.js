// Self-unregistering service worker kill-switch.
// Replaces any cached legacy Workbox service worker, deletes old caches,
// unregisters itself, and reloads open pages so fresh assets load cleanly.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.resolve()
      .then(() => self.clients.claim())
      .then(() => caches.keys())
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({type: 'window'}))
      .then((clients) => {
        clients.forEach((client) => {
          if ('navigate' in client && typeof client.navigate === 'function') {
            void client.navigate(client.url);
          }
        });
      })
      .catch(() => {}),
  );
});
