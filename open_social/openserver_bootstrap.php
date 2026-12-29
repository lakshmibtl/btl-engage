<?php

use Drupal\Core\DrupalKernel;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Reflect Origin for Engage frontends on private/LAN hosts (ports 8889/3000/8890).
 */
function openserver_cors_origin_allowed($origin) {
  if (!$origin || !is_string($origin)) {
    return FALSE;
  }
  $allowed = [
    'http://172.30.0.190:8889',
    'http://localhost:8889',
    'http://127.0.0.1:8889',
    'http://172.30.0.190:3000',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://172.30.0.190:8890',
  ];
  if (in_array($origin, $allowed, TRUE)) {
    return TRUE;
  }
  // localhost / 127.0.0.1 / private + common LAN 172.* / 10.* / 192.168.* on Engage ports
  if (preg_match(
    '#^https?://('
      . 'localhost'
      . '|127\.0\.0\.1'
      . '|10(?:\.\d{1,3}){3}'
      . '|192\.168(?:\.\d{1,3}){2}'
      . '|172(?:\.\d{1,3}){3}'
      . '):(8889|3000|8890)$#i',
    $origin
  )) {
    return TRUE;
  }
  return FALSE;
}

function openserver_cors($methods = 'GET, POST, PATCH, DELETE, OPTIONS') {
  $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
  if (openserver_cors_origin_allowed($origin)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Credentials: true');
  }
  header('Vary: Origin');
  header('Access-Control-Allow-Methods: ' . $methods);
  header('Access-Control-Allow-Headers: Content-Type, Accept, Authorization, X-CSRF-Token, X-Logged-In-User');
  if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
  }
}

/**
 * Client IP for flood control and trusted-LAN checks.
 */
