<?php
/**
 * CLI: delete all Drupal users except admin and engage.user.* series.
 *
 * Usage:
 *   cd /opt/btl-social-media/open_social
 *   php ../social-media-/scripts/delete-non-keep-users.php --confirm
 */

$confirm = in_array('--confirm', $argv ?? [], TRUE);
if (!$confirm) {
  fwrite(STDERR, "Refusing to run without --confirm. Keeps only admin + engage.user.*\n");
  exit(1);
}

require_once __DIR__ . '/../../open_social/openserver_bootstrap.php';

$kernel = openserver_boot();
$storage = \Drupal::entityTypeManager()->getStorage('user');

$uids = $storage->getQuery()
  ->condition('uid', 0, '>')
  ->accessCheck(FALSE)
  ->sort('uid', 'ASC')
  ->execute();

$deleted = 0;
$kept = 0;
$failed = [];

foreach ($uids as $uid) {
  $user = $storage->load($uid);
  if (!$user) {
    continue;
  }
  $name = $user->getAccountName();
  $keep = ($name === 'admin') || preg_match('/^engage\.user\.\d+$/', $name);
  if ($keep) {
    $kept++;
    echo "KEEP uid={$uid} name={$name}\n";
    continue;
  }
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

echo "\nSummary: deleted={$deleted} kept={$kept} failed=" . count($failed) . "\n";
exit(count($failed) > 0 ? 1 : 0);
