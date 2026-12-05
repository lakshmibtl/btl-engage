<?php

use Drupal\Core\Access\CsrfRequestHeaderAccessCheck;
use Drupal\user\Entity\User;

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
  http_response_code(204);
  exit;
}

if ($method !== 'POST') {
  openserver_json(['error' => 'Only POST is supported'], 405);
  exit;
}

$account = \Drupal::currentUser();

if (!$account->isAuthenticated()) {
  openserver_json(['error' => 'Not authenticated'], 401);
  exit;
}

if (!$account->hasPermission('administer users')) {
  openserver_json(['error' => 'You do not have permission to manage users'], 403);
  exit;
}

$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
if (!$csrfToken || !\Drupal::service('csrf_token')->validate($csrfToken, CsrfRequestHeaderAccessCheck::TOKEN_KEY)) {
  openserver_json(['error' => $csrfToken ? 'Invalid CSRF token' : 'CSRF token missing'], 403);
  exit;
}

$input = openserver_json_input();
$action = strtolower(trim((string) ($input['action'] ?? '')));
$uuids = $input['uuids'] ?? [];

if (!in_array($action, ['activate', 'block', 'delete'], TRUE)) {
  openserver_json(['error' => 'Invalid action. Use activate, block, or delete.'], 400);
  exit;
}

if (!is_array($uuids) || count($uuids) === 0) {
  openserver_json(['error' => 'uuids array is required'], 400);
  exit;
}

$processed = [];
$failed = [];
$currentUid = (int) $account->id();

foreach ($uuids as $uuid) {
  $uuid = trim((string) $uuid);
  if ($uuid === '') {
    continue;
  }

  $uids = \Drupal::entityQuery('user')
    ->accessCheck(FALSE)
    ->condition('uuid', $uuid)
    ->execute();

  if (empty($uids)) {
    $failed[] = ['uuid' => $uuid, 'error' => 'User not found'];
    continue;
  }

  $uid = (int) reset($uids);

  if ($uid <= 1) {
    $failed[] = ['uuid' => $uuid, 'error' => 'System accounts cannot be modified'];
    continue;
  }

  if ($action === 'delete' && $uid === $currentUid) {
    $failed[] = ['uuid' => $uuid, 'error' => 'You cannot delete your own account'];
    continue;
  }

  $user = User::load($uid);
  if (!$user) {
    $failed[] = ['uuid' => $uuid, 'error' => 'User could not be loaded'];
    continue;
  }

  try {
    if ($action === 'activate') {
      $user->set('status', 1);
      $user->save();
      $processed[] = ['uuid' => $uuid, 'uid' => $uid, 'name' => $user->getAccountName(), 'action' => 'activate'];
    }
    elseif ($action === 'block') {
      $user->set('status', 0);
      $user->save();
      $processed[] = ['uuid' => $uuid, 'uid' => $uid, 'name' => $user->getAccountName(), 'action' => 'block'];
    }
    else {
      $name = $user->getAccountName();
      $user->delete();
      $processed[] = ['uuid' => $uuid, 'uid' => $uid, 'name' => $name, 'action' => 'delete'];
    }
  }
  catch (\Throwable $e) {
    $failed[] = ['uuid' => $uuid, 'error' => $e->getMessage()];
  }
}

openserver_json([
  'success' => count($failed) === 0,
  'action' => $action,
  'processed' => $processed,
  'failed' => $failed,
  'processed_count' => count($processed),
  'failed_count' => count($failed),
], count($processed) > 0 ? 200 : 400);
