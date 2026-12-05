<?php

use Drupal\Core\Access\CsrfRequestHeaderAccessCheck;
require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors();
openserver_boot();

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'DELETE') {
    http_response_code(405);
    echo json_encode([
        'error' => 'Method not allowed'
    ]);
    exit;
}

$account = \Drupal::currentUser();

if (!$account->isAuthenticated()) {
    http_response_code(401);
    echo json_encode([
        'error' => 'Not authenticated'
    ]);
    exit;
}

if (!$account->hasPermission('administer users')) {
    http_response_code(403);
    echo json_encode([
        'error' => 'You do not have permission to delete users'
    ]);
    exit;
}

$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';

if (!$csrfToken) {
    http_response_code(403);
    echo json_encode([
        'error' => 'CSRF token missing'
    ]);
    exit;
}

if (
    !\Drupal::service('csrf_token')->validate(
        $csrfToken,
        CsrfRequestHeaderAccessCheck::TOKEN_KEY
    )
) {
    http_response_code(403);
    echo json_encode([
        'error' => 'Invalid CSRF token'
    ]);
    exit;
}

$uuid = $_GET['uuid'] ?? '';
$uuid = trim($uuid);

if (!$uuid) {
    http_response_code(400);
    echo json_encode([
        'error' => 'User UUID is required'
    ]);
    exit;
}

$uids = \Drupal::entityQuery('user')
    ->accessCheck(FALSE)
    ->condition('uuid', $uuid)
    ->execute();

if (empty($uids)) {
    http_response_code(404);
    echo json_encode([
        'error' => 'User not found'
    ]);
    exit;
}

$uid = reset($uids);

// System accounts cannot be deleted: uid 0 (anonymous) and uid 1 (root admin).
if ((int) $uid <= 1) {
    http_response_code(403);
    echo json_encode([
        'error' => 'System accounts (anonymous or administrator) cannot be deleted'
    ]);
    exit;
}

$user = \Drupal\user\Entity\User::load($uid);

if (!$user) {
    http_response_code(404);
    echo json_encode([
        'error' => 'User could not be loaded'
    ]);
    exit;
}

// Prevent administrators from deleting their own active session.
if ((int) $uid === (int) $account->id()) {
    http_response_code(403);
    echo json_encode([
        'error' => 'You cannot delete your own account'
    ]);
    exit;
}

$username = $user->getAccountName();

try {
    $user->delete();

    echo json_encode([
        'success' => true,
        'message' => 'User deleted permanently',
        'uid' => (int) $uid,
        'uuid' => $uuid,
        'username' => $username
    ]);
}
catch (\Throwable $e) {
    http_response_code(500);

    echo json_encode([
        'error' => 'Failed to delete user',
        'message' => $e->getMessage()
    ]);
}