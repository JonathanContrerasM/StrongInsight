/*
 * StrongLog's service worker: makes the app itself open with no signal.
 *
 * It caches only this site's own files -- the page and its hashed scripts and
 * styles. It never touches a request to another origin, so everything to do
 * with accounts and data goes straight to the network as if this file did not
 * exist; the app's own outbox handles being offline there.
 *
 *   page loads   network first, falling back to the cached page when offline
 *   /assets/*    cache first: the names contain a content hash, so a file
 *                never changes under a given name
 */
const CACHE = 'stronglog-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['./', './favicon.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put('./', copy));
          return response;
        })
        .catch(() => caches.match('./').then((hit) => hit ?? Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ??
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});

/*
 * The "Rest over" notification. The push that arrives is empty on purpose, so
 * the push service learns nothing; the words are here. Every push must show
 * something: a browser takes the permission away from a site that stays silent.
 */
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Rest over', {
      body: 'Time for your next set.',
      icon: './icon-192.png',
      tag: 'rest',
      renotify: true,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window' })
      .then((open) => (open[0] ? open[0].focus() : self.clients.openWindow('./#log'))),
  );
});
