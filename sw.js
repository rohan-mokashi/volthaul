// Volthaul service worker: keeps the app and the map data you have opened, so a reload with no signal still works.
// Online, Volthaul's own files always come from the network first (so a new version shows up at once) and the
// saved copy is only the fallback. Versioned libraries from the CDNs never change, so those come from the saved copy.
// Basemap tiles and live scans are not stored: offline, the app draws its own Natural Earth basemap instead.
const CACHE = 'volthaul-v1';
const SHELL = ['./', 'data/places.js', 'data/india.js', 'data/roads-india-bins.js', 'data/bins-india-4.json', 'data/bins-india-6.json', 'data/roads-india.bin', 'data/base.js', 'manifest.webmanifest', 'icon-192.png',
  'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.js',
  'https://cdn.jsdelivr.net/npm/h3-js@4.1.0/dist/h3-js.umd.js'];
const IMMUTABLE = /^https:\/\/(cdnjs\.cloudflare\.com\/ajax\/libs\/maplibre-gl\/[\d.]+\/|cdn\.jsdelivr\.net\/npm\/h3-js@[\d.]+\/|fonts\.gstatic\.com\/)/;
const FONT_CSS = /^https:\/\/fonts\.googleapis\.com\/css2/;

self.addEventListener('install', e => {
  // One failed file (a CDN hiccup) must not stop the rest from being saved.
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('volthaul-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, key, timeoutMs) {
  const c = await caches.open(CACHE);
  try {
    const net = fetch(req);
    const r = timeoutMs ? await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('slow')), timeoutMs))]) : await net;
    if (r.ok || r.type === 'opaque') c.put(key, r.clone()).catch(() => {});   // opaque: the font stylesheet, loaded without CORS
    else if (r.status >= 500) { const hit = await c.match(key); if (hit) return hit; }
    return r;
  } catch (err) {
    const hit = await c.match(key);
    if (hit) return hit;
    throw err;
  }
}
async function cacheFirst(req) {
  const c = await caches.open(CACHE), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone()).catch(() => {});
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;   // live scans POST to Overpass: always live
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // Pages: wait at most 4 s for the network on a weak signal, then use the saved copy. The query string
    // (shared scenarios) and hash do not change the page itself, so one saved copy serves every link.
    if (req.mode === 'navigate') { e.respondWith(networkFirst(req, new URL('./', location.href).href, 4000)); return; }
    if (url.pathname.endsWith('/sw.js')) return;
    e.respondWith(networkFirst(req, url.origin + url.pathname));
    return;
  }
  if (IMMUTABLE.test(req.url)) { e.respondWith(cacheFirst(req)); return; }
  if (FONT_CSS.test(req.url)) { e.respondWith(networkFirst(req, req.url, 3000)); return; }
  // Everything else (basemap tiles and styles, Overpass) goes straight to the network.
});
