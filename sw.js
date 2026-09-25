// Asset cache — OFF by default, switched on from /admin (Balance → Cache).
//
// Why this exists: every animation frame is its own HTTP request, so a unit
// with 20-frame animations costs ~80 requests. On a thin connection the first
// load crawls. Once this worker holds the art, later loads read it straight off
// disk and skip the network entirely.
//
// What it deliberately does NOT touch: .html / .js / .mjs / .css / .json. The
// site's .htaccess marks those `no-store` on purpose, so a deploy can never be
// answered with stale code. Caching them here would reintroduce exactly that
// bug through the back door, so those requests are passed straight to the
// network and never stored. Only media is cached.
//
// Control file: /sw-cache.json, written by admin/cache.php
//   { "enabled": true, "v": 1727260000, "mv": "41", "urls": ["assets/..."] }
// `enabled:false` (or a missing file) means: cache nothing and drop whatever
// was cached before. The page pings us on every load so a new `v` is noticed
// without needing this file itself to change.
//
// `mv` is the sprite manifest's version at the moment the cache was built. The
// game asks for every frame as `…/idle_0.png?v=<manifest version>`, so when an
// admin uploads new art that number changes. Serving a cache hit then would
// hand players the OLD frame — so a request whose `v` no longer matches `mv`
// skips the cache and goes to the network. The cache simply stops being used
// until the admin presses Generate again; it never serves stale art.

const PREFIX = 'ds-assets-';
const CONTROL = 'sw-cache.json';

// Extensions we are allowed to serve from cache. Everything else falls through.
const MEDIA = /\.(png|webp|jpe?g|gif|svg|avif|mp4|webm|ogg|ogv|mp3|wav|m4a|woff2?|ttf|otf)$/i;

// Cache name carries both versions, so a restarted worker can recover them
// without re-reading the control file on every single request.
const cacheName = (v, mv) => `${PREFIX}v${v}-m${mv || '0'}`;
const parseName = (n) => {
  const m = /^ds-assets-v(\d+)-m(.*)$/.exec(n);
  return m ? { v: m[1], mv: m[2] } : null;
};

let metaP = null; // cached lookup of the live cache's versions
function meta() {
  if (!metaP) {
    metaP = caches.keys().then((ns) => {
      const n = ns.find((x) => x.startsWith(PREFIX));
      return n ? { name: n, ...parseName(n) } : null;
    });
  }
  return metaP;
}

async function readControl() {
  try {
    const r = await fetch(`${CONTROL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const c = await r.json();
    return c && typeof c === 'object' ? c : null;
  } catch (_) {
    return null; // offline / not deployed yet — leave whatever we have alone
  }
}

async function dropCaches(keep = null) {
  const names = await caches.keys();
  await Promise.all(names
    .filter((n) => n.startsWith(PREFIX) && n !== keep)
    .map((n) => caches.delete(n)));
}

// Fill the cache without letting one 404 abort the whole batch: `addAll` is
// all-or-nothing, so each URL is added on its own and failures are counted.
async function precache(cache, urls) {
  let ok = 0;
  const CHUNK = 12; // a few at a time — enough to be fast, not enough to stall
  for (let i = 0; i < urls.length; i += CHUNK) {
    await Promise.all(urls.slice(i, i + CHUNK).map(async (u) => {
      try {
        if (await cache.match(u, { ignoreSearch: true })) { ok++; return; }
        await cache.add(new Request(u, { cache: 'reload' }));
        ok++;
      } catch (_) { /* missing or unreachable file — skip it */ }
    }));
  }
  return ok;
}

// Bring the cache in line with the control file. Cheap when nothing changed:
// if the cache for this version already exists we stop immediately.
async function sync() {
  metaP = null; // whatever we knew about the live cache may be about to change
  const ctl = await readControl();
  if (!ctl || !ctl.enabled || !Array.isArray(ctl.urls) || !ctl.urls.length) {
    await dropCaches();
    return;
  }
  const name = cacheName(ctl.v || 0, ctl.mv);
  const names = await caches.keys();
  if (names.includes(name)) { await dropCaches(name); return; } // already current
  const cache = await caches.open(name);
  await precache(cache, ctl.urls);
  await dropCaches(name); // only bin the old art once the new art is in
  metaP = null;
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(sync());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => { await self.clients.claim(); await sync(); })());
});

// The page posts this after every load, so a freshly generated cache is picked
// up without the browser having to notice a change in this file.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'ds-cache-sync') e.waitUntil(sync());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;   // never touch third parties
  if (!MEDIA.test(url.pathname)) return;             // code + data stay no-store

  e.respondWith((async () => {
    const m = await meta();
    if (!m) return fetch(req); // cache is off — behave as if we were not here

    // The game stamps every sprite with ?v=<manifest version>. If that no longer
    // matches the manifest this cache was built from, new art has been uploaded
    // since — go to the network rather than hand back an outdated frame.
    const want = url.searchParams.get('v');
    if (want !== null && m.mv && m.mv !== '0' && want !== m.mv) return fetch(req);

    // ignoreSearch: the cache stores bare paths, the game asks with ?v=.
    const hit = await caches.match(req, { ignoreSearch: true, cacheName: m.name });
    if (hit) return hit;
    return fetch(req);
  })());
});
