<?php
/**
 * Likes proxy — durable DB-backed store (openserver_kv), not ephemeral state.
 */
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('GET, POST, DELETE, OPTIONS');
openserver_boot();

$COLLECTION = 'likes';
$STATE_KEY = 'openserver_likes_data_v1';
$likes = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($likes)) {
  $likes = [];
}

$uuid = $_GET['id'] ?? openserver_path_id('likes_proxy.php');
if ($uuid !== NULL) {
  $uuid = trim((string) $uuid);
  if ($uuid === '') {
    $uuid = NULL;
  }
}

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET' && !$uuid) {
  openserver_json(['data' => array_values($likes)]);
}

if ($method === 'GET' && $uuid) {
  foreach ($likes as $like) {
    if (($like['id'] ?? '') === $uuid) {
      openserver_json(['data' => $like]);
    }
  }
  openserver_json(['error' => 'Like not found'], 404);
}

if ($method === 'POST') {
  $payload = openserver_json_input();
  if (!$payload || !isset($payload['data'])) {
    openserver_json(['error' => 'Invalid payload'], 400);
  }
  $likeData = $payload['data'];
  $username = 'anonymous';
  if (!empty($_SERVER['HTTP_X_LOGGED_IN_USER'])) {
    $username = trim($_SERVER['HTTP_X_LOGGED_IN_USER']);
  } elseif (\Drupal::currentUser()->isAuthenticated()) {
    $username = \Drupal::currentUser()->getAccountName();
  }

  $entityType = $likeData['relationships']['entity_id']['data']['type'] ?? 'post--post';
  $entityId = $likeData['relationships']['entity_id']['data']['id'] ?? '';

  // Honor author "allow likes" preference.
  try {
    if ($entityId) {
      $post = \Drupal::service('entity.repository')->loadEntityByUuid('post', $entityId);
      if ($post && method_exists($post, 'getOwnerId')) {
        $ownerUid = (int) $post->getOwnerId();
        $prefsStore = openserver_kv_get('prefs', 'openserver_user_prefs_v1', []);
        $ownerPrefs = is_array($prefsStore) ? ($prefsStore['by_uid'][(string) $ownerUid] ?? NULL) : NULL;
        if (is_array($ownerPrefs) && array_key_exists('allow_likes', $ownerPrefs) && empty($ownerPrefs['allow_likes'])) {
          $currentUid = (int) \Drupal::currentUser()->id();
          if ($currentUid !== $ownerUid) {
            openserver_json(['error' => 'The author has disabled likes on their posts'], 403);
          }
        }
      }
    }
  } catch (\Throwable $e) {
    // Continue if post lookup fails.
  }

  // Idempotent: one like per user per entity.
  foreach ($likes as $existing) {
    $existingEntity = $existing['relationships']['entity_id']['data']['id'] ?? '';
    $existingUser = $existing['attributes']['username'] ?? '';
    if ($existingEntity === $entityId && strcasecmp($existingUser, $username) === 0) {
      openserver_json(['data' => $existing]);
    }
  }

  $newLike = [
    'id' => openserver_uuid(),
    'type' => 'vote--like',
    'attributes' => [
      'username' => $username,
      'created' => date(DATE_ATOM),
    ],
    'relationships' => [
      'entity_id' => [
        'data' => [
          'type' => $entityType,
          'id' => $entityId,
        ],
      ],
    ],
  ];
  $likes[] = $newLike;
  openserver_kv_set($COLLECTION, $STATE_KEY, array_values($likes));
  openserver_json(['data' => $newLike], 201);
}

if ($method === 'DELETE') {
  if (!$uuid) {
    $bodyPayload = openserver_json_input();
    $uuid = trim((string) ($bodyPayload['id'] ?? $bodyPayload['entity_id'] ?? ''));
  }
  if ($uuid) {
  $username = 'anonymous';
  if (!empty($_SERVER['HTTP_X_LOGGED_IN_USER'])) {
    $username = trim($_SERVER['HTTP_X_LOGGED_IN_USER']);
  } elseif (\Drupal::currentUser()->isAuthenticated()) {
    $username = \Drupal::currentUser()->getAccountName();
  }

  $filtered = [];
  $removed = FALSE;
  foreach ($likes as $like) {
    if (($like['id'] ?? '') === $uuid) {
      $removed = TRUE;
      continue;
    }
    $filtered[] = $like;
  }

  if (!$removed) {
    $filtered = [];
    for ($i = count($likes) - 1; $i >= 0; $i--) {
      $like = $likes[$i];
      $targetPostId = $like['relationships']['entity_id']['data']['id'] ?? '';
      $likeUser = $like['attributes']['username'] ?? 'anonymous';
      if (!$removed && $targetPostId === $uuid && strcasecmp($likeUser, $username) === 0) {
        $removed = TRUE;
        continue;
      }
      $filtered[] = $like;
    }
    $filtered = array_reverse($filtered);
  }

  if ($removed) {
    openserver_kv_set($COLLECTION, $STATE_KEY, array_values($filtered));
    openserver_json(['status' => 'success', 'message' => 'Like removed successfully']);
  }
  openserver_json(['error' => 'Like not found'], 404);
  }
}

openserver_json(['error' => 'Invalid request'], 400);
