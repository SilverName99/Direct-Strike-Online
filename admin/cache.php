<?php
// Asset-cache control — admin only. Writes /sw-cache.json, the file sw.js reads
// to decide what (if anything) to keep on the player's device.
//
// Nothing here runs on its own: the cache is built only when the admin presses
// the button, and dropped only when the admin presses the other one.
//
// Only MEDIA is ever listed. .html/.js/.mjs/.css/.json are deliberately left
// out — .htaccess marks those `no-store` so a deploy can never serve stale
// code, and caching them would undo that.

declare(strict_types=1);
session_start();
define('DS_ADMIN', 1);
header('Content-Type: application/json');

if (empty($_SESSION['auth'])) { http_response_code(401); echo json_encode(['error' => 'auth']); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); echo json_encode(['error' => 'method']); exit; }
if (($_SERVER['HTTP_X_DS_CACHE'] ?? '') !== '1') { http_response_code(400); echo json_encode(['error' => 'header']); exit; }

@set_time_limit(0);

const MEDIA_EXT = ['png', 'webp', 'jpg', 'jpeg', 'gif', 'svg', 'avif',
                   'mp4', 'webm', 'ogg', 'ogv', 'mp3', 'wav', 'm4a',
                   'woff', 'woff2', 'ttf', 'otf'];

$root = dirname(__DIR__);
$control = $root . '/sw-cache.json';

// Write the control file and hand back what the browser needs to report.
function writeControl(string $path, array $data): bool {
  $json = json_encode($data, JSON_UNESCAPED_SLASHES);
  if ($json === false) return false;
  // write-then-rename so a player can never fetch a half-written file
  $tmp = $path . '.tmp';
  if (@file_put_contents($tmp, $json) === false) return false;
  if (!@rename($tmp, $path)) { @unlink($tmp); return false; }
  return true;
}

$action = $_POST['action'] ?? '';

// ---- clear: tell every device to drop what it holds ------------------------
if ($action === 'clear') {
  $ok = writeControl($control, ['enabled' => false, 'v' => time(), 'urls' => []]);
  if (!$ok) { echo json_encode(['error' => 'Nu pot scrie sw-cache.json (drepturi de scriere?)']); exit; }
  echo json_encode(['ok' => true, 'cleared' => true]);
  exit;
}

// ---- build: list every media file under assets/ ----------------------------
if ($action !== 'build') { echo json_encode(['error' => 'action']); exit; }

$assets = $root . '/assets';
if (!is_dir($assets)) { echo json_encode(['error' => 'Folderul assets/ nu există']); exit; }

$urls = [];
$bytes = 0;
$it = new RecursiveIteratorIterator(
  new RecursiveDirectoryIterator($assets, FilesystemIterator::SKIP_DOTS),
  RecursiveIteratorIterator::LEAVES_ONLY
);
foreach ($it as $f) {
  if (!$f->isFile()) continue;
  $ext = strtolower($f->getExtension());
  if (!in_array($ext, MEDIA_EXT, true)) continue;
  // site-root-relative path, which is exactly what the game requests
  $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($root) + 1));
  $urls[] = $rel;
  $bytes += (int)$f->getSize();
}

sort($urls);

if (!$urls) { echo json_encode(['error' => 'Nu am găsit nicio imagine în assets/ — încarcă întâi sprite-uri.']); exit; }

// The sprite manifest's version at this moment. The game asks for every frame
// as `…/idle_0.png?v=<this>`, so when new art is uploaded the number changes and
// sw.js stops trusting the cache — players can never be served stale frames
// because someone forgot to press the button again.
$mv = '0';
$manFile = $assets . '/units/manifest.json';
if (is_file($manFile)) {
  $man = json_decode((string)@file_get_contents($manFile), true);
  if (is_array($man) && isset($man['v'])) {
    $mv = preg_replace('/[^A-Za-z0-9_.-]/', '', (string)$man['v']);
    if ($mv === '') $mv = '0';
  }
}

$v = time();
if (!writeControl($control, ['enabled' => true, 'v' => $v, 'mv' => $mv, 'urls' => $urls])) {
  echo json_encode(['error' => 'Nu pot scrie sw-cache.json (drepturi de scriere?)']);
  exit;
}

echo json_encode(['ok' => true, 'files' => count($urls), 'bytes' => $bytes, 'v' => $v, 'mv' => $mv]);
