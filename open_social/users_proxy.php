<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, PATCH, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
  http_response_code(204);
  exit;
}

function users_proxy_serialize_user($user) {
  $uid = (int) $user->id();
  $name = $user->getAccountName();
  $displayName = $user->getDisplayName();

  return [
    'type' => 'user--user',
    'id' => $user->uuid(),
    'attributes' => [
      'drupal_internal__uid' => $uid,
      'drupal_internal_uid' => $uid,
      'name' => $name,
      'username' => $name,
      'display_name' => $displayName ?: $name,
      'mail' => $user->getEmail(),
      'status' => (bool) $user->isActive(),
      'roles' => array_values($user->getRoles()),
      'created' => date('c', (int) $user->getCreatedTime()),
    ],
  ];
}

try {
  $storage = \Drupal::entityTypeManager()->getStorage('user');
  $account = \Drupal::currentUser();

  if ($method === 'PATCH') {
    if (!$account->hasPermission('administer users')) {
      openserver_json(['error' => 'You do not have permission to update users'], 403);
      exit;
    }

    $input = openserver_json_input();
    $payload = $input['data'] ?? $input;
    $uuid = $payload['id'] ?? $_GET['id'] ?? NULL;
    $attrs = $payload['attributes'] ?? [];

    if (!$uuid) {
      openserver_json(['error' => 'User UUID is required'], 400);
      exit;
    }

    $users = $storage->loadByProperties(['uuid' => $uuid]);
    $user = $users ? reset($users) : NULL;
    if (!$user || (int) $user->id() <= 0) {
      openserver_json(['error' => 'User not found'], 404);
      exit;
    }

    if (isset($attrs['name']) && trim((string) $attrs['name']) !== '') {
      $nextName = trim((string) $attrs['name']);
      if (openserver_find_user_conflict('name', $nextName, (int) $user->id()) !== NULL) {
        openserver_json(['error' => "The username '$nextName' is already taken."], 409);
        exit;
      }
      $user->setUsername($nextName);
    }
    if (array_key_exists('mail', $attrs)) {
      $nextMail = strtolower(trim((string) $attrs['mail']));
      if ($nextMail === '' || !filter_var($nextMail, FILTER_VALIDATE_EMAIL)) {
        openserver_json(['error' => 'A valid unique email address is required.'], 400);
        exit;
      }
      if (openserver_find_user_conflict('mail', $nextMail, (int) $user->id()) !== NULL) {
        openserver_json(['error' => "An account with the email '$nextMail' already exists."], 409);
        exit;
      }
      $user->setEmail($nextMail);
    }
    if (array_key_exists('status', $attrs)) {
      $user->set('status', $attrs['status'] ? 1 : 0);
    }
    if (array_key_exists('pass', $attrs)) {
      $pass = is_array($attrs['pass'])
        ? (string) ($attrs['pass']['value'] ?? '')
        : (string) $attrs['pass'];
      $pass = trim($pass);
      if ($pass !== '') {
        [$pwValid, $pwError] = openserver_validate_password_strength($pass);
        if (!$pwValid) {
          openserver_json(['error' => $pwError], 400);
          exit;
        }
        $user->setPassword($pass);
      }
    }

    $user->save();

    openserver_json(['data' => users_proxy_serialize_user($user)], 200);
    exit;
  }

  if ($method !== 'GET') {
    openserver_json(['error' => 'Method not supported'], 405);
    exit;
  }

  $includeAll = !empty($_GET['all']);
  $q = trim((string) ($_GET['q'] ?? ''));
  $limit = isset($_GET['limit']) ? (int) $_GET['limit'] : 0;
  if ($limit < 0) {
    $limit = 0;
  }
  if ($limit > 100) {
    $limit = 100;
  }

  if ($includeAll && !$account->hasPermission('administer users')) {
    openserver_json(['error' => 'You do not have permission to list all users'], 403);
    exit;
  }

  $query = $storage->getQuery()
    ->accessCheck(FALSE)
    ->sort('uid', 'ASC');

  if (!$includeAll) {
    $query->condition('status', 1);
  }

  $uids = $query->execute();
  $data = [];
  $qLower = $q !== '' ? mb_strtolower($q) : '';

  foreach ($uids as $uid) {
    if ((int) $uid <= 0) {
      continue;
    }

    $user = $storage->load($uid);
    if (!$user) {
      continue;
    }

    // Skip empty-name stubs (ghost/orphan accounts that render as "Unknown").
    $accountName = trim((string) $user->getAccountName());
    if ($accountName === '' && (int) $uid > 1) {
      continue;
    }

    if ($qLower !== '') {
      $name = mb_strtolower($accountName);
      $display = mb_strtolower((string) $user->getDisplayName());
      if (strpos($name, $qLower) === FALSE && strpos($display, $qLower) === FALSE) {
        continue;
      }
    }

    $data[] = users_proxy_serialize_user($user);

    if ($limit > 0 && count($data) >= $limit) {
      break;
    }
  }

  openserver_json([
    'data' => $data,
    'meta' => [
      'q' => $q,
      'limit' => $limit,
      'count' => count($data),
    ],
  ], 200);

}
catch (\Throwable $e) {
  openserver_json([
    'status' => 'error',
    'message' => $e->getMessage(),
  ], 500);
}
