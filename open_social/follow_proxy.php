<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, DELETE, OPTIONS');
openserver_boot();

$account = \Drupal::currentUser();

if (!$account->isAuthenticated()) {
    openserver_json([
        'error' => 'Authentication required'
    ], 401);
}

$currentUid = (int) $account->id();
$currentUuid = '';

try {
    $userEntity = \Drupal\user\Entity\User::load($currentUid);
    if ($userEntity) {
        $currentUuid = (string) $userEntity->uuid();
    }
} catch (\Throwable $e) {
    $currentUuid = '';
}

$currentName = (string) $account->getDisplayName();

$state = \Drupal::state();

$STATE_KEY = 'openserver_user_follows_v2';

$map = $state->get($STATE_KEY, []);

if (!is_array($map)) {
    $map = [];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';


/*
|--------------------------------------------------------------------------
| GET
|--------------------------------------------------------------------------
| Return ALL follow relationships.
|--------------------------------------------------------------------------
*/

if ($method === 'GET') {

    $allRows = [];

    foreach ($map as $followerUid => $follows) {

        if (!is_array($follows)) {
            continue;
        }

        foreach ($follows as $row) {

            if (!is_array($row)) {
                continue;
            }

            $row['follower_uid'] =
                (string) ($row['follower_uid'] ?? $followerUid);

            $row['follower_uuid'] =
                (string) ($row['follower_uuid'] ?? '');

            $row['follower_name'] =
                (string) ($row['follower_name'] ?? '');

            $row['target_uid'] =
                (string) ($row['target_uid'] ?? '');

            $row['target_uuid'] =
                (string) ($row['target_uuid'] ?? '');

            $row['target_name'] =
                (string) ($row['target_name'] ?? '');

            $allRows[] = $row;
        }
    }

    openserver_json([
        'status' => 'ok',

        // IMPORTANT:
        // frontend should use these instead of localStorage
        'current_user' => [
            'uid' => (string) $currentUid,
            'uuid' => $currentUuid,
            'name' => $currentName,
        ],

        'data' => array_values($allRows),
    ]);
}


/*
|--------------------------------------------------------------------------
| POST
|--------------------------------------------------------------------------
*/

if ($method === 'POST') {

    $input = openserver_json_input();

    $action = strtolower(
        trim((string) ($input['action'] ?? 'follow'))
    );

    $targetUid = isset($input['target_uid'])
        ? trim((string) $input['target_uid'])
        : '';

    $targetUuid = isset($input['target_uuid'])
        ? trim((string) $input['target_uuid'])
        : '';

    $targetName = isset($input['target_name'])
        ? trim((string) $input['target_name'])
        : '';


    /*
     * Target is required.
     */
    if (
        $targetUuid === '' &&
        $targetUid === '' &&
        $targetName === ''
    ) {
        openserver_json([
            'error' => 'Target user required'
        ], 400);
    }


    /*
     * Do not follow yourself.
     */
    if (
        ($targetUid !== '' &&
            $targetUid === (string) $currentUid)
        ||
        ($targetUuid !== '' &&
            $targetUuid === $currentUuid)
    ) {
        openserver_json([
            'error' => 'You cannot follow yourself'
        ], 400);
    }


    /*
     * Current user's existing follows.
     */
    $currentKey = (string) $currentUid;

    $mine = (
        isset($map[$currentKey]) &&
        is_array($map[$currentKey])
    )
        ? $map[$currentKey]
        : [];


    /*
     |--------------------------------------------------------------------------
     | UNFOLLOW
     |--------------------------------------------------------------------------
     */

    if ($action === 'unfollow') {

        $newMine = [];

        foreach ($mine as $row) {

            if (!is_array($row)) {
                continue;
            }

            $rowTargetUid =
                (string) ($row['target_uid'] ?? '');

            $rowTargetUuid =
                (string) ($row['target_uuid'] ?? '');

            $rowTargetName =
                strtolower(
                    trim(
                        (string) ($row['target_name'] ?? '')
                    )
                );

            $sameTarget =
                (
                    $targetUuid !== '' &&
                    $rowTargetUuid === $targetUuid
                )
                ||
                (
                    $targetUid !== '' &&
                    $rowTargetUid === $targetUid
                )
                ||
                (
                    $targetName !== '' &&
                    $rowTargetName === strtolower($targetName)
                );

            if (!$sameTarget) {
                $newMine[] = $row;
            }
        }

        $mine = array_values($newMine);
    }


    /*
     |--------------------------------------------------------------------------
     | FOLLOW
     |--------------------------------------------------------------------------
     */

    else {

        $exists = false;

        foreach ($mine as $row) {

            if (!is_array($row)) {
                continue;
            }

            $rowTargetUuid =
                (string) ($row['target_uuid'] ?? '');

            $rowTargetUid =
                (string) ($row['target_uid'] ?? '');

            if (
                $targetUuid !== '' &&
                $rowTargetUuid === $targetUuid
            ) {
                $exists = true;
                break;
            }

            if (
                $targetUid !== '' &&
                $rowTargetUid === $targetUid
            ) {
                $exists = true;
                break;
            }
        }

        if (!$exists) {

            $mine[] = [
                'follower_uid' => (string) $currentUid,
                'follower_uuid' => $currentUuid,
                'follower_name' => $currentName,

                'target_uid' => $targetUid,
                'target_uuid' => $targetUuid,
                'target_name' => $targetName,

                'created' => date('c'),
            ];
        }
    }


    /*
     * SAVE
     */
    $map[$currentKey] = array_values($mine);

    $state->set($STATE_KEY, $map);


    /*
     * Return all relationships.
     */
    $allRows = [];

    foreach ($map as $followerUid => $follows) {

        if (!is_array($follows)) {
            continue;
        }

        foreach ($follows as $row) {

            if (!is_array($row)) {
                continue;
            }

            $row['follower_uid'] =
                (string) ($row['follower_uid'] ?? $followerUid);

            $row['follower_uuid'] =
                (string) ($row['follower_uuid'] ?? '');

            $row['target_uuid'] =
                (string) ($row['target_uuid'] ?? '');

            $allRows[] = $row;
        }
    }


    openserver_json([
        'status' => 'ok',

        'current_user' => [
            'uid' => (string) $currentUid,
            'uuid' => $currentUuid,
            'name' => $currentName,
        ],

        'data' => array_values($allRows),
    ]);
}


openserver_json([
    'error' => 'Invalid request'
], 400);