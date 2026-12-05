<?php

/**
 * Extra post metadata: following-only visibility (Drupal vis 3 is group-only).
 *
 * GET              — { data: { "<uuid>": "following"|"public" } }
 * POST { id, visibility }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$COLLECTION = 'post_meta';
$STATE_KEY = 'openserver_post_visibility_v1';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$map = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($map)) {
  $map = [];
}

try {
  if ($method === 'GET') {
    openserver_json(['data' => $map]);
  }

  if ($method === 'POST') {
    $input = openserver_json_input();
    $id = (string) ($input['id'] ?? $input['data']['id'] ?? '');
    $visibility = strtolower((string) ($input['visibility'] ?? $input['data']['visibility'] ?? ''));
    if ($id === '') {
      openserver_json(['error' => 'Missing id'], 400);
    }
    if (!in_array($visibility, ['following', 'public', 'community'], TRUE)) {
      $visibility = 'following';
    }
    $map[$id] = $visibility;
    openserver_kv_set($COLLECTION, $STATE_KEY, $map);
    openserver_json(['status' => 'success', 'data' => ['id' => $id, 'visibility' => $visibility]], 201);
  }

  openserver_json(['error' => 'Unsupported method'], 405);
}
catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage(), 'data' => []], 500);
}
