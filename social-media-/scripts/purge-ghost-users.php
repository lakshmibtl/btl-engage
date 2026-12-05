<?php
/**
 * CLI: keep only admin; purge leftover users + ghost UI debris.
 *
 * Usage:
 *   cd /opt/btl-social-media/open_social
 *   php ../social-media-/scripts/purge-ghost-users.php --confirm
 */

$confirm = in_array('--confirm', $argv ?? [], TRUE);
if (!$confirm) {
  fwrite(STDERR, "Refusing to run without --confirm. Keeps only admin (uid=1).\n");
  exit(1);
}

require_once __DIR__ . '/../../open_social/openserver_bootstrap.php';

$kernel = openserver_boot();
$storage = \Drupal::entityTypeManager()->getStorage('user');
$db = \Drupal::database();

echo "=== Step 1: delete users uid > 1 ===\n";
$uids = $storage->getQuery()
  ->condition('uid', 1, '>')
  ->accessCheck(FALSE)
  ->sort('uid', 'ASC')
  ->execute();

$deleted = 0;
$failed = 0;
foreach ($uids as $uid) {
  $user = $storage->load($uid);
  if (!$user) {
    continue;
  }
  $name = $user->getAccountName();
  try {
    $user->delete();
    $deleted++;
    echo "Deleted uid={$uid} name={$name}\n";
  }
  catch (\Throwable $e) {
    $failed++;
    fwrite(STDERR, "FAILED uid={$uid} name={$name}: {$e->getMessage()}\n");
  }
}
echo "Users deleted={$deleted} failed={$failed}\n";

echo "\n=== Step 2: purge ghost debris ===\n";

$jsonapi = 0;
if ($db->schema()->tableExists('cache_jsonapi_normalizations')) {
  $jsonapi = $db->delete('cache_jsonapi_normalizations')
    ->condition('cid', 'user--user:%', 'LIKE')
    ->execute();
  echo "Deleted cache_jsonapi_normalizations user--user:* rows={$jsonapi}\n";
}

$aq = 0;
if ($db->schema()->tableExists('advancedqueue')) {
  // Clear queued email jobs left for deleted users/activities.
  $aq = $db->truncate('advancedqueue')->execute();
  echo "Truncated advancedqueue\n";
}

foreach (['user_email_send', 'user_activity_send'] as $table) {
  if (!$db->schema()->tableExists($table)) {
    continue;
  }
  // Structured delete for portable row counts.
  $valid_uids = $db->select('users', 'u')->fields('u', ['uid']);
  $orphan = $db->delete($table)
    ->condition('uid', $valid_uids, 'NOT IN')
    ->execute();
  echo "Deleted orphan rows from {$table}={$orphan}\n";
}

try {
  drupal_flush_all_caches();
  echo "Flushed all Drupal caches\n";
}
catch (\Throwable $e) {
  fwrite(STDERR, "Cache flush warning: {$e->getMessage()}\n");
}

echo "\n=== Step 3: verify ===\n";
$remaining = $storage->getQuery()
  ->condition('uid', 0, '>')
  ->accessCheck(FALSE)
  ->execute();
$names = [];
foreach ($storage->loadMultiple($remaining) as $u) {
  $names[] = $u->id() . ':' . $u->getAccountName();
}
echo 'Remaining users (uid>0): ' . (empty($names) ? '(none)' : implode(', ', $names)) . "\n";

$only_admin = count($names) === 1 && preg_match('/^1:admin$/', $names[0]);
exit(($only_admin && $failed === 0) ? 0 : 1);