function openserver_client_ip() {
  $ip = trim((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
  if ($ip === '') {
    return '127.0.0.1';
  }
  return $ip;
}

/**
 * Office/private LAN IPs where login flood locks are bypassed via login_proxy.
 */
function openserver_is_trusted_lan_ip($ip) {
  if (!$ip || !is_string($ip)) {
    return FALSE;
  }
  if ($ip === '127.0.0.1' || strcasecmp($ip, '::1') === 0) {
    return TRUE;
  }
  return (bool) preg_match(
    '#^(?:'
      . '10(?:\.\d{1,3}){3}'
      . '|192\.168(?:\.\d{1,3}){2}'
      . '|172(?:\.\d{1,3}){3}'
      . ')$#',
    $ip
  );
}

/**
 * Clear Drupal login flood entries for a username and client IP.
 */
function openserver_clear_login_flood($username, $clientIp) {
  try {
    if (!class_exists(\Drupal::class, FALSE) || !\Drupal::hasContainer()) {
      return;
    }
    $db = \Drupal::database();

    $db->delete('flood')
      ->condition('event', 'user.failed_login_ip')
      ->condition('identifier', $clientIp)
      ->execute();

    $uid = NULL;
    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $accounts = $storage->loadByProperties(['name' => $username, 'status' => 1]);
    $account = reset($accounts);
    if ($account) {
      $uid = (string) $account->id();
    }

    $events = ['user.http_login', 'user.failed_login_user'];
    foreach ($events as $event) {
      $db->delete('flood')
        ->condition('event', $event)
        ->condition('identifier', $clientIp)
        ->execute();
      if ($uid) {
        $flood_config = \Drupal::config('user.flood');
        if ($flood_config->get('uid_only')) {
          $db->delete('flood')
            ->condition('event', $event)
            ->condition('identifier', $uid)
            ->execute();
        }
        else {
          $db->delete('flood')
            ->condition('event', $event)
            ->condition('identifier', $uid . '-' . $clientIp)
            ->execute();
          $db->delete('flood')
            ->condition('event', $event)
            ->condition('identifier', $db->escapeLike($uid . '-') . '%', 'LIKE')
            ->execute();
        }
      }
    }
  }
  catch (\Throwable $e) {
    \Drupal::logger('openserver_login_proxy')
      ->warning('Could not clear login flood: @message', ['@message' => $e->getMessage()]);
  }
}

function openserver_boot() {
  $autoloader = require_once __DIR__ . '/autoload.php';
  $request = Request::createFromGlobals();
  $kernel = DrupalKernel::createFromRequest($request, $autoloader, 'prod');
  $kernel->boot();
  $kernel->preHandle($request);
  try {
    $session = \Drupal::service('session');
    if (!$session->isStarted()) {
      $session->start();
    }
    $request->setSession($session);
    $account = \Drupal::service('authentication')->authenticate($request);
    if ($account) {
      \Drupal::currentUser()->setAccount($account);
    }
  }
  catch (\Throwable $e) {
    // Leave the request anonymous if session cookies cannot be applied.
  }
  return $kernel;
}

function openserver_uuid() {
  return sprintf(
    '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
    mt_rand(0, 0xffff),
    mt_rand(0, 0xffff),
    mt_rand(0, 0xffff),
    mt_rand(0, 0x0fff) | 0x4000,
    mt_rand(0, 0x3fff) | 0x8000,
    mt_rand(0, 0xffff),
    mt_rand(0, 0xffff),
    mt_rand(0, 0xffff)
  );
}

function openserver_path_id($script) {
  $path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
  if (preg_match('#' . preg_quote($script, '#') . '/([a-zA-Z0-9._\-]+)#', $path, $m)) {
    return $m[1];
  }
  return $_GET['id'] ?? null;
}

function openserver_json_input() {
  $raw = file_get_contents('php://input');
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function openserver_forward_response(Response $response) {
  http_response_code($response->getStatusCode());
  foreach ($response->headers->allPreserveCaseWithoutCookies() as $name => $values) {
    if (strtolower($name) === 'content-length') {
      continue;
    }
    foreach ($values as $value) {
      header($name . ': ' . $value, FALSE);
    }
  }
  foreach ($response->headers->getCookies() as $cookie) {
    header('Set-Cookie: ' . $cookie, FALSE);
  }
  echo $response->getContent();
  exit;
}

function openserver_json($payload, $code = 200) {
  try {
    $session = \Drupal::service('session');
    if ($session->isStarted()) {
      $session->save();
    }
  }
  catch (\Throwable $e) {
    // Session may be unavailable for anonymous read-only proxies.
  }
  http_response_code($code);
  header('Content-Type: application/json');
  echo json_encode($payload);
  exit;
}

/**
 * Public base URL for this request (never 127.0.0.1 for browser clients).
 */
function openserver_public_base_url() {
  $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
  $scheme = $https ? 'https' : 'http';
  $host = $_SERVER['HTTP_X_FORWARDED_HOST']
    ?? $_SERVER['HTTP_HOST']
    ?? '172.30.0.190:8890';
  // Prefer Origin host when request was looped via localhost internally.
  $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
  if ($origin && preg_match('#^https?://([^/]+)#', $origin, $m)) {
    $origin_host = $m[1];
    if (!preg_match('/^(127\.0\.0\.1|localhost)(:|$)/i', $origin_host)) {
      // Keep API port from current host when Origin is the frontend (:8889).
      if (preg_match('/:8889$/', $origin_host) && preg_match('/:(\d+)$/', (string) $host, $pm)) {
        $origin_host = preg_replace('/:\d+$/', ':' . $pm[1], $origin_host);
      } elseif (preg_match('/:8889$/', $origin_host)) {
        $origin_host = preg_replace('/:\d+$/', ':8890', $origin_host);
      }
      $host = $origin_host;
    }
  }
  if (preg_match('/^(127\.0\.0\.1|localhost)(:|$)/i', (string) $host)) {
    $host = '172.30.0.190:8890';
  }
  return $scheme . '://' . $host;
}

/**
 * Rewrite absolute file URLs so browsers on the LAN can load them.
 */
function openserver_public_file_url($url) {
  if (!$url) {
    return NULL;
  }
  $url = (string) $url;
  if (str_starts_with($url, 'data:') || str_starts_with($url, 'blob:')) {
    return $url;
  }
  $base = rtrim(openserver_public_base_url(), '/');
  if (preg_match('#^https?://(127\.0\.0\.1|localhost)(:\d+)?(/.*)?$#i', $url, $m)) {
    return $base . ($m[3] ?? '/');
  }
  if (str_starts_with($url, '/')) {
    return $base . $url;
  }
  return $url;
}

/**
 * Resolve profile avatar file entity for a user id.
 */
function openserver_resolve_profile_avatar_file($uid) {
  if (!$uid) {
    return NULL;
  }
  try {
    $profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
    $pids = $profile_storage->getQuery()
      ->condition('uid', $uid)
      ->condition('type', 'profile')
      ->accessCheck(FALSE)
      ->execute();
    if (empty($pids)) {
      return NULL;
    }
    $profile = $profile_storage->load(reset($pids));
    if (!$profile) {
      return NULL;
    }
    foreach (['field_user_avatar', 'field_profile_image'] as $field_name) {
      if (!$profile->hasField($field_name) || $profile->get($field_name)->isEmpty()) {
        continue;
      }
      $entity = $profile->get($field_name)->entity;
      if (!$entity) {
        continue;
      }
      if ($entity->hasField('field_media_image') && !$entity->get('field_media_image')->isEmpty()) {
        $file = $entity->get('field_media_image')->entity;
        if ($file instanceof \Drupal\file\FileInterface) {
          return $file;
        }
      }
      if ($entity instanceof \Drupal\file\FileInterface) {
        return $entity;
      }
    }
  } catch (\Throwable $e) {
    return NULL;
  }
  return NULL;
}

/**
 * Avatar URL that always points at avatar_proxy.php on the public API host.
 */
function openserver_avatar_proxy_url($uid, $bust = TRUE) {
  if (!$uid) {
    return NULL;
  }
  $file = openserver_resolve_profile_avatar_file($uid);
  if (!$file) {
    return NULL;
  }
  $qs = 'uid=' . (int) $uid;
  if ($bust) {
    $qs .= '&v=' . (int) $file->getChangedTime();
  }
  return rtrim(openserver_public_base_url(), '/') . '/avatar_proxy.php?' . $qs;
}

/**
 * Ensure a durable key/value table exists for OpenServer feature data.
 * Prefer this over Drupal state for app data that must survive cache clears.
 */
function openserver_kv_ensure_table($table) {
  $schema = \Drupal::database()->schema();
  if ($schema->tableExists($table)) {
    return;
  }
  $schema->createTable($table, [
    'description' => 'OpenServer durable KV store',
    'fields' => [
      'collection' => [
        'type' => 'varchar',
        'length' => 128,
        'not null' => TRUE,
        'default' => '',
      ],
      'name' => [
        'type' => 'varchar',
        'length' => 255,
        'not null' => TRUE,
        'default' => '',
      ],
      'value' => [
        'type' => 'blob',
        'size' => 'big',
        'not null' => FALSE,
      ],
      'updated' => [
        'type' => 'int',
        'not null' => TRUE,
        'default' => 0,
      ],
    ],
    'primary key' => ['collection', 'name'],
  ]);
}

function openserver_kv_get($collection, $name, $default = []) {
  openserver_kv_ensure_table('openserver_kv');
  $row = \Drupal::database()->select('openserver_kv', 'k')
    ->fields('k', ['value'])
    ->condition('collection', $collection)
    ->condition('name', $name)
    ->execute()
    ->fetchField();
  if ($row === FALSE || $row === NULL || $row === '') {
    // Migrate once from Drupal state if present.
    $state_val = \Drupal::state()->get($name, NULL);
    if ($state_val !== NULL) {
      openserver_kv_set($collection, $name, $state_val);
      return $state_val;
    }
    return $default;
  }
  $decoded = @unserialize($row);
  return $decoded === FALSE && $row !== serialize(FALSE) ? $default : $decoded;
}

function openserver_kv_set($collection, $name, $value) {
  openserver_kv_ensure_table('openserver_kv');
  $serialized = serialize($value);
  \Drupal::database()->merge('openserver_kv')
    ->keys(['collection' => $collection, 'name' => $name])
    ->fields([
      'value' => $serialized,
      'updated' => time(),
    ])
    ->execute();
}

/**
 * Acquire a short lock around openserver_inbox_v1 read-modify-write.
 */
function openserver_inbox_lock_acquire($timeout = 5.0) {
  $lock = \Drupal::lock();
  $waited = 0.0;
  while (!$lock->acquire('openserver_inbox_v1', $timeout)) {
    $waited += 0.05;
    if ($waited >= $timeout) {
      return FALSE;
    }
    usleep(50000);
  }
  return TRUE;
}

function openserver_inbox_lock_release() {
  \Drupal::lock()->release('openserver_inbox_v1');
}

/**
 * Default notification / interaction prefs for a user.
 */
function openserver_user_prefs_defaults() {
  return [
    'allow_comments' => TRUE,
    'allow_likes' => TRUE,
    'email_mentions' => TRUE,
    'email_group_invites' => TRUE,
    'email_messages' => TRUE,
  ];
}

/**
 * Load merged prefs for a user from KV storage.
 */
function openserver_user_prefs_get($uid, $username = '') {
  $defaults = openserver_user_prefs_defaults();
  $store = openserver_kv_get('prefs', 'openserver_user_prefs_v1', []);
  if (!is_array($store)) {
    return $defaults;
  }
  $by_uid = $store['by_uid'] ?? [];
  $by_name = $store['by_name'] ?? [];
  $prefs = $defaults;
  if ($uid > 0 && isset($by_uid[(string) $uid]) && is_array($by_uid[(string) $uid])) {
    $prefs = array_merge($prefs, $by_uid[(string) $uid]);
  }
  elseif ($username !== '' && isset($by_name[strtolower($username)]) && is_array($by_name[strtolower($username)])) {
    $prefs = array_merge($prefs, $by_name[strtolower($username)]);
  }
  return array_merge($defaults, array_intersect_key($prefs, $defaults));
}

/**
 * Whether a notification type is allowed for a recipient's prefs.
 */
function openserver_user_pref_allows_notification($type, array $prefs) {
  $type = strtolower(trim((string) $type));
  if ($type === '') {
    return TRUE;
  }
  if (strpos($type, 'mention') !== FALSE) {
    return !empty($prefs['email_mentions']);
  }
  if (
    strpos($type, 'group') !== FALSE
    || strpos($type, 'invitation') !== FALSE
    || strpos($type, 'invite') !== FALSE
    || strpos($type, 'community') !== FALSE
  ) {
    return !empty($prefs['email_group_invites']);
  }
  if (strpos($type, 'message') !== FALSE) {
    return !empty($prefs['email_messages']);
  }
  return TRUE;
}

/**
 * In-app notification for a recipient (private messages, recognitions, etc.).
 */
function openserver_notify_user($recipient_uid, $recipient_name, $text, $type = 'private_message', array $meta = []) {
  $prefs = openserver_user_prefs_get((int) $recipient_uid, (string) $recipient_name);
  if (!openserver_user_pref_allows_notification($type, $prefs)) {
    return NULL;
  }
  $locked = openserver_inbox_lock_acquire();
  try {
    $items = openserver_kv_get('notifications', 'openserver_inbox_v1', []);
    if (!is_array($items)) {
      $items = [];
    }
    $item = [
      'id' => 'notif-' . uniqid('', TRUE),
      'recipient_uid' => (int) $recipient_uid,
      'recipient_name' => (string) $recipient_name,
      'text' => (string) $text,
      'type' => (string) $type,
      'created' => date(DATE_ATOM),
      'unread' => TRUE,
    ];
    if (!empty($meta)) {
      $item['meta'] = $meta;
    }
    array_unshift($items, $item);
    $items = array_slice($items, 0, 500);
    openserver_kv_set('notifications', 'openserver_inbox_v1', $items);
    return $item;
  }
  finally {
    if ($locked) {
      openserver_inbox_lock_release();
    }
  }
}

/**
 * Update or remove pending follow_request notifications in openserver_inbox_v1.
 */
function openserver_update_follow_request_notification($follower_uid, $follower_uuid, $target_uid, $target_uuid, $resolution, $new_text = NULL, array $extra_meta = []) {
  $locked = openserver_inbox_lock_acquire();
  try {
    $items = openserver_kv_get('notifications', 'openserver_inbox_v1', []);
    if (!is_array($items)) {
      return FALSE;
    }
    $updated = [];
    $changed = FALSE;
    $fUid = (int) $follower_uid;
    $tUid = (int) $target_uid;
    $fUuid = strtolower(trim((string) $follower_uuid));
    $tUuid = strtolower(trim((string) $target_uuid));
    foreach ($items as $item) {
      if (!is_array($item)) {
        continue;
      }
      $isFollowReq = ($item['type'] ?? '') === 'follow_request' && empty($item['resolved']);
      if ($isFollowReq) {
        $meta = is_array($item['meta'] ?? NULL) ? $item['meta'] : [];
        $itemRecipUid = (int) ($item['recipient_uid'] ?? 0);
        $metaTargetUuid = strtolower(trim((string) ($meta['target_uuid'] ?? '')));
        $metaFollowerUid = (int) ($meta['follower_uid'] ?? 0);
        $metaFollowerUuid = strtolower(trim((string) ($meta['follower_uuid'] ?? '')));
        $matchesTarget = ($tUid > 0 && $itemRecipUid === $tUid) || ($tUuid !== '' && $metaTargetUuid === $tUuid);
        $matchesFollower = ($fUid > 0 && $metaFollowerUid === $fUid) || ($fUuid !== '' && $metaFollowerUuid === $fUuid);
        if ($matchesTarget && $matchesFollower) {
          $changed = TRUE;
          if ($resolution === 'cancelled') {
            continue;
          }
          $item['resolved'] = (string) $resolution;
          $item['unread'] = FALSE;
          $item['meta']['status'] = (string) $resolution;
          if (!empty($extra_meta)) {
            $item['meta'] = array_merge($item['meta'], $extra_meta);
          }
          if ($new_text !== NULL && $new_text !== '') {
            $item['text'] = (string) $new_text;
          }
        }
      }
      $updated[] = $item;
    }
    if ($changed) {
      openserver_kv_set('notifications', 'openserver_inbox_v1', $updated);
    }
    return $changed;
  }
  finally {
    if ($locked) {
      openserver_inbox_lock_release();
    }
  }
}

/**
 * Sync reverse follow status on accepted follow_request notifications.
 */
function openserver_update_follow_request_reverse_status($recipient_uid, $actor_uid, $actor_uuid, $reverse_status) {
  $locked = openserver_inbox_lock_acquire();
  try {
    $items = openserver_kv_get('notifications', 'openserver_inbox_v1', []);
    if (!is_array($items)) {
      return FALSE;
    }
    $changed = FALSE;
    $rUid = (int) $recipient_uid;
    $aUid = (int) $actor_uid;
    $aUuid = strtolower(trim((string) $actor_uuid));
    foreach ($items as &$item) {
      if (!is_array($item) || ($item['type'] ?? '') !== 'follow_request') {
        continue;
      }
      if (($item['resolved'] ?? '') !== 'accepted') {
        continue;
      }
      if ($rUid > 0 && (int) ($item['recipient_uid'] ?? 0) !== $rUid) {
        continue;
      }
      $meta = is_array($item['meta'] ?? NULL) ? $item['meta'] : [];
      $metaFollowerUid = (int) ($meta['follower_uid'] ?? 0);
      $metaFollowerUuid = strtolower(trim((string) ($meta['follower_uuid'] ?? '')));
      if (($aUid > 0 && $metaFollowerUid === $aUid) || ($aUuid !== '' && $metaFollowerUuid === $aUuid)) {
        $item['meta']['reverse_status'] = (string) $reverse_status;
        $changed = TRUE;
      }
    }
    unset($item);
    if ($changed) {
      openserver_kv_set('notifications', 'openserver_inbox_v1', $items);
    }
    return $changed;
  }
  finally {
    if ($locked) {
      openserver_inbox_lock_release();
    }
  }
}

function openserver_can_create_community($account = NULL) {
  if (!$account) {
    $account = \Drupal::currentUser();
  }
  if (!$account || !$account->isAuthenticated()) {
    return FALSE;
  }
  if (strtolower((string) $account->getAccountName()) === 'admin') {
    return TRUE;
  }
  $roles = $account->getRoles();
  foreach (['administrator', 'sitemanager', 'contentmanager'] as $role) {
    if (in_array($role, $roles, TRUE)) {
      return TRUE;
    }
  }
  return FALSE;
}

/**
 * Ensure post.photo has a video file field so JSON:API can accept uploads.
 *
 * @return bool
 *   TRUE when the field exists (created or already present).
 */
function openserver_ensure_post_video_field() {
  try {
    if (!class_exists('\Drupal\field\Entity\FieldStorageConfig')
      || !class_exists('\Drupal\field\Entity\FieldConfig')) {
      return FALSE;
    }

    $storage = \Drupal\field\Entity\FieldStorageConfig::loadByName('post', 'field_post_video');
    if (!$storage) {
      $storage = \Drupal\field\Entity\FieldStorageConfig::create([
        'field_name' => 'field_post_video',
        'entity_type' => 'post',
        'type' => 'file',
        'settings' => [
          'uri_scheme' => 'secret',
          'target_type' => 'file',
          'display_field' => FALSE,
          'display_default' => FALSE,
        ],
        'cardinality' => -1,
        'translatable' => TRUE,
      ]);
      $storage->save();
    }

    $field = \Drupal\field\Entity\FieldConfig::loadByName('post', 'photo', 'field_post_video');
    if (!$field) {
      $field = \Drupal\field\Entity\FieldConfig::create([
        'field_name' => 'field_post_video',
        'entity_type' => 'post',
        'bundle' => 'photo',
        'label' => 'Video',
        'required' => FALSE,
        'translatable' => FALSE,
        'settings' => [
          'file_directory' => 'post/video',
          'file_extensions' => 'mp4 webm mov',
          'max_filesize' => '50 MB',
          'description_field' => FALSE,
          'handler' => 'default:file',
          'handler_settings' => [],
        ],
      ]);
      $field->save();
    }

    // Expose on default form display so the field is fully active.
    $form_display = \Drupal::entityTypeManager()
      ->getStorage('entity_form_display')
      ->load('post.photo.default');
    if ($form_display && !$form_display->getComponent('field_post_video')) {
      $form_display->setComponent('field_post_video', [
        'type' => 'file_generic',
        'weight' => 5,
        'settings' => [
          'progress_indicator' => 'throbber',
        ],
      ])->save();
    }

    return TRUE;
  }
  catch (\Throwable $e) {
    \Drupal::logger('openserver')->error(
      'ensure_post_video_field failed: @message',
      ['@message' => $e->getMessage()]
    );
    return FALSE;
  }
}

/**
 * Validate password complexity: 8+ chars, uppercase, lowercase, number, symbol.
 */
function openserver_validate_password_strength($password) {
  $pass = (string) $password;
  $len = function_exists('mb_strlen') ? mb_strlen($pass) : strlen($pass);
  $hasUpper = preg_match('/[A-Z]/', $pass) === 1;
  $hasLower = preg_match('/[a-z]/', $pass) === 1;
  $hasNumber = preg_match('/[0-9]/', $pass) === 1;
  $hasSymbol = preg_match('/[^A-Za-z0-9]/', $pass) === 1;

  if ($len >= 8 && $hasUpper && $hasLower && $hasNumber && $hasSymbol) {
    return [TRUE, NULL];
  }

  return [
    FALSE,
    'Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.',
  ];
}

/**
 * Find any existing user row (uid > 0) matching username or email case-insensitively.
 */
function openserver_find_user_conflict($field, $value, $excludeUid = 0) {
  $needle = trim((string) $value);
  if ($needle === '') {
    return NULL;
  }
  $col = $field === 'mail' ? 'mail' : 'name';
  try {
    $db = \Drupal::database();
    $query = $db->select('users_field_data', 'u')
      ->fields('u', ['uid', 'name', 'mail'])
      ->condition('u.uid', 0, '>');
    if ((int) $excludeUid > 0) {
      $query->condition('u.uid', (int) $excludeUid, '<>');
    }
    $query->where('LOWER(u.' . $col . ') = LOWER(:val)', [':val' => $needle]);
    $row = $query->range(0, 1)->execute()->fetchAssoc();
    if ($row) {
      return $row;
    }
  }
  catch (\Throwable $e) {
    // Fall back to entity scan below if raw query is unavailable.
  }

  $lower = function_exists('mb_strtolower') ? mb_strtolower($needle) : strtolower($needle);
  $storage = \Drupal::entityTypeManager()->getStorage('user');
  $uids = $storage->getQuery()
    ->accessCheck(FALSE)
    ->condition('uid', 0, '>')
    ->execute();
  if (!empty($uids)) {
    foreach ($storage->loadMultiple($uids) as $candidate) {
      if ((int) $excludeUid > 0 && (int) $candidate->id() === (int) $excludeUid) {
        continue;
      }
      $candidateVal = $col === 'mail'
        ? (string) $candidate->getEmail()
        : (string) $candidate->getAccountName();
      $candidateLower = function_exists('mb_strtolower')
        ? mb_strtolower(trim($candidateVal))
        : strtolower(trim($candidateVal));
      if ($candidateLower !== '' && $candidateLower === $lower) {
        return [
          'uid' => (int) $candidate->id(),
          'name' => (string) $candidate->getAccountName(),
          'mail' => (string) $candidate->getEmail(),
        ];
      }
    }
  }
  return NULL;
}

/**
 * Build full authenticated user payload shared by current_user_proxy and login_proxy.
 */
function openserver_user_session_payload($account, $user = NULL) {
  $uid = (int) $account->id();
  if (!$user && $uid > 0) {
    $user = \Drupal\user\Entity\User::load($uid);
  }
  $profile = NULL;
  if ($uid > 0) {
    try {
      $profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
      $profile_ids = $profile_storage->getQuery()
        ->condition('uid', $uid)
        ->condition('type', 'profile')
        ->accessCheck(FALSE)
        ->range(0, 1)
        ->execute();
      if (!empty($profile_ids)) {
        $profile = $profile_storage->load(reset($profile_ids));
      }
    }
    catch (\Throwable $e) {
      // Ignore profile load errors during login/session read.
    }
  }

  $avatar = openserver_avatar_proxy_url($uid);
  if (!$avatar && $uid > 0) {
    $file = openserver_resolve_profile_avatar_file($uid);
    if ($file) {
      $avatar = openserver_public_file_url(
        \Drupal::service('file_url_generator')->generateAbsoluteString($file->getFileUri())
      );
    }
  }

  return [
    'authenticated' => TRUE,
    'uid' => $uid,
    'name' => $account->getAccountName(),
    'display_name' => $profile && $profile->hasField('field_display_name') ? $profile->get('field_display_name')->value : $account->getDisplayName(),
    'roles' => array_values($account->getRoles()),
    'uuid' => $user ? $user->uuid() : NULL,
    'avatar' => $avatar,
    'department' => $profile && $profile->hasField('field_department') ? $profile->get('field_department')->value : NULL,
    'location' => $profile && $profile->hasField('field_location') ? $profile->get('field_location')->value : NULL,
    'bio' => $profile && $profile->hasField('field_bio') ? $profile->get('field_bio')->value : NULL,
  ];
}

