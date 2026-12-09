<?php

/**
 * Dedicated Feeling / Activity API for posts.
 *
 * GET               -> { data: { "<post_uuid>": { emoji, label, short, group, uid, updated } }, options: [...] }
 * GET ?id=<uuid>    -> { data: { ... } | null, options: [...] }
 * POST              -> { id, emoji, label, short, group } (requires authenticated session)
 * DELETE ?id=<uuid> -> removes feeling for a post (owner or administrator)
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, DELETE, OPTIONS');
openserver_boot();

$COLLECTION = 'post_feelings';
$STATE_KEY = 'openserver_post_feelings_v1';

$FEELING_OPTIONS = [
  ['group' => 'feelings', 'emoji' => '😊', 'short' => 'Happy', 'label' => 'feeling happy'],
  ['group' => 'feelings', 'emoji' => '🥳', 'short' => 'Excited', 'label' => 'feeling excited'],
  ['group' => 'feelings', 'emoji' => '🙏', 'short' => 'Grateful', 'label' => 'feeling grateful'],
  ['group' => 'feelings', 'emoji' => '💪', 'short' => 'Motivated', 'label' => 'feeling motivated'],
  ['group' => 'feelings', 'emoji' => '🤩', 'short' => 'Proud', 'label' => 'feeling proud'],
  ['group' => 'feelings', 'emoji' => '😎', 'short' => 'Cool', 'label' => 'feeling cool'],
  ['group' => 'feelings', 'emoji' => '😌', 'short' => 'Relaxed', 'label' => 'feeling relaxed'],
  ['group' => 'feelings', 'emoji' => '🤔', 'short' => 'Thoughtful', 'label' => 'feeling thoughtful'],
  ['group' => 'activities', 'emoji' => '🎉', 'short' => 'Celebrating', 'label' => 'celebrating'],
  ['group' => 'activities', 'emoji' => '💻', 'short' => 'Working', 'label' => 'working on a project'],
  ['group' => 'activities', 'emoji' => '🚀', 'short' => 'Launching', 'label' => 'launching something new'],
  ['group' => 'activities', 'emoji' => '📚', 'short' => 'Learning', 'label' => 'learning'],
  ['group' => 'activities', 'emoji' => '🤝', 'short' => 'Collaborating', 'label' => 'collaborating'],
  ['group' => 'activities', 'emoji' => '☕', 'short' => 'Coffee break', 'label' => 'having coffee'],
  ['group' => 'activities', 'emoji' => '🏆', 'short' => 'Winning', 'label' => 'achieving a milestone'],
];

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$map = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($map)) {
  $map = [];
}

try {
  if ($method === 'GET') {
    $id = trim((string) ($_GET['id'] ?? ''));
    if ($id !== '') {
      openserver_json([
        'data' => $map[$id] ?? NULL,
        'options' => $FEELING_OPTIONS,
      ]);
    }
    openserver_json([
      'data' => $map,
      'options' => $FEELING_OPTIONS,
    ]);
  }

  $account = \Drupal::currentUser();
  if (!$account || !$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required'], 401);
  }

  $input = openserver_json_input();
  $action = trim((string) ($_GET['action'] ?? $input['action'] ?? ''));

  if ($method === 'DELETE' || $action === 'delete') {
    $id = trim((string) ($_GET['id'] ?? $input['id'] ?? $input['data']['id'] ?? ''));
    if ($id === '') {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $existing = $map[$id] ?? NULL;
    $isAdmin = $account->hasRole('administrator') || $account->hasRole('sitemanager');
    if (is_array($existing) && isset($existing['uid']) && (int) $existing['uid'] !== (int) $account->id() && !$isAdmin) {
      openserver_json(['error' => 'Forbidden'], 403);
    }
    unset($map[$id]);
    openserver_kv_set($COLLECTION, $STATE_KEY, $map);
    openserver_json(['status' => 'deleted', 'id' => $id], 200);
  }

  if ($method === 'POST') {
    $payload = is_array($input['data'] ?? NULL) ? $input['data'] : $input;
    $id = trim((string) ($input['id'] ?? $payload['id'] ?? $_GET['id'] ?? ''));
    $emoji = trim((string) ($payload['emoji'] ?? ''));
    $label = trim((string) ($payload['label'] ?? ''));
    $short = trim((string) ($payload['short'] ?? ''));
    $group = trim((string) ($payload['group'] ?? 'feelings'));

    if ($id === '') {
      openserver_json(['error' => 'Missing post id'], 400);
    }
    if ($label === '') {
      unset($map[$id]);
      openserver_kv_set($COLLECTION, $STATE_KEY, $map);
      openserver_json(['status' => 'deleted', 'id' => $id], 200);
    }
    if (!in_array($group, ['feelings', 'activities'], TRUE)) {
      $group = 'feelings';
    }

    $entry = [
      'id' => $id,
      'emoji' => $emoji,
      'label' => $label,
      'short' => $short !== '' ? $short : $label,
      'group' => $group,
      'uid' => (int) $account->id(),
      'updated' => time(),
    ];
    $map[$id] = $entry;
    openserver_kv_set($COLLECTION, $STATE_KEY, $map);

    openserver_json([
      'status' => 'success',
      'data' => $entry,
    ], 201);
  }

  openserver_json(['error' => 'Unsupported method'], 405);
}
catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage(), 'data' => []], 500);
}

