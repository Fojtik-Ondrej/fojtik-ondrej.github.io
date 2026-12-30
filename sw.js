// Service worker: aplikace funguje i bez internetu.
// - soubory aplikace: nejdřív síť (ať je vidět nová verze), při výpadku mezipaměť
// - knihovny (vendor/): z mezipaměti, stáhnou se jednou
const VERSION = 'v1.9.0';
const SHELL = `zpevnik-shell-${VERSION}`;
const VENDOR = 'zpevnik-vendor-v1';

const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/state.js', 'js/ui.js', 'js/db.js', 'js/settings.js', 'js/render.js', 'js/library.js',
  'js/songview.js', 'js/editor.js', 'js/settingsview.js', 'js/importers.js', 'js/layout.js', 'js/songtext.js', 'js/aiparse.js', 'js/redink.js', 'js/songbook.js', 'js/songbookrun.js', 'js/jobs.js', 'js/verses.js', 'js/geometry.js', 'js/deskew.js', 'js/ocrlines.js',
  'js/music.js', 'js/shapes.js', 'js/plan.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/mammoth/mammoth.browser.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('zpevnik-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

// klepnutí na oznámení („zpěvník je přečtený“) vrátí uživatele do aplikace
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const c = list.find((x) => 'focus' in x);
      return c ? c.focus() : self.clients.openWindow('./');
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // AI a další vnější volání se necachují

  if (url.pathname.includes('/vendor/')) {
    event.respondWith(
      caches.open(VENDOR).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await Promise.race([fetch(req), timeout(4000)]);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        const hit = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
        if (hit) return hit;
        return new Response('Offline a tenhle soubor ještě není uložený.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
    })()
  );
});
