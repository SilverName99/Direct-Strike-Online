<?php
// Balance editor UI — admin only. Reads the shared JS data modules so the
// numbers stay a single source of truth; saving posts to save-balance.php
// (session-gated) which writes assets/balance.json. The game applies that
// file at boot.

declare(strict_types=1);
session_start();
define('DS_ADMIN', 1);
$configFile = __DIR__ . '/config.php';
if (file_exists($configFile)) require $configFile;
$authed = !empty($_SESSION['auth']);
?>
<!DOCTYPE html>
<html lang="ro">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Balance — Direct Strike Admin</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: #0d1117; color: #dbe4f0; font-family: "Segoe UI", system-ui, sans-serif; padding: 24px 24px 80px; }
    h1 { font-size: 20px; letter-spacing: 1px; margin-bottom: 4px; }
    h1 .accent { color: #4da6ff; }
    .sub { color: #7c8ba1; font-size: 13px; margin-bottom: 18px; }
    a { color: #4da6ff; }
    h2 { font-size: 12px; letter-spacing: 2px; color: #ffd35c; text-transform: uppercase; margin: 24px 0 8px; }
    .group {
      background: #161c26; border: 1px solid #2a3446; border-radius: 10px;
      padding: 12px 16px; margin-bottom: 12px;
    }
    .group h3 { font-size: 14px; color: #4da6ff; text-transform: capitalize; margin-bottom: 8px; }
    .fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px 16px; }
    .fld { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; }
    .fld span { color: #b9c4d4; }
    .fld input, .fld select {
      width: 92px; padding: 5px 8px; background: #0a0e14; color: #dbe4f0;
      border: 1px solid #2a3446; border-radius: 6px; font-size: 13px; text-align: right;
    }
    .fld select { text-align: left; }
    .quicknav { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 4px; }
    .quicknav a { font-size: 11px; color: #4da6ff; text-decoration: none; border: 1px solid #2a3446; border-radius: 20px; padding: 3px 10px; background: #10151d; }
    .bar {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 10;
      display: flex; gap: 10px; align-items: center;
      padding: 12px 20px; background: #10151d; border-top: 1px solid #2a3446;
    }
    button {
      padding: 9px 20px; background: #1d4e89; color: #dbe4f0;
      border: 1px solid #4da6ff; border-radius: 7px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    button:hover { background: #2563a8; }
    button.ghost { background: #161c26; border-color: #2a3446; }
    #status { font-size: 13px; color: #7c8ba1; margin-left: auto; }
    #status.ok { color: #58d68d; }
    #status.bad { color: #ff8090; }
  </style>
</head>
<body>
  <h1>DIRECT STRIKE <span class="accent">BALANCE</span></h1>
<?php if (!$authed): ?>
  <p class="sub">Trebuie să fii logat ca admin. <a href="./">Mergi la /admin și loghează-te</a>, apoi revino aici.</p>
<?php else: ?>
  <?php $navActive = 'balance'; include __DIR__ . '/nav.php'; ?>
  <div class="sub">Reguli generale (bani, venit, interval wave, costuri tier). Statisticile fiecărei
    unități/clădiri se editează cu <b>⚙ stats</b> în pagina de sprites. Apasă <b>Salvează</b> — se scrie
    în <code>assets/balance.json</code> și devine balansul oficial. ·
    <a href="../" target="_blank">Deschide jocul ↗</a></div>
  <div id="bal-app">Se încarcă…</div>
  <div class="bar">
    <button id="save-btn">Salvează pe server</button>
    <button id="reset-btn" class="ghost">Reset la valorile din cod</button>
    <span id="status"></span>
  </div>

  <div class="group" style="margin-top:22px">
    <h3 style="color:#4da6ff">Import / Export balans</h3>
    <div class="sub" style="margin:2px 0 10px">Salvează sau încarcă întreg config-ul (<code>balance.json</code>) ca fișier.
      <b>Export</b> descarcă un backup al balansului curent. <b>Import</b> aplică un fișier și îl salvează pe server
      dintr-o mișcare — util ca să aplici un rework complet (ex: fișierul <code>backups/balance-20260715.json</code> din repo).
      Import merge și dacă balansul nu s-a încărcat (recuperare).
      <b>Importul aduce doar cifrele de balans</b> — NU atinge setările tale locale: denumiri, viteza de mișcare,
      Size (%), lățime/înălțime (celule), poziția în grila clădirii, viteze de animație, food, XP-ul dat eroului,
      abilitățile alocate eroilor și cosmetica clădirilor (muncitori, foc de tabără).</div>
    <button id="export-btn" class="ghost">⬇ Export (descarcă balance.json)</button>
    <button id="import-btn" class="ghost">⬆ Import (încarcă fișier)</button>
    <input id="import-file" type="file" accept="application/json,.json" style="display:none">
    <span id="io-status" style="margin-left:12px;color:#7c8ba1;font-size:13px"></span>
  </div>

  <div class="group" style="margin-top:12px">
    <h3 style="color:#4da6ff">Optimizare imagini</h3>
    <div class="sub" style="margin:2px 0 10px">Comprimă <b>fără pierderi</b> imaginile <b>PNG și WEBP</b> deja încărcate din <code>assets/</code>:
      re-codează la compresie maximă și șterge metadatele — pixelii și transparența rămân identici, deci calitatea NU se schimbă.
      Fișierul e păstrat doar dacă iese mai mic. JPG-urile sunt lăsate neatinse. Se poate rula oricând, de câte ori vrei.</div>
    <button id="compress-btn">Comprimă imaginile existente</button>
    <span id="compress-status" style="margin-left:12px;color:#7c8ba1;font-size:13px"></span>
  </div>
  <script>
    (function () {
      var btn = document.getElementById('compress-btn');
      var st = document.getElementById('compress-status');
      if (!btn) return;
      function fmt(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(2) + ' MB'; }
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        var acc = { proc: 0, opt: 0, before: 0, after: 0, err: 0 };
        var offset = 0, total = 0, done = false;
        try {
          while (!done) {
            var r = await fetch('compress-images.php', {
              method: 'POST',
              headers: { 'X-DS-Compress': '1', 'Content-Type': 'application/x-www-form-urlencoded' },
              body: 'offset=' + offset,
            });
            if (!r.ok) throw new Error('http ' + r.status);
            var j = await r.json();
            if (j.error) { st.style.color = '#ff8090'; st.textContent = 'Eroare: ' + j.error; btn.disabled = false; return; }
            total = j.total;
            acc.proc += j.processed; acc.opt += j.optimized; acc.before += j.before; acc.after += j.after; acc.err += (j.errors || 0);
            offset = j.next; done = j.done;
            st.style.color = '#7c8ba1';
            st.textContent = 'Se comprimă… ' + acc.proc + '/' + total + ' · economisit ' + fmt(acc.before - acc.after);
          }
          var saved = acc.before - acc.after;
          var pct = acc.before > 0 ? Math.round(saved / acc.before * 100) : 0;
          st.style.color = '#58d68d';
          st.textContent = 'GATA — ' + acc.proc + ' imagini · ' + acc.opt + ' optimizate · economisit ' + fmt(saved) + ' (' + pct + '%)' + (acc.err ? ' · ' + acc.err + ' erori' : '');
        } catch (e) {
          st.style.color = '#ff8090';
          st.textContent = 'Întrerupt la ' + acc.proc + ' imagini (progresul e salvat pe disc — reapasă ca să continui).';
        }
        btn.disabled = false;
      });
    })();
  </script>
  <div class="group" style="margin-top:12px">
    <h3 style="color:#4da6ff">Cache pe dispozitivul jucătorului</h3>
    <div class="sub" style="margin:2px 0 10px">Fiecare cadru de animație e o cerere HTTP separată, așa că un unit cu animații lungi costă zeci de cereri.
      Apasă <b>Generează cache</b> și, după prima vizită, toată arta rămâne stocată în browserul jucătorului — încărcările următoare nu mai ating deloc rețeaua.
      <br><b>Se cachează doar imagini, video și sunet.</b> Codul (<code>.js</code>, <code>.css</code>, <code>.html</code>) și <code>balance.json</code> rămân <code>no-store</code>, exact ca acum, ca să nu poți prinde niciodată cod vechi după un deploy.
      <br>Nu se întâmplă nimic automat: cache-ul se creează doar când apeși aici, și dispare doar când apeși Șterge.
      <br><b>După ce încarci sprite-uri noi, reapasă Generează.</b> Nu e periculos dacă uiți — cache-ul se dezactivează singur când arta s-a schimbat, deci jucătorii văd oricum arta corectă, doar că o iau din nou de pe rețea până reapeși.</div>
    <button id="cache-build">Generează cache</button>
    <button id="cache-clear" style="margin-left:8px">Șterge cache</button>
    <span id="cache-status" style="margin-left:12px;color:#7c8ba1;font-size:13px"></span>
    <div id="cache-bar" style="display:none;margin-top:10px;height:14px;background:#0a0e14;border:1px solid #2a3446;border-radius:8px;overflow:hidden">
      <i id="cache-fill" style="display:block;height:100%;width:0;background:linear-gradient(90deg,#4da6ff,#58d68d);transition:width .15s"></i>
    </div>
  </div>
  <script>
    (function () {
      var bBuild = document.getElementById('cache-build');
      var bClear = document.getElementById('cache-clear');
      var st = document.getElementById('cache-status');
      var bar = document.getElementById('cache-bar');
      var fill = document.getElementById('cache-fill');
      if (!bBuild) return;
      function fmt(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(2) + ' MB'; }
      function say(msg, color) { st.style.color = color || '#7c8ba1'; st.textContent = msg; }
      function progress(done, total) {
        bar.style.display = 'block';
        fill.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
      }

      // current state, read straight off the control file the worker uses
      fetch('../sw-cache.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (c) {
          if (!c || !c.enabled) { say('Cache-ul este OPRIT.'); return; }
          var when = c.v ? new Date(c.v * 1000).toLocaleString('ro-RO') : '?';
          say('Cache ACTIV · ' + (c.urls ? c.urls.length : 0) + ' fișiere · generat ' + when, '#58d68d');
        })
        .catch(function () { say('Cache-ul este OPRIT.'); });

      function post(action) {
        return fetch('cache.php', {
          method: 'POST',
          headers: { 'X-DS-Cache': '1', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'action=' + action,
        }).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        });
      }

      // Download every listed file here, in the admin's own browser. Two reasons:
      // it is the only honest progress bar we can show (players download on their
      // own devices, not on this one), and it proves every single file is really
      // reachable — a broken upload shows up here instead of in someone's match.
      async function warm(urls) {
        var done = 0, bytes = 0, bad = [];
        var CHUNK = 8;
        for (var i = 0; i < urls.length; i += CHUNK) {
          await Promise.all(urls.slice(i, i + CHUNK).map(async function (u) {
            try {
              var r = await fetch('../' + u, { cache: 'reload' });
              if (!r.ok) throw new Error(String(r.status));
              bytes += (await r.blob()).size;
            } catch (e) { bad.push(u); }
            done++;
          }));
          progress(done, urls.length);
          say('Se descarcă… ' + done + '/' + urls.length + ' · ' + fmt(bytes));
        }
        return { bytes: bytes, bad: bad };
      }

      bBuild.addEventListener('click', async function () {
        bBuild.disabled = bClear.disabled = true;
        progress(0, 1);
        say('Se scanează assets/…');
        try {
          var j = await post('build');
          if (j.error) { say('Eroare: ' + j.error, '#ff8090'); bar.style.display = 'none'; return; }
          var ctl = await fetch('../sw-cache.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); });
          var res = await warm(ctl.urls || []);
          progress(1, 1);
          var msg = 'GATA — ' + j.files + ' fișiere în cache (' + fmt(res.bytes) + ').';
          if (res.bad.length) {
            say(msg + ' ' + res.bad.length + ' nu s-au putut descărca: ' + res.bad.slice(0, 3).join(', ') + (res.bad.length > 3 ? '…' : ''), '#ffd35c');
          } else {
            say(msg + ' Jucătorii le primesc de la următoarea încărcare.', '#58d68d');
          }
        } catch (e) {
          say('A eșuat: ' + e.message, '#ff8090');
        }
        bBuild.disabled = bClear.disabled = false;
      });

      bClear.addEventListener('click', async function () {
        bBuild.disabled = bClear.disabled = true;
        bar.style.display = 'none';
        say('Se golește…');
        try {
          var j = await post('clear');
          if (j.error) say('Eroare: ' + j.error, '#ff8090');
          else say('Cache ȘTERS. Fiecare dispozitiv îl aruncă la următoarea încărcare a jocului.', '#58d68d');
        } catch (e) {
          say('A eșuat: ' + e.message, '#ff8090');
        }
        bBuild.disabled = bClear.disabled = false;
      });
    })();
  </script>
  <script type="module" src="../src/ui/admin-balance.js?v=<?= time() ?>"></script>
<?php endif; ?>
</body>
</html>
