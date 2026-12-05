<?php
/**
 * CLI: keep only admin (uid 1); wipe all other users and social content.
 *
 * Usage:
 *   cd /opt/btl-social-media/open_social
 *   php ../social-media-/scripts/wipe-all-except-admin.php --confirm
 */

$confirm = in_array('--confirm', $argv ?? [], TRUE);
if (!$confirm) {
  fwrite(STDERR, "Refusing to run without --confirm.\n");
  fwrite(STDERR, "This keeps only admin (uid=1) and deletes all other users + social content.\n");
  exit(1);
}

require_once __DIR__ . '/../../open_social/openserver_bootstrap.php';

$kernel = openserver_boot();
$etm = \Drupal::entityTypeManager();
$db = \Drupal::database();
$state = \Drupal::state();

$summary = [
  'users_deleted' => 0,
  'users_failed' => 0,
  'entities_deleted' => [],
  'kv_cleared' => [],
  'state_cleared' => [],
  'tables_truncated' => [],
];

function wipe_echo($msg) {
  echo $msg . "\n";
}

function wipe_delete_all_of_type($entity_type_id, array $conditions = []) {
  global $etm, $summary;
  if (!$etm->hasDefinition($entity_type_id)) {
    wipe_echo("SKIP entity type missing: {$entity_type_id}");
    return 0;
  }
  $storage = $etm->getStorage($entity_type_id);
  $query = $storage->getQuery()->accessCheck(FALSE);
  foreach ($conditions as $field => $value) {
    if (is_array($value) && isset($value['op'], $value['value'])) {
      $query->condition($field, $value['value'], $value['op']);
    }
    else {
      $query->condition($field, $value);
    }
  }
  $ids = $query->execute();
  $count = 0;
  $failed = 0;
  // Delete in chunks to avoid memory spikes.
  foreach (array_chunk(array_values($ids), 50) as $chunk) {
    $entities = $storage->loadMultiple($chunk);
    foreach ($entities as $entity) {
      try {
        $entity->delete();
        $count++;
      }
      catch (\Throwable $e) {
        $failed++;
        fwrite(STDERR, "FAILED {$entity_type_id} id={$entity->id()}: {$e->getMessage()}\n");
      }
    }
  }
  $key = $entity_type_id;
  if (!empty($conditions)) {
    $key .= ':' . json_encode($conditions);
  }
  $summary['entities_deleted'][$key] = ['deleted' => $count, 'failed' => $failed];
  wipe_echo("Deleted {$count} {$entity_type_id}" . ($failed ? " (failed={$failed})" : ''));
  return $count;
}

// ---------------------------------------------------------------------------
// 1. Delete non-admin users (cascades much owned content).
// ---------------------------------------------------------------------------
wipe_echo("=== Step 1: delete users uid > 1 ===");
$user_storage = $etm->getStorage('user');
$uids = $user_storage->getQuery()
  ->condition('uid', 1, '>')
  ->accessCheck(FALSE)
  ->sort('uid', 'ASC')
  ->execute();

foreach ($uids as $uid) {
  $user = $user_storage->load($uid);
  if (!$user) {
    continue;
  }
  $name = $user->getAccountName();
  try {
    $user->delete();
    $summary['users_deleted']++;
    wipe_echo("Deleted uid={$uid} name={$name}");
  }
  catch (\Throwable $e) {
    $summary['users_failed']++;
    fwrite(STDERR, "FAILED uid={$uid} name={$name}: {$e->getMessage()}\n");
  }
}
wipe_echo("Users deleted={$summary['users_deleted']} failed={$summary['users_failed']}");

// ---------------------------------------------------------------------------
// 2. Wipe remaining Drupal social entities (incl. admin-owned).
// ---------------------------------------------------------------------------
wipe_echo("\n=== Step 2: wipe remaining social entities ===");

wipe_delete_all_of_type('post');
wipe_delete_all_of_type('group');

// Events and topics (social content); leave system pages alone.
$node_types = ['event', 'topic'];
if ($etm->hasDefinition('node')) {
  $existing_types = array_keys($etm->getStorage('node_type')->loadMultiple());
  foreach ($node_types as $type) {
    if (in_array($type, $existing_types, TRUE)) {
      wipe_delete_all_of_type('node', ['type' => $type]);
    }
  }
}

wipe_delete_all_of_type('comment');

