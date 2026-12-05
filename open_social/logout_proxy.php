<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('GET, POST, OPTIONS');
openserver_boot();

if (\Drupal::currentUser()->isAuthenticated()) {
  user_logout();
}
openserver_json(['status' => 'logged_out', 'authenticated' => FALSE], 200);
