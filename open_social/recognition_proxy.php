<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('GET, POST, PATCH, DELETE, OPTIONS');
openserver_boot();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
  http_response_code(204);
  exit;
}

/**
 * Return lowercase identity tokens for the current Drupal user.
 */
function recognition_user_tokens($account) {
  $tokens = [];
  $uid = (int) $account->id();
  if ($uid > 0) {
    $tokens[] = 'uid:' . $uid;
    $tokens[] = (string) $uid;
  }
  $acctName = strtolower(trim((string) $account->getAccountName()));
  if ($acctName !== '') {
    $tokens[] = $acctName;
  }
  $dispName = strtolower(trim((string) $account->getDisplayName()));
  if ($dispName !== '') {
    $tokens[] = $dispName;
  }
  return array_values(array_unique($tokens));
}

/**
 * Normalize liked_by into a unique list of non-empty string identifiers.
 */
function recognition_normalize_liked_by($raw) {
  if (!is_array($raw)) {
    return [];
  }
  $clean = [];
  foreach ($raw as $entry) {
    $val = strtolower(trim((string) $entry));
    if ($val !== '' && !in_array($val, $clean, TRUE)) {
      $clean[] = $val;
    }
  }
  return $clean;
}

/**
 * Check whether the given user already appreciated a recognition item.
 */
function recognition_has_user_liked(array $likedBy, $account) {
  $tokens = recognition_user_tokens($account);
  if (empty($tokens) || empty($likedBy)) {
    return FALSE;
  }
  foreach ($likedBy as $entry) {
    if (in_array(strtolower(trim((string) $entry)), $tokens, TRUE)) {
      return TRUE;
    }
  }
  return FALSE;
}

/**
 * Attach normalized liked_by and per-user appreciated_by_me flag.
 */
function recognition_serialize_item(array $item, $account) {
  $likedBy = recognition_normalize_liked_by($item['liked_by'] ?? []);
  $item['liked_by'] = $likedBy;
  $item['likes'] = max(0, (int) ($item['likes'] ?? count($likedBy)));
  $item['appreciated_by_me'] = ($account && $account->isAuthenticated())
    ? recognition_has_user_liked($likedBy, $account)
    : FALSE;
  return $item;
}

$account = \Drupal::currentUser();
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
    $serialized = array_map(static function ($item) use ($account) {
      return is_array($item) ? recognition_serialize_item($item, $account) : $item;
    }, $items);
    openserver_json(['data' => array_values($serialized)]);
  }

  if (!$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required'], 401);
  }

  $input = openserver_json_input();
  $action = strtolower(trim((string) ($input['action'] ?? '')));
  $rec = $input['data'] ?? $input;
  if (!is_array($rec)) {
    $rec = [];
  }

  if ($method === 'POST') {
    if (empty($rec['id'])) {
      $rec['id'] = 'rec-' . time();
    }
    if (empty($rec['date'])) {
      $rec['date'] = date('Y-m-d');
    }
    $rec['liked_by'] = recognition_normalize_liked_by($rec['liked_by'] ?? []);
    if (!isset($rec['likes'])) {
      $rec['likes'] = count($rec['liked_by']);
    }
    array_unshift($items, $rec);
    $state->set($STATE_KEY, $items);
    openserver_json(['status' => 'success', 'data' => recognition_serialize_item($rec, $account)], 201);
  }

  if ($method === 'PATCH') {
    $rid = $id ?: ($rec['id'] ?? NULL);
    if (!$rid) {
      openserver_json(['error' => 'Missing id'], 400);
    }

    $foundIndex = NULL;
    foreach ($items as $idx => $item) {
      if (is_array($item) && ($item['id'] ?? '') === $rid) {
        $foundIndex = $idx;
        break;
      }
    }

    if ($action === 'toggle_appreciate' || $action === 'appreciate' || $action === 'unappreciate') {
      if ($foundIndex === NULL) {
        openserver_json(['error' => 'Recognition not found'], 404);
      }

      $item = $items[$foundIndex];
      $likedBy = recognition_normalize_liked_by($item['liked_by'] ?? []);
      $alreadyLiked = recognition_has_user_liked($likedBy, $account);
      $userTokens = recognition_user_tokens($account);
      $remainingLikedBy = array_values(array_filter($likedBy, static function ($entry) use ($userTokens) {
        return !in_array(strtolower(trim((string) $entry)), $userTokens, TRUE);
      }));

      $currentLikes = max(0, (int) ($item['likes'] ?? count($likedBy)));
      $shouldLike = $action === 'appreciate'
        ? TRUE
        : ($action === 'unappreciate' ? FALSE : !$alreadyLiked);

      if ($shouldLike && !$alreadyLiked) {
        $uid = (int) $account->id();
        $canonical = $uid > 0 ? ('uid:' . $uid) : strtolower(trim((string) $account->getAccountName()));
        if ($canonical !== '') {
          $remainingLikedBy[] = $canonical;
        }
        $nextLikes = max($currentLikes + 1, count($remainingLikedBy));
      } elseif (!$shouldLike && $alreadyLiked) {
        $nextLikes = max(count($remainingLikedBy), $currentLikes - 1);
      } else {
        $nextLikes = $currentLikes;
        $remainingLikedBy = $likedBy;
      }

      $item['liked_by'] = array_values(array_unique($remainingLikedBy));
      $item['likes'] = $nextLikes;
      $items[$foundIndex] = $item;
      $state->set($STATE_KEY, $items);

      openserver_json([
        'status' => 'success',
        'appreciated' => $shouldLike,
        'data' => recognition_serialize_item($item, $account),
      ]);
    }

    if ($foundIndex !== NULL) {
      $existing = $items[$foundIndex];
      $merged = array_merge($existing, $rec, [
        'id' => $rid,
        'likes' => $existing['likes'] ?? ($rec['likes'] ?? 0),
        'liked_by' => recognition_normalize_liked_by($existing['liked_by'] ?? ($rec['liked_by'] ?? [])),
      ]);
      $items[$foundIndex] = $merged;
      $rec = $merged;
    } else {
      $rec['id'] = $rid;
      $rec['liked_by'] = recognition_normalize_liked_by($rec['liked_by'] ?? []);
      $rec['likes'] = max(0, (int) ($rec['likes'] ?? count($rec['liked_by'])));
      $items[] = $rec;
    }

    $state->set($STATE_KEY, $items);
    openserver_json(['status' => 'success', 'data' => recognition_serialize_item($rec, $account)]);
  }

  if ($method === 'DELETE') {
    $rid = $id ?: ($rec['id'] ?? NULL);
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
