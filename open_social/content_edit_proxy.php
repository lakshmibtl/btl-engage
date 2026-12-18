<?php
/**
 * content_edit_proxy.php
 *
 * Owner-or-Admin text editing for posts and comments (fallback when JSON:API PATCH is denied).
 * Supports POST or PATCH with { entity_type: "post" | "comment", id: "<uuid|id>", text: "..." }.
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('POST, PATCH, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'POST' && $method !== 'PATCH') {
    openserver_json(['error' => 'Only POST or PATCH is supported'], 405);
    exit;
}

$account = \Drupal::currentUser();
if (!$account || !$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required'], 401);
    exit;
}

$input = openserver_json_input();
$entityType = strtolower(trim((string) ($input['entity_type'] ?? $_GET['entity_type'] ?? 'post')));
$id = trim((string) ($input['id'] ?? $_GET['id'] ?? ''));
$rawText = $input['text'] ?? $input['field_post'] ?? NULL;
if (is_array($rawText)) {
    $rawText = $rawText['value'] ?? '';
}
$text = trim((string) ($rawText ?? ''));

if (!in_array($entityType, ['post', 'comment'], TRUE) || $id === '' || $text === '') {
    openserver_json(['error' => 'Valid entity_type (post|comment), id, and non-empty text are required'], 400);
    exit;
}

/**
 * Resolve entity owner UID across post (user_id / uid) and comment (uid) entities.
 */
function content_edit_owner_uid($entity): int {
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
        openserver_json(['error' => 'Content not found'], 404);
        exit;
    }

    $currentUid = (int) $account->id();
    $ownerUid = content_edit_owner_uid($entity);
    $isAdmin = function_exists('openserver_can_create_community') && openserver_can_create_community($account);

    if (!$isAdmin && ($ownerUid <= 0 || $ownerUid !== $currentUid)) {
        openserver_json(['error' => 'You can only edit your own content'], 403);
        exit;
    }

    $fieldName = $entityType === 'comment' ? 'comment_body' : 'field_post';
    if ($entity->hasField($fieldName)) {
        $existingFormat = !$entity->get($fieldName)->isEmpty()
            ? (string) ($entity->get($fieldName)->format ?? 'basic_html')
            : 'basic_html';
        $entity->set($fieldName, [
            'value' => $text,
            'format' => $existingFormat ?: 'basic_html',
        ]);
    }
    $entity->save();

    $uuid = method_exists($entity, 'uuid') ? (string) $entity->uuid() : $id;
    openserver_json([
        'ok' => TRUE,
        'updated' => TRUE,
        'entity_type' => $entityType,
        'id' => $uuid,
        'text' => $text,
    ]);
} catch (\Throwable $e) {
    openserver_json(['error' => $e->getMessage()], 500);
}

