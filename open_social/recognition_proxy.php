<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

$state = \Drupal::state();
$STATE_KEY = 'openserver_recognitions_v1';
$items = $state->get($STATE_KEY, []);
if (!is_array($items)) {
  $items = [];
}
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$id = $_GET['id'] ?? openserver_path_id('recognition_proxy.php');
try {
  if ($method === 'GET') {
    openserver_json(['data' => $items]);
  }

  $input = openserver_json_input();
  $rec = $input['data'] ?? $input;

  if ($method === 'POST') {
    if (empty($rec['id'])) {
      $rec['id'] = 'rec-' . time();
    }
    if (empty($rec['date'])) {
      $rec['date'] = date('Y-m-d');
    }
    if (!isset($rec['likes'])) {
      $rec['likes'] = 1;
    }
    array_unshift($items, $rec);
    $state->set($STATE_KEY, $items);
    openserver_json(['status' => 'success', 'data' => $rec], 201);
  }

  if ($method === 'PATCH') {
    $rid = $id ?: ($rec['id'] ?? null);
    if (!$rid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $found = false;
    foreach ($items as &$item) {
      if (($item['id'] ?? '') === $rid) {
        $item = array_merge($item, $rec, ['id' => $rid]);
        $found = true;
        $rec = $item;
        break;
      }
    }
    unset($item);
    if (!$found) {
      $rec['id'] = $rid;
      $items[] = $rec;
    }
    $state->set($STATE_KEY, $items);
    openserver_json(['status' => 'success', 'data' => $rec]);
  }

  if ($method === 'DELETE') {
    $rid = $id ?: ($rec['id'] ?? null);
    if (!$rid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $items = array_values(array_filter($items, function ($item) use ($rid) {
      return ($item['id'] ?? '') !== $rid;
    }));
    $state->set($STATE_KEY, $items);
    openserver_json(['status' => 'success']);
  }

  openserver_json(['error' => 'Invalid request'], 400);
} catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage()], 500);
}
