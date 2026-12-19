<?php
/**
 * content_edit_proxy.php
 *
 * Owner-or-Admin editing for posts (text, images, videos) and comments.
 * Supports POST or PATCH with:
 *   { entity_type: "post"|"comment", id: "<uuid|id>", text: "...", image_ids?: [...], video_ids?: [...] }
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

$hasImageIds = array_key_exists('image_ids', $input) && is_array($input['image_ids']);
$hasVideoIds = array_key_exists('video_ids', $input) && is_array($input['video_ids']);
$mediaProvided = $entityType === 'post' && ($hasImageIds || $hasVideoIds);

if (!in_array($entityType, ['post', 'comment'], TRUE) || $id === '') {
    openserver_json(['error' => 'Valid entity_type (post|comment) and id are required'], 400);
    exit;
}
if (!$mediaProvided && $text === '') {
    openserver_json(['error' => 'Post text cannot be empty'], 400);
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

/**
 * Resolve an array of file UUIDs/fids into permanent Drupal file target IDs + UUIDs.
 */
function content_edit_resolve_files(array $rawIds): array {
    $fileStorage = \Drupal::entityTypeManager()->getStorage('file');
    $fids = [];
    $uuids = [];
    $seen = [];

    foreach ($rawIds as $rawId) {
        $key = trim((string) $rawId);
        if ($key === '') {
            continue;
        }
        $file = NULL;
        if (ctype_digit($key)) {
            $file = $fileStorage->load((int) $key);
        }
        if (!$file) {
            $loaded = $fileStorage->loadByProperties(['uuid' => $key]);
            if (!empty($loaded)) {
                $file = reset($loaded);
            }
        }
        if (!$file) {
            continue;
        }
        $fid = (int) $file->id();
        if ($fid <= 0 || isset($seen[$fid])) {
            continue;
        }
        $seen[$fid] = TRUE;
        if (method_exists($file, 'isTemporary') && $file->isTemporary()) {
            $file->setPermanent();
            $file->save();
        }
        $fids[] = ['target_id' => $fid];
        $uuids[] = (string) $file->uuid();
    }

    return ['fids' => $fids, 'uuids' => $uuids];
}

/**
 * Read current file UUIDs referenced by an entity field.
 */
