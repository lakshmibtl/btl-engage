<?php
/**
 * follow_proxy.php
 *
 * Copy this file to your Drupal web root (same directory as other proxies).
 *
 * Manages user-to-user follow relationships.
 *
 * GET  - Returns all follow rows + current_user identity.
 * POST - Creates or removes a follow relationship.
 *
 * POST JSON: { action: "follow"|"unfollow", target_uid, target_uuid, target_name }
 */

require_once __DIR__ . '/../openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

/* -----------------------------------------------------------
   Helper: resolve a user entity from uuid or uid
----------------------------------------------------------- */
function _follow_resolve_user($uuid, $uid) {
    $storage = \Drupal::entityTypeManager()->getStorage('user');
    if (!empty($uuid)) {
        $users = $storage->loadByProperties(['uuid' => $uuid]);
        if ($users) return reset($users);
    }
    if (!empty($uid)) {
        $user = $storage->load((int) $uid);
        if ($user) return $user;
    }
    return NULL;
}

/* -----------------------------------------------------------
   Helper: get or create the flagging entity for follow_user
----------------------------------------------------------- */
function _follow_get_flag_id() {
    $flags = \Drupal::service('flag.flag_storage')->loadMultiple();
    if (isset($flags['follow_user'])) {
        return $flags['follow_user']->id();
    }
    return NULL;
}

