const CACHE = `bloom-shell-v10:${self.registration.scope}`;
const paths = [
  '', 'index.html', 'styles.css', 'app.js', 'ui.js', 'model.js', 'tracker.js', 'studio.js', 'storage.js',
  'manifest.webmanifest', 'bloom-192.png', 'bloom-512.png',
  'tracker.css', 'studio.css', 'learn.js', 'prenatal.js', 'workout.js', 'walking.js', 'arcade.js', 'arcade-games.js', 'arcade.css', 'trend.js',
  'immich.js', 'immich.css', 'timers.js',
  'exercise-walk.png', 'exercise-breathing.png', 'exercise-seated.png', 'exercise-cat.png', 'exercise-walk-demo.gif',
];
const assetUrls = paths.map(path => new URL(path, self.registration.scope).href);
const indexUrl = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assetUrls)).then(() => self.skipWaiting()));
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* Display a generic reminder. */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Bump Book reminder', {
    body: data.body || 'Open Bump Book to check your shared timers.',
    icon: new URL('bloom-192.png', self.registration.scope).href,
    tag: typeof data.tag === 'string' ? data.tag : 'bump-book-timer',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const page = event.notification.tag === 'bloom-calendar' ? 'care' : 'timers';
  const target = new URL(`#${page}`, self.registration.scope);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find(window => window.url.startsWith(self.registration.scope));
    if (client) {
      client.postMessage({ type: 'open-bloom-page', page });
      if (new URL(client.url).pathname === target.pathname && new URL(client.url).hash !== target.hash) {
        try { await client.navigate(target.href); } catch { /* The message can also open the route. */ }
      }
      try { await client.focus(); return; } catch { /* A suspended window may close before it can focus. */ }
    }
    await self.clients.openWindow(target.href);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('bloom-shell-') &&
      name.endsWith(`:${self.registration.scope}`) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith(new URL('api/', self.registration.scope).pathname)) return;

  if (event.request.mode === 'navigate' || assetUrls.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(event.request);
        if (response.ok && assetUrls.includes(url.href)) await cache.put(url.href, response.clone());
        return response;
      } catch {
        return await cache.match(url.href) || (event.request.mode === 'navigate' && await cache.match(indexUrl))
          || new Response('Bump Book is offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
  }
});
