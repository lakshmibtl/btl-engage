<?php

/**
 * Per-user notification and post interaction prefs.
 *
 * GET              — current user's prefs
 * GET ?all=1       — map keyed by lowercase username (for feed gating)
 * POST { allow_comments, allow_likes, email_mentions, email_group_invites, email_messages }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$COLLECTION = 'prefs';
$STATE_KEY = 'openserver_user_prefs_v1';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$store = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($store)) {
  $store = ['by_uid' => [], 'by_name' => []];
}
if (!isset($store['by_uid']) || !is_array($store['by_uid'])) {
  $store['by_uid'] = [];
}
if (!isset($store['by_name']) || !is_array($store['by_name'])) {
  $store['by_name'] = [];
}

$defaults = openserver_user_prefs_defaults();

try {
  $account = \Drupal::currentUser();
  $uid = (int) $account->id();
  $username = $account->isAuthenticated() ? (string) $account->getAccountName() : '';

  if ($method === 'GET') {
    if (!empty($_GET['all'])) {
      $byName = [];
      foreach ($store['by_name'] as $name => $prefs) {
        $byName[strtolower((string) $name)] = array_merge(
          $defaults,
          is_array($prefs) ? array_intersect_key($prefs, $defaults) : []
        );
      }
      openserver_json(['data' => $byName]);
    }
    openserver_json(['data' => openserver_user_prefs_get($uid, $username)]);
  }

  if ($method === 'POST') {
    if ($uid <= 0) {
      openserver_json(['error' => 'Not logged in'], 401);
    }
    $input = openserver_json_input();
    $payload = $input['data'] ?? $input;
    if (!is_array($payload)) {
      $payload = [];
    }
    $existing = openserver_user_prefs_get($uid, $username);
    $boolField = static function ($key) use ($payload, $existing, $defaults) {
      if (array_key_exists($key, $payload)) {
        return (bool) $payload[$key];
      }
      if (array_key_exists($key, $existing)) {
        return (bool) $existing[$key];
      }
      return (bool) $defaults[$key];
    };
    $prefs = [
      'allow_comments' => $boolField('allow_comments'),
      'allow_likes' => $boolField('allow_likes'),
      'email_mentions' => $boolField('email_mentions'),
      'email_group_invites' => $boolField('email_group_invites'),
      'email_messages' => $boolField('email_messages'),
      'username' => $username,
      'uid' => $uid,
    ];
    $store['by_uid'][(string) $uid] = $prefs;
    if ($username !== '') {
      $store['by_name'][strtolower($username)] = $prefs;
    }
    openserver_kv_set($COLLECTION, $STATE_KEY, $store);
    openserver_json(['status' => 'success', 'data' => array_intersect_key($prefs, $defaults)]);
  }

  openserver_json(['error' => 'Unsupported method'], 405);
}
catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage(), 'data' => $defaults], 500);
}
