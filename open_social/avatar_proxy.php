<?php
/**
 * Stream a user's profile avatar with permissive CORS.
 * Usage: /avatar_proxy.php?uid=1  or  /avatar_proxy.php?username=admin
 */
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('GET, OPTIONS');
openserver_boot();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
  http_response_code(204);
  exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
  http_response_code(405);
  exit('Method not allowed');
}

$uid = isset($_GET['uid']) ? (int) $_GET['uid'] : 0;
$username = trim((string) ($_GET['username'] ?? ''));

try {
  if (!$uid && $username !== '') {
    $uids = \Drupal::entityTypeManager()->getStorage('user')->getQuery()
      ->condition('name', $username)
      ->accessCheck(FALSE)
      ->execute();
    if (!empty($uids)) {
      $uid = (int) reset($uids);
    }
  }
  if (!$uid) {
    $account = \Drupal::currentUser();
    if ($account->isAuthenticated()) {
      $uid = (int) $account->id();
    }
  }
  if (!$uid) {
    http_response_code(404);
    exit('User not found');
  }

  $file = openserver_resolve_profile_avatar_file($uid);
  if (!$file) {
    http_response_code(404);
    exit('Avatar not found');
  }

  $uri = $file->getFileUri();
  $realPath = \Drupal::service('file_system')->realpath($uri);
  if (!$realPath || !is_file($realPath)) {
    http_response_code(404);
    exit('Avatar file missing');
  }

  $mime = mime_content_type($realPath) ?: ($file->getMimeType() ?: 'application/octet-stream');
  // Prefer magic-byte sniff when DB mime disagrees with actual bytes (common for JPEG saved as .png).
  $fh = fopen($realPath, 'rb');
  if ($fh) {
    $sig = fread($fh, 12);
    fclose($fh);
    if (strncmp($sig, "\xFF\xD8\xFF", 3) === 0) {
      $mime = 'image/jpeg';
    } elseif (strncmp($sig, "\x89PNG\r\n\x1a\n", 8) === 0) {
      $mime = 'image/png';
    } elseif (strncmp($sig, 'GIF87a', 6) === 0 || strncmp($sig, 'GIF89a', 6) === 0) {
      $mime = 'image/gif';
    } elseif (strncmp($sig, 'RIFF', 4) === 0 && substr($sig, 8, 4) === 'WEBP') {
      $mime = 'image/webp';
    }
  }

  header('Access-Control-Allow-Origin: *');
  header('Access-Control-Allow-Methods: GET, OPTIONS');
  header('Cross-Origin-Resource-Policy: cross-origin');
  header('Content-Type: ' . $mime);
  header('Content-Length: ' . filesize($realPath));
  header('Cache-Control: public, max-age=300');
  readfile($realPath);
  exit;
} catch (\Throwable $e) {
  http_response_code(500);
  exit('Avatar error');
}
