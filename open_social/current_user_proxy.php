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

openserver_json(openserver_user_session_payload($account));
