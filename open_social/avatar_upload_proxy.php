<?php
/**
 * Upload + attach a profile avatar in one request.
 * POST multipart field "avatar" (file) OR JSON { "image_base64": "data:image/...;base64,..." }
 * Returns { status, avatar, uid, file_id }
 */
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('POST, OPTIONS');
openserver_boot();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
  http_response_code(204);
  exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
  openserver_json(['status' => 'error', 'message' => 'POST required'], 405);
}

$account = \Drupal::currentUser();
if (!$account->isAuthenticated()) {
  openserver_json(['status' => 'error', 'message' => 'Authentication required'], 401);
}

$uid = (int) $account->id();

try {
  $binary = NULL;
  $filename = 'avatar-' . time() . '.png';
  $mime = 'image/png';

  if (!empty($_FILES['avatar']) && is_uploaded_file($_FILES['avatar']['tmp_name'])) {
    $binary = file_get_contents($_FILES['avatar']['tmp_name']);
    $orig = (string) ($_FILES['avatar']['name'] ?? 'avatar.png');
    $mime = (string) ($_FILES['avatar']['type'] ?: 'application/octet-stream');
    $ext = strtolower(pathinfo($orig, PATHINFO_EXTENSION));
    if (!in_array($ext, ['png', 'gif', 'jpg', 'jpeg', 'webp'], TRUE)) {
      // Sniff from bytes / mime.
      if (str_contains($mime, 'jpeg') || str_contains($mime, 'jpg')) {
        $ext = 'jpg';
      } elseif (str_contains($mime, 'png')) {
        $ext = 'png';
      } elseif (str_contains($mime, 'gif')) {
        $ext = 'gif';
      } elseif (str_contains($mime, 'webp')) {
        $ext = 'webp';
      } else {
        $ext = 'jpg';
      }
    }
    $filename = 'avatar-' . time() . '.' . $ext;
  } else {
    $input = openserver_json_input();
    $dataUrl = (string) ($input['image_base64'] ?? $input['avatar'] ?? '');
    if ($dataUrl && preg_match('#^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$#s', $dataUrl, $m)) {
      $mime = $m[1];
      $binary = base64_decode($m[2], TRUE);
      $ext = match (TRUE) {
        str_contains($mime, 'png') => 'png',
        str_contains($mime, 'gif') => 'gif',
        str_contains($mime, 'webp') => 'webp',
        default => 'jpg',
      };
      $filename = 'avatar-' . time() . '.' . $ext;
    }
  }

  if ($binary === NULL || $binary === FALSE || $binary === '') {
    openserver_json(['status' => 'error', 'message' => 'No image uploaded'], 400);
  }

  // Prefer public:// so avatar_proxy / LAN clients can always resolve the file.
  $directory = 'public://' . date('Y-m');
  \Drupal::service('file_system')->prepareDirectory(
    $directory,
    \Drupal\Core\File\FileSystemInterface::CREATE_DIRECTORY | \Drupal\Core\File\FileSystemInterface::MODIFY_PERMISSIONS
  );
  $destination = $directory . '/' . $filename;

  /** @var \Drupal\file\FileInterface|false $file */
  $file = \Drupal::service('file.repository')->writeData($binary, $destination, \Drupal\Core\File\FileSystemInterface::EXISTS_RENAME);
  if (!$file) {
    openserver_json(['status' => 'error', 'message' => 'Could not write avatar file'], 500);
  }
  $file->setPermanent();
  $file->save();

  $profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
  $pids = $profile_storage->getQuery()
    ->condition('uid', $uid)
    ->condition('type', 'profile')
    ->accessCheck(FALSE)
    ->execute();

  if (!empty($pids)) {
    $profile = $profile_storage->load(reset($pids));
  } else {
    $profile = $profile_storage->create(['type' => 'profile', 'uid' => $uid]);
  }

  if (!$profile->hasField('field_profile_image')) {
    openserver_json(['status' => 'error', 'message' => 'Profile image field missing'], 500);
  }

  $profile->set('field_profile_image', [
    'target_id' => $file->id(),
    'alt' => 'Profile photo',
  ]);
  $profile->save();

  $avatar = openserver_avatar_proxy_url($uid, TRUE);
  openserver_json([
    'status' => 'success',
    'uid' => $uid,
    'file_id' => $file->uuid(),
    'fid' => (int) $file->id(),
    'avatar' => $avatar,
  ]);
} catch (\Throwable $e) {
  openserver_json(['status' => 'error', 'message' => $e->getMessage()], 500);
}
