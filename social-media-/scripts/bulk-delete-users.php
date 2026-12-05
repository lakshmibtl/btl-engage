<?php
/**
 * CLI: delete all Drupal users except uid 0 (anonymous) and uid 1 (admin).
 *
 * Usage:
 *   cd /opt/btl-social-media/open_social
 *   php ../social-media-/scripts/bulk-delete-users.php --confirm
 */

$confirm = in_array('--confirm', $argv ?? [], TRUE);
if (!$confirm) {
  fwrite(STDERR, "Refusing to run without --confirm. This deletes ALL users except uid=1 (admin).\n");
  exit(1);
}

require_once __DIR__ . '/../../open_social/openserver_bootstrap.php';

$kernel = openserver_boot();
$storage = \Drupal::entityTypeManager()->getStorage('user');

$uids = $storage->getQuery()
  ->condition('uid', 1, '>')
  ->accessCheck(FALSE)
  ->sort('uid', 'ASC')
  ->execute();

$deleted = 0;
$failed = [];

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
    $failed[] = ['uid' => (int) $uid, 'name' => $name, 'error' => $e->getMessage()];
    fwrite(STDERR, "FAILED uid={$uid} name={$name}: {$e->getMessage()}\n");
  }
}

echo "\nSummary: deleted={$deleted} failed=" . count($failed) . " total_candidates=" . count($uids) . "\n";
exit(count($failed) > 0 ? 1 : 0);