try {
    $uid = (int) \Drupal::currentUser()->id();

    if ($uid <= 0) {
        openserver_json(['error' => 'User is not logged in', 'data' => [], 'current_user' => NULL], 401);
        exit;
    }

    $currentUser = \Drupal\user\Entity\User::load($uid);
    $currentUuid = $currentUser ? $currentUser->uuid() : '';
    $currentUserName = '';
    if ($currentUser && $currentUser->hasField('name')) {
        $currentUserName = $currentUser->get('name')->value ?? '';
    }

    $currentUserInfo = [
        'uuid' => $currentUuid,
        'uid'  => (string) $uid,
        'name' => $currentUserName,
    ];

    /* ----------------------------------------------------------
       POST – follow / unfollow
    ---------------------------------------------------------- */
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), TRUE);
        $action      = $input['action'] ?? '';
        $target_uid  = $input['target_uid'] ?? NULL;
        $target_uuid = $input['target_uuid'] ?? NULL;
        $target_name = $input['target_name'] ?? '';

        if (!in_array($action, ['follow', 'unfollow'], TRUE)) {
            openserver_json(['error' => 'Invalid action. Use "follow" or "unfollow".'], 400);
            exit;
        }

        $targetUser = _follow_resolve_user($target_uuid, $target_uid);
        if (!$targetUser) {
            openserver_json(['error' => 'Target user not found'], 404);
            exit;
        }

        $targetUidVal  = (int) $targetUser->id();
        $targetUuidVal = $targetUser->uuid();
        $targetNameVal = $targetUser->get('name')->value ?? $target_name;

        $flagId = _follow_get_flag_id();

        if ($action === 'follow') {
            /* --- Try Drupal Flag API first --- */
            if ($flagId) {
                $existing = \Drupal::entityTypeManager()->getStorage('flagging')->getQuery()
                    ->accessCheck(FALSE)
                    ->condition('flag_id', $flagId)
                    ->condition('uid', $uid)
                    ->condition('entity_id', $targetUidVal)
                    ->range(0, 1)
                    ->execute();

                if (empty($existing)) {
                    $flagging = \Drupal::entityTypeManager()->getStorage('flagging')->create([
                        'flag_id'    => $flagId,
                        'uid'        => $uid,
                        'entity_id'  => $targetUidVal,
                        'entity_type' => 'user',
                    ]);
                    $flagging->save();
                }
            } else {
                /* --- Fallback: custom table --- */
                $db = \Drupal::database();
                $exists = $db->select('user_follows', 'f')
                    ->fields('f', ['id'])
                    ->condition('follower_uid', $uid)
                    ->condition('target_uid', $targetUidVal)
                    ->range(0, 1)
                    ->execute()
                    ->fetchField();

                if (!$exists) {
                    $db->insert('user_follows')
                        ->fields([
                            'follower_uid'  => $uid,
                            'follower_uuid' => $currentUuid,
                            'follower_name' => $currentUserName,
                            'target_uid'    => $targetUidVal,
                            'target_uuid'   => $targetUuidVal,
                            'target_name'   => $targetNameVal,
                            'created'       => \Drupal::time()->getRequestTime(),
                        ])
                        ->execute();
                }
            }

            openserver_json(['success' => TRUE, 'action' => 'followed']);
            exit;
        }

        /* --- unfollow --- */
        if ($flagId) {
            $flaggings = \Drupal::entityTypeManager()->getStorage('flagging')->getQuery()
                ->accessCheck(FALSE)
                ->condition('flag_id', $flagId)
                ->condition('uid', $uid)
                ->condition('entity_id', $targetUidVal)
                ->execute();

            if (!empty($flaggings)) {
                $flaggingStorage = \Drupal::entityTypeManager()->getStorage('flagging');
                foreach ($flaggings as $fid) {
                    $flaggingStorage->load($fid)->delete();
                }
            }
        } else {
            \Drupal::database()->delete('user_follows')
                ->condition('follower_uid', $uid)
                ->condition('target_uid', $targetUidVal)
                ->execute();
        }

        openserver_json(['success' => TRUE, 'action' => 'unfollowed']);
        exit;
    }

    /* ----------------------------------------------------------
       GET – list all follow relationships + current user info
    ---------------------------------------------------------- */
    if ($method !== 'GET') {
        openserver_json(['error' => 'Only GET and POST are supported', 'data' => []], 405);
        exit;
    }

    $data = [];
    $flagId = _follow_get_flag_id();

    if ($flagId) {
        /* --- Drupal Flag API --- */
        $flaggings = \Drupal::entityTypeManager()->getStorage('flagging')->getQuery()
            ->accessCheck(FALSE)
            ->condition('flag_id', $flagId)
            ->sort('created', 'DESC')
            ->range(0, 500)
            ->execute();

        $userStorage = \Drupal::entityTypeManager()->getStorage('user');

        foreach ($flaggings as $fid) {
            $flagging = \Drupal::entityTypeManager()->getStorage('flagging')->load($fid);
            if (!$flagging) continue;

            $followerUid = (int) $flagging->get('uid')->target_id;
            $targetUid   = (int) $flagging->get('entity_id')->target_id;

            $followerUser = $userStorage->load($followerUid);
            $targetUser   = $userStorage->load($targetUid);

            $data[] = [
                'follower_uid'  => (string) $followerUid,
                'follower_uuid' => $followerUser ? $followerUser->uuid() : '',
                'follower_name' => $followerUser ? ($followerUser->get('name')->value ?? '') : '',
                'target_uid'    => (string) $targetUid,
                'target_uuid'   => $targetUser ? $targetUser->uuid() : '',
                'target_name'   => $targetUser ? ($targetUser->get('name')->value ?? '') : '',
            ];
        }
    } else {
        /* --- Fallback: custom table --- */
        $db = \Drupal::database();

        $tableExists = $db->schema()->tableExists('user_follows');
        if ($tableExists) {
            $rows = $db->select('user_follows', 'f')
                ->fields('f', ['follower_uid', 'follower_uuid', 'follower_name', 'target_uid', 'target_uuid', 'target_name', 'created'])
                ->sort('created', 'DESC')
                ->range(0, 500)
                ->execute()
                ->fetchAll();

            foreach ($rows as $row) {
                $data[] = [
                    'follower_uid'  => (string) $row->follower_uid,
                    'follower_uuid' => (string) $row->follower_uuid,
                    'follower_name' => (string) ($row->follower_name ?? ''),
                    'target_uid'    => (string) $row->target_uid,
                    'target_uuid'   => (string) $row->target_uuid,
                    'target_name'   => (string) $row->target_name,
                ];
            }
        } else {
            /* --- Last resort: scan all users for follow field --- */
            $userStorage = \Drupal::entityTypeManager()->getStorage('user');
            $allUserIds = $userStorage->getQuery()
                ->accessCheck(FALSE)
                ->condition('status', 1)
                ->range(0, 200)
                ->execute();

            if (!empty($allUserIds)) {
                $users = $userStorage->loadMultiple($allUserIds);
                foreach ($users as $u) {
                    if ((int) $u->id() === $uid) continue;
                    if ($u->hasField('field_following')) {
                        $followingUids = [];
                        foreach ($u->get('field_following') as $item) {
                            if (isset($item['target_id'])) {
                                $followingUids[] = (int) $item['target_id'];
                            }
                        }
                        if (in_array($uid, $followingUids, TRUE)) {
                            $currentUserObj = \Drupal\user\Entity\User::load($uid);
                            $data[] = [
                                'follower_uid'  => (string) $u->id(),
                                'follower_uuid' => $u->uuid(),
                                'follower_name' => $u->get('name')->value ?? '',
                                'target_uid'    => (string) $uid,
                                'target_uuid'   => $currentUserObj ? $currentUserObj->uuid() : '',
                                'target_name'   => $currentUserObj ? ($currentUserObj->get('name')->value ?? '') : '',
                            ];
                        }
                    }
                }
            }
        }
    }

    openserver_json([
        'data'         => $data,
        'current_user' => $currentUserInfo,
    ]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_follow_proxy')
        ->error('Follow error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage(), 'data' => [], 'current_user' => NULL], 500);
}
