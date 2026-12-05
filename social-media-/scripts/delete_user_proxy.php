<?php
/**
 * delete_user_proxy.php
 *
 * Delete a Drupal user account by UUID.
 *
 * Copy this file to your Drupal web root (same directory as the other proxies).
 *
 * Only administrators should be allowed to call this endpoint.
 * The caller must be authenticated as an admin in the Drupal session.
 *
 * Query parameter:
 *   uuid – The UUID of the user to delete.
 *
 * Response: { success: true, message: "..." }
 *   or      { error: "..." }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('DELETE, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'DELETE') {
    openserver_json(['error' => 'Only DELETE is supported'], 405);
    exit;
}

try {
    $currentUser = \Drupal::currentUser();
    $uid = (int) $currentUser->id();

    if ($uid <= 0) {
        openserver_json(['error' => 'User is not logged in'], 401);
        exit;
    }

    // Check if current user has admin permissions.
    if (!$currentUser->hasPermission('administer users')) {
        openserver_json(['error' => 'You do not have permission to delete users.'], 403);
        exit;
    }

    $uuid = isset($_GET['uuid']) ? trim($_GET['uuid']) : '';
    if ($uuid === '') {
        openserver_json(['error' => 'Missing required parameter: uuid'], 400);
        exit;
    }

    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $targetAccount = $storage->loadByProperties(['uuid' => $uuid]);

    if (empty($targetAccount)) {
        openserver_json(['error' => "No user found with UUID: $uuid"], 404);
        exit;
    }

    $targetAccount = reset($targetAccount);
    $targetUid = (int) $targetAccount->id();
    $targetName = $targetAccount->getAccountName();

    // Prevent deleting user ID 0 or 1 (anonymous / first admin).
    if ($targetUid <= 1) {
        openserver_json(['error' => 'Cannot delete system accounts (uid 0 or 1).'], 403);
        exit;
    }

    // Prevent deleting yourself.
    if ($targetUid === $uid) {
        openserver_json(['error' => 'You cannot delete your own account.'], 403);
        exit;
    }

    $targetAccount->delete();

    \Drupal::logger('openserver_delete_user_proxy')
        ->notice('User @name (uid @uid, uuid @uuid) deleted by admin (uid @admin_uid).', [
            '@name'     => $targetName,
            '@uid'      => $targetUid,
            '@uuid'     => $uuid,
            '@admin_uid' => $uid,
        ]);

    openserver_json([
        'success' => TRUE,
        'message' => "User \"$targetName\" has been permanently deleted.",
        'deleted_uuid' => $uuid,
    ]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_delete_user_proxy')
        ->error('Delete user error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage()], 500);
}