if ($etm->hasDefinition('private_message')) {
  wipe_delete_all_of_type('private_message');
}
if ($etm->hasDefinition('private_message_thread')) {
  wipe_delete_all_of_type('private_message_thread');
}
if ($etm->hasDefinition('activity')) {
  wipe_delete_all_of_type('activity');
}
if ($etm->hasDefinition('event_enrollment')) {
  wipe_delete_all_of_type('event_enrollment');
}
// Message templates used by activity stream (entity type "message").
if ($etm->hasDefinition('message')) {
  wipe_delete_all_of_type('message');
}
if ($etm->hasDefinition('vote')) {
  wipe_delete_all_of_type('vote');
}

// ---------------------------------------------------------------------------
// 3. Clear app KV / state / follows.
// ---------------------------------------------------------------------------
wipe_echo("\n=== Step 3: clear openserver_kv, state, follows ===");

$kv_pairs = [
  ['polls', 'openserver_polls_data_v1'],
  ['likes', 'openserver_likes_data_v1'],
  ['ideas', 'openserver_ideas_v1'],
  ['prefs', 'openserver_user_prefs_v1'],
  ['notifications', 'openserver_inbox_v1'],
  ['post_meta', 'openserver_post_visibility_v1'],
  ['events', 'openserver_events_overlay_v1'],
];

openserver_kv_ensure_table('openserver_kv');
foreach ($kv_pairs as [$collection, $name]) {
  openserver_kv_set($collection, $name, []);
  $db->delete('openserver_kv')
    ->condition('collection', $collection)
    ->condition('name', $name)
    ->execute();
  $summary['kv_cleared'][] = "{$collection}/{$name}";
  wipe_echo("Cleared KV {$collection}/{$name}");
}

$state_keys = [
  'openserver_recognitions_v1',
  'openserver_user_follows_v1',
  'openserver_user_follows_v2',
  'openserver_polls_data_v1',
  'openserver_likes_data_v1',
  'openserver_ideas_v1',
  'openserver_user_prefs_v1',
  'openserver_inbox_v1',
  'openserver_post_visibility_v1',
  'openserver_events_overlay_v1',
];
foreach ($state_keys as $key) {
  $state->delete($key);
  $summary['state_cleared'][] = $key;
  wipe_echo("Cleared state {$key}");
}

if ($db->schema()->tableExists('user_follows')) {
  $db->truncate('user_follows')->execute();
  $summary['tables_truncated'][] = 'user_follows';
  wipe_echo("Truncated user_follows");
}

// ---------------------------------------------------------------------------
// 4. Inline verify.
// ---------------------------------------------------------------------------
wipe_echo("\n=== Step 4: verify ===");
$remaining_users = $user_storage->getQuery()
  ->condition('uid', 0, '>')
  ->accessCheck(FALSE)
  ->execute();
$names = [];
foreach ($user_storage->loadMultiple($remaining_users) as $u) {
  $names[] = $u->id() . ':' . $u->getAccountName();
}
wipe_echo('Remaining users (uid>0): ' . (empty($names) ? '(none)' : implode(', ', $names)));

$counts = [];
foreach (['post', 'group', 'comment', 'activity', 'private_message', 'private_message_thread', 'event_enrollment'] as $type) {
  if (!$etm->hasDefinition($type)) {
    $counts[$type] = 'n/a';
    continue;
  }
  $counts[$type] = (int) $etm->getStorage($type)->getQuery()->accessCheck(FALSE)->count()->execute();
}
if ($etm->hasDefinition('node')) {
  $counts['node:event'] = (int) $etm->getStorage('node')->getQuery()
    ->condition('type', 'event')
    ->accessCheck(FALSE)
    ->count()
    ->execute();
}
foreach ($counts as $k => $v) {
  wipe_echo("Count {$k}={$v}");
}

wipe_echo("\nSummary JSON:");
echo json_encode($summary, JSON_PRETTY_PRINT) . "\n";

$ok = ($summary['users_failed'] === 0)
  && count($remaining_users) === 1
  && isset($remaining_users[1] ) || (count($names) === 1 && str_contains($names[0] ?? '', ':admin'));

// Strict check: exactly one remaining user and it is admin.
$only_admin = count($names) === 1 && preg_match('/^1:admin$/', $names[0]);
exit($only_admin && $summary['users_failed'] === 0 ? 0 : 1);
