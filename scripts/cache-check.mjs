// Verifies the admin asset cache end-to-end in a real browser:
//   - the worker registers and precaches what sw-cache.json lists
//   - it caches MEDIA only, never .js/.css/.html/.json
//   - a cached image is served with the network switched off (proof it is
//     really coming off disk, not from the HTTP cache)
//   - clearing from admin makes every device drop it on the next load
//
// Run from the repo root. Setup (the repo ships no art, so make some):
//   mkdir -p assets/units/testrace/grunt
//   for f in idle_0 idle_1 walk_0 walk_1 thumb; do
//     printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' \
//       | base64 -d > assets/units/testrace/grunt/$f.png; done
//   echo "x" > assets/units/testrace/probe.js
//   echo '{"v":41,"races":{}}' > assets/units/manifest.json
//   php -S 127.0.0.1:8123 -t . &
//   # log in once to get a PHPSESSID, then:
//   curl -s -b cookies -X POST -H 'X-DS-Cache: 1' -d action=build http://127.0.0.1:8123/admin/cache.php
//   node scripts/cache-check.mjs <PHPSESSID>
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const ORIGIN = 'http://127.0.0.1:8123';
const out = [];
const ok = (label, pass, detail = '') => {
  out.push(`${pass ? 'ok  ' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
  return pass;
};

const ctl = JSON.parse(readFileSync('sw-cache.json', 'utf8'));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext();
const page = await ctx.newPage();

await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'load' });
await page.evaluate(() => navigator.serviceWorker.ready);

// the precache runs in the worker after install — wait for the cache to appear
const WANT = `ds-assets-v${ctl.v}-m${ctl.mv}`;
const cacheName = await page.evaluate(async (want) => {
  for (let i = 0; i < 60; i++) {
    const names = await caches.keys();
    if (names.includes(want)) return want;
    await new Promise((r) => setTimeout(r, 250));
  }
  return (await caches.keys()).join(',') || '(none)';
}, WANT);
ok('the worker created the cache', cacheName === WANT, cacheName);

const stored = await page.evaluate(async (name) => {
  const c = await caches.open(name);
  return (await c.keys()).map((r) => new URL(r.url).pathname);
}, WANT);
ok('every listed image is cached', stored.length === ctl.urls.length,
  `${stored.length}/${ctl.urls.length}`);
ok('no code or data was cached',
  !stored.some((p) => /\.(js|mjs|css|html|json)$/i.test(p)),
  stored.filter((p) => /\.(js|mjs|css|html|json)$/i.test(p)).join(', ') || 'none');

// --- the real proof: pull the network and see what still resolves -----------
await ctx.setOffline(true);
const offline = await page.evaluate(async () => {
  const get = async (u) => { try { const r = await fetch(u, { cache: 'no-store' }); return r.ok; } catch (_) { return false; } };
  return {
    // cached, and requested exactly how the game does it (?v= query included)
    cachedPng: await get('assets/units/testrace/grunt/idle_0.png?v=41'),
    // the manifest version the cache was built from has moved on: new art was
    // uploaded, so this MUST go to the network instead of serving an old frame
    staleV: await get('assets/units/testrace/grunt/idle_0.png?v=99'),
    // never cached on purpose — must fail with the network down
    uncachedJs: await get('assets/units/testrace/probe.js'),
  };
});
ok('a cached image loads with the network off', offline.cachedPng === true);
ok('the matching ?v= still hits the cache', offline.cachedPng === true);
ok('a stale ?v= refuses the cache (no old art)', offline.staleV === false,
  offline.staleV ? 'served an outdated frame!' : 'went to the network');
ok('an uncached .js correctly fails offline', offline.uncachedJs === false);
await ctx.setOffline(false);

// --- clearing from admin ----------------------------------------------------
const sid = process.argv[2];
if (!sid) {
  out.push('skip  clear step (no session id passed)');
} else {
  const res = await fetch(`${ORIGIN}/admin/cache.php`, {
    method: 'POST',
    headers: { 'X-DS-Cache': '1', 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `PHPSESSID=${sid}` },
    body: 'action=clear',
  }).then((r) => r.json());
  ok('admin reports the cache cleared', res.ok === true, JSON.stringify(res));

  await page.reload({ waitUntil: 'load' });
  const left = await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      const names = (await caches.keys()).filter((n) => n.startsWith('ds-assets-v'));
      if (!names.length) return [];
      await new Promise((r) => setTimeout(r, 250));
    }
    return (await caches.keys()).filter((n) => n.startsWith('ds-assets-v'));
  });
  ok('the device dropped it on the next load', left.length === 0, left.join(',') || 'empty');
}

await browser.close();
console.log(out.join('\n'));
const failed = out.some((l) => l.startsWith('FAIL'));
console.log(failed ? '\nSOME CHECKS FAILED' : '\nall checks passed');
process.exit(failed ? 1 : 0);
