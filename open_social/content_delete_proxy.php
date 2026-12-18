<?php
/**
 * content_delete_proxy.php
 *
 * Owner-or-Admin deletion for posts and comments with child reply / comment cleanup.
 * Supports POST or DELETE with { entity_type: "post" | "comment", id: "<uuid|id>", bundle?: "..." }.
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('POST, DELETE, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'POST' && $method !== 'DELETE') {
    openserver_json(['error' => 'Only POST or DELETE is supported'], 405);
    exit;
}

$account = \Drupal::currentUser();
if (!$account || !$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required'], 401);
    exit;
}

$input = openserver_json_input();
$entityType = strtolower(trim((string) ($input['entity_type'] ?? $_GET['entity_type'] ?? '')));
$id = trim((string) ($input['id'] ?? $_GET['id'] ?? ''));

if (!in_array($entityType, ['post', 'comment'], TRUE) || $id === '') {
    openserver_json(['error' => 'Valid entity_type (post|comment) and id are required'], 400);
    exit;
}

/**
 * Resolve entity owner UID across post (user_id / uid) and comment (uid) entities.
 */
function content_delete_owner_uid($entity): int {
    if (method_exists($entity, 'getOwnerId')) {
        $uid = (int) $entity->getOwnerId();
        if ($uid > 0) {
            return $uid;
        }
    }
    foreach (['user_id', 'uid'] as $field) {
        if ($entity->hasField($field) && !$entity->get($field)->isEmpty()) {
            $val = (int) ($entity->get($field)->target_id ?? 0);
            if ($val > 0) {
                return $val;
            }
        }
    }
    return 0;
}

/**
 * Recursively collect and delete comment entity and all nested replies.
 */
function content_delete_comment_tree($commentStorage, $commentEntity): void {
    $cid = (int) $commentEntity->id();
    if ($cid > 0) {
        $childIds = $commentStorage->getQuery()
            ->accessCheck(FALSE)
            ->condition('pid', $cid)
            ->execute();
        if (!empty($childIds)) {
            $children = $commentStorage->loadMultiple($childIds);
            foreach ($children as $child) {
                content_delete_comment_tree($commentStorage, $child);
            }
        }
    }
    $commentEntity->delete();
}

try {
    $storage = \Drupal::entityTypeManager()->getStorage($entityType);
    $entity = NULL;

    if (ctype_digit($id)) {
        $entity = $storage->load((int) $id);
    }
    if (!$entity) {
        $loaded = $storage->loadByProperties(['uuid' => $id]);
        if (!empty($loaded)) {
            $entity = reset($loaded);
        }
    }

    if (!$entity) {
        openserver_json([
            'ok' => TRUE,
            'already_deleted' => TRUE,
            'entity_type' => $entityType,
            'id' => $id,
        ]);
        exit;
    }

    $currentUid = (int) $account->id();
    $ownerUid = content_delete_owner_uid($entity);
    $isAdmin = function_exists('openserver_can_create_community') && openserver_can_create_community($account);

    if (!$isAdmin && ($ownerUid <= 0 || $ownerUid !== $currentUid)) {
        openserver_json(['error' => 'You can only delete your own content'], 403);
        exit;
    }

    $uuid = method_exists($entity, 'uuid') ? (string) $entity->uuid() : $id;

    if ($entityType === 'comment') {
        content_delete_comment_tree($storage, $entity);
        openserver_json([
            'ok' => TRUE,
            'deleted' => TRUE,
            'entity_type' => 'comment',
            'id' => $uuid,
        ]);
        exit;
    }

    // For post deletion: clean up comments targeting this post first.
    $postNumericId = (int) $entity->id();
    if ($postNumericId > 0) {
        try {
            $commentStorage = \Drupal::entityTypeManager()->getStorage('comment');
            $commentIds = $commentStorage->getQuery()
                ->accessCheck(FALSE)
                ->condition('entity_type', 'post')
                ->condition('entity_id', $postNumericId)
                ->execute();
            if (!empty($commentIds)) {
                foreach ($commentStorage->loadMultiple($commentIds) as $comment) {
                    $comment->delete();
                }
            }
        } catch (\Throwable $ce) {
            // Best-effort comment cleanup.
        }
    }

    $entity->delete();

    // Clean up saved feeling metadata if present.
    if (function_exists('openserver_kv_get') && function_exists('openserver_kv_set')) {
        try {
            $feelings = openserver_kv_get('feelings', 'openserver_post_feelings_v1', []);
            if (is_array($feelings) && isset($feelings[$uuid])) {
                unset($feelings[$uuid]);
                openserver_kv_set('feelings', 'openserver_post_feelings_v1', $feelings);
            }
        } catch (\Throwable $fe) {
            // Ignore cleanup failure.
        }
    }

    openserver_json([
        'ok' => TRUE,
        'deleted' => TRUE,
        'entity_type' => 'post',
        'id' => $uuid,
    ]);
} catch (\Throwable $e) {
    openserver_json(['error' => $e->getMessage()], 500);
}

