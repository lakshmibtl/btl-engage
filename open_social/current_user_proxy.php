<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

$account = \Drupal::currentUser();
if (!$account->isAuthenticated()) {
  openserver_json([
    'authenticated' => false,
    'uid' => 0,
    'name' => NULL,
    'display_name' => NULL,
    'roles' => [],
    'uuid' => NULL,
    'avatar' => NULL,
    'department' => NULL,
    'location' => NULL,
    'bio' => NULL,
  ], 200);
}

$user = \Drupal\user\Entity\User::load($account->id());
$profile = NULL;
$profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
$profile_ids = $profile_storage->getQuery()
  ->condition('uid', $account->id())
  ->condition('type', 'profile')
  ->accessCheck(FALSE)
  ->execute();

if (!empty($profile_ids)) {
  $profile = $profile_storage->load(reset($profile_ids));
}

// Prefer stable CORS-safe proxy URL so the SPA never hits 127.0.0.1 file paths.
$avatar = openserver_avatar_proxy_url((int) $account->id());
if (!$avatar) {
  // Fallback to rewritten absolute file URL.
  $file = openserver_resolve_profile_avatar_file((int) $account->id());
  if ($file) {
    $avatar = openserver_public_file_url(
      \Drupal::service('file_url_generator')->generateAbsoluteString($file->getFileUri())
    );
  }
}

openserver_json([
  'authenticated' => true,
  'uid' => (int) $account->id(),
  'name' => $account->getAccountName(),
  'display_name' => $profile && $profile->hasField('field_display_name') ? $profile->get('field_display_name')->value : $account->getDisplayName(),
  'roles' => array_values($account->getRoles()),
  'uuid' => $user ? $user->uuid() : NULL,
  'avatar' => $avatar,
  'department' => $profile && $profile->hasField('field_department') ? $profile->get('field_department')->value : NULL,
  'location' => $profile && $profile->hasField('field_location') ? $profile->get('field_location')->value : NULL,
  'bio' => $profile && $profile->hasField('field_bio') ? $profile->get('field_bio')->value : NULL,
]);