function content_edit_read_field_file_uuids($entity, string $fieldName): array {
    if (!$entity->hasField($fieldName) || $entity->get($fieldName)->isEmpty()) {
        return [];
    }
    $out = [];
    foreach ($entity->get($fieldName) as $item) {
        $file = $item->entity ?? NULL;
        if ($file) {
            $out[] = (string) $file->uuid();
        }
    }
    return $out;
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

    if ($entityType === 'comment') {
        if ($entity->hasField('comment_body')) {
            $existingFormat = !$entity->get('comment_body')->isEmpty()
                ? (string) ($entity->get('comment_body')->format ?? 'basic_html')
                : 'basic_html';
            $entity->set('comment_body', [
                'value' => $text,
                'format' => $existingFormat ?: 'basic_html',
            ]);
        }
        $entity->save();
        $uuid = method_exists($entity, 'uuid') ? (string) $entity->uuid() : $id;
        openserver_json([
            'ok' => TRUE,
            'updated' => TRUE,
            'entity_type' => 'comment',
            'id' => $uuid,
            'text' => $text,
        ]);
        exit;
    }

    $imgResolved = $hasImageIds
        ? content_edit_resolve_files($input['image_ids'])
        : ['fids' => NULL, 'uuids' => content_edit_read_field_file_uuids($entity, 'field_post_image')];
    $vidResolved = $hasVideoIds
        ? content_edit_resolve_files($input['video_ids'])
        : ['fids' => NULL, 'uuids' => content_edit_read_field_file_uuids($entity, 'field_post_video')];

    $finalImgCount = count($imgResolved['uuids']);
    $finalVidCount = count($vidResolved['uuids']);
    if ($text === '' && $finalImgCount === 0 && $finalVidCount === 0) {
        openserver_json(['error' => 'Post must contain text, an image, or a video'], 400);
        exit;
    }
    if ($text === '') {
        $text = $finalVidCount > 0 ? 'Shared a video' : 'Shared an image';
    }

    $existingFormat = $entity->hasField('field_post') && !$entity->get('field_post')->isEmpty()
        ? (string) ($entity->get('field_post')->format ?? 'basic_html')
        : 'basic_html';
    $bundle = method_exists($entity, 'bundle') ? (string) $entity->bundle() : 'post';

    // Text-only post (`post--post`) gaining images/videos: promote cleanly to `post--photo`.
    if ($bundle === 'post' && ($finalImgCount > 0 || $finalVidCount > 0)) {
        $oldNid = (int) $entity->id();
        $oldUuid = (string) $entity->uuid();

        $values = [
            'type' => 'photo',
            'user_id' => $ownerUid > 0 ? $ownerUid : $currentUid,
            'created' => method_exists($entity, 'getCreatedTime') ? (int) $entity->getCreatedTime() : time(),
            'status' => 1,
            'field_post' => [
                'value' => $text,
                'format' => $existingFormat ?: 'basic_html',
            ],
        ];
        if ($entity->hasField('field_visibility') && !$entity->get('field_visibility')->isEmpty()) {
            $values['field_visibility'] = $entity->get('field_visibility')->value;
        }
        if ($entity->hasField('field_recipient_group') && !$entity->get('field_recipient_group')->isEmpty()) {
            $values['field_recipient_group'] = $entity->get('field_recipient_group')->getValue();
        }
        if (!empty($imgResolved['fids'])) {
            $values['field_post_image'] = $imgResolved['fids'];
        }
        if (!empty($vidResolved['fids'])) {
            $values['field_post_video'] = $vidResolved['fids'];
        }

        $newPost = $storage->create($values);
        $newPost->save();
        $newNid = (int) $newPost->id();
        $newUuid = (string) $newPost->uuid();

        // Re-point existing comments to the promoted post entity.
        if ($oldNid > 0 && $newNid > 0) {
            try {
                $commentStorage = \Drupal::entityTypeManager()->getStorage('comment');
                $cids = $commentStorage->getQuery()
                    ->accessCheck(FALSE)
                    ->condition('entity_type', 'post')
                    ->condition('entity_id', $oldNid)
                    ->execute();
                if (!empty($cids)) {
                    foreach ($commentStorage->loadMultiple($cids) as $comment) {
                        $comment->set('entity_id', $newNid);
                        $comment->save();
                    }
                }
            } catch (\Throwable $ce) {
                // Best-effort comment migration.
            }
        }

        // Preserve feeling & likes KV metadata across UUID promotion.
        if (function_exists('openserver_kv_get') && function_exists('openserver_kv_set')) {
            try {
                $feelings = openserver_kv_get('feelings', 'openserver_post_feelings_v1', []);
                if (is_array($feelings) && isset($feelings[$oldUuid])) {
                    $feelings[$newUuid] = $feelings[$oldUuid];
                    unset($feelings[$oldUuid]);
                    openserver_kv_set('feelings', 'openserver_post_feelings_v1', $feelings);
                }
            } catch (\Throwable $fe) {
                // Ignore feeling migration failure.
            }
            try {
                $likes = openserver_kv_get('likes', 'openserver_likes_data_v1', []);
                if (is_array($likes) && !empty($likes)) {
                    $changed = FALSE;
                    foreach ($likes as $lk => $likeRow) {
                        if (($likeRow['relationships']['entity_id']['data']['id'] ?? '') === $oldUuid) {
                            $likes[$lk]['relationships']['entity_id']['data']['id'] = $newUuid;
                            $likes[$lk]['relationships']['entity_id']['data']['type'] = 'post--photo';
                            $changed = TRUE;
                        }
                    }
                    if ($changed) {
                        openserver_kv_set('likes', 'openserver_likes_data_v1', $likes);
                    }
                }
            } catch (\Throwable $le) {
                // Ignore likes migration failure.
            }
        }

        $entity->delete();

        openserver_json([
            'ok' => TRUE,
            'updated' => TRUE,
            'entity_type' => 'post',
            'id' => $newUuid,
            'replaced_id' => $oldUuid,
            'type' => 'post--photo',
            'text' => $text,
            'image_ids' => $imgResolved['uuids'],
            'video_ids' => $vidResolved['uuids'],
        ]);
        exit;
    }

    if ($entity->hasField('field_post')) {
        $entity->set('field_post', [
            'value' => $text,
            'format' => $existingFormat ?: 'basic_html',
        ]);
    }
    if ($hasImageIds && $entity->hasField('field_post_image')) {
        $entity->set('field_post_image', $imgResolved['fids']);
    }
    if ($hasVideoIds && $entity->hasField('field_post_video')) {
        $entity->set('field_post_video', $vidResolved['fids']);
    }
    $entity->save();

    $uuid = method_exists($entity, 'uuid') ? (string) $entity->uuid() : $id;
    openserver_json([
        'ok' => TRUE,
        'updated' => TRUE,
        'entity_type' => 'post',
        'id' => $uuid,
        'type' => 'post--' . $bundle,
        'text' => $text,
        'image_ids' => $imgResolved['uuids'],
        'video_ids' => $vidResolved['uuids'],
    ]);
} catch (\Throwable $e) {
    openserver_json(['error' => $e->getMessage()], 500);
}
