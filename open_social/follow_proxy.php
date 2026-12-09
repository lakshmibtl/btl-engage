<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, DELETE, OPTIONS');
openserver_boot();

/**
 * Resolve a Drupal user record from uid, uuid, or username/display name.
 */
function follow_proxy_resolve_user($uid, $uuid, $name) {
    $uidStr = trim((string) $uid);
    $uuidStr = trim((string) $uuid);
    $nameStr = trim((string) $name);
    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $entity = NULL;

    try {
        if ($uidStr !== '' && is_numeric($uidStr) && (int) $uidStr > 0) {
            $entity = \Drupal\user\Entity\User::load((int) $uidStr);
        }
        if (!$entity && $uuidStr !== '') {
            $loaded = $storage->loadByProperties(['uuid' => $uuidStr]);
            if (!empty($loaded)) {
                $entity = reset($loaded);
            }
        }
        if (!$entity && $nameStr !== '') {
            $loaded = $storage->loadByProperties(['name' => $nameStr]);
            if (!empty($loaded)) {
                $entity = reset($loaded);
            }
        }
        if (!$entity && $nameStr !== '') {
            $needle = strtolower($nameStr);
            foreach ($storage->loadMultiple() as $candidate) {
                $acct = strtolower(trim((string) $candidate->getAccountName()));
                $disp = strtolower(trim((string) $candidate->getDisplayName()));
                if ($acct === $needle || $disp === $needle) {
                    $entity = $candidate;
                    break;
                }
            }
        }
    } catch (\Throwable $e) {
        $entity = NULL;
    }

    if ($entity) {
        return [
            'uid' => (string) $entity->id(),
            'uuid' => (string) $entity->uuid(),
            'account_name' => (string) $entity->getAccountName(),
            'display_name' => (string) $entity->getDisplayName(),
        ];
    }

    return [
        'uid' => $uidStr,
        'uuid' => $uuidStr,
        'account_name' => $nameStr,
        'display_name' => $nameStr,
    ];
}

/**
 * Match a follow or request row against uid/uuid/name for either side.
 */
function follow_proxy_identity_matches($row, $prefix, $uid, $uuid, $name, $altName = '') {
    $rowUid = trim((string) ($row[$prefix . '_uid'] ?? ''));
    $rowUuid = strtolower(trim((string) ($row[$prefix . '_uuid'] ?? '')));
    $rowName = strtolower(trim((string) ($row[$prefix . '_name'] ?? '')));
    $rowAcct = strtolower(trim((string) ($row[$prefix . '_account_name'] ?? '')));

    $uId = trim((string) $uid);
    $uUuid = strtolower(trim((string) $uuid));
    $uName = strtolower(trim((string) $name));
    $uAlt = strtolower(trim((string) $altName));

    if ($uUuid !== '' && $rowUuid !== '' && $rowUuid === $uUuid) {
        return TRUE;
    }
    if ($uId !== '' && $uId !== '0' && $rowUid !== '' && $rowUid === $uId) {
        return TRUE;
    }
    $names = array_filter([$uName, $uAlt], function ($v) {
        return $v !== '';
    });
    foreach ($names as $candidate) {
        if ($candidate === $rowName || ($rowAcct !== '' && $candidate === $rowAcct)) {
            return TRUE;
        }
    }
    return FALSE;
}

/**
 * Normalize stored follow map into flat list of follow rows.
 */
function follow_proxy_flatten_follows($map) {
    $allRows = [];
    if (!is_array($map)) {
        return $allRows;
    }
    foreach ($map as $followerUid => $follows) {
        if (!is_array($follows)) {
            continue;
        }
        foreach ($follows as $row) {
            if (!is_array($row)) {
                continue;
            }
            $row['follower_uid'] = (string) ($row['follower_uid'] ?? $followerUid);
            $row['follower_uuid'] = (string) ($row['follower_uuid'] ?? '');
            $row['follower_name'] = (string) ($row['follower_name'] ?? '');
            $row['target_uid'] = (string) ($row['target_uid'] ?? '');
            $row['target_uuid'] = (string) ($row['target_uuid'] ?? '');
            $row['target_name'] = (string) ($row['target_name'] ?? '');
            $allRows[] = $row;
        }
    }
    return array_values($allRows);
}

/**
 * Split pending requests into outgoing and incoming arrays for current user.
 */
function follow_proxy_partition_requests($requests, $currentUid, $currentUuid, $currentName, $currentAccountName) {
    $sent = [];
    $received = [];
    if (!is_array($requests)) {
        return [$sent, $received];
    }
    foreach ($requests as $req) {
        if (!is_array($req)) {
            continue;
        }
        if (follow_proxy_identity_matches($req, 'follower', $currentUid, $currentUuid, $currentName, $currentAccountName)) {
            $sent[] = $req;
        }
        if (follow_proxy_identity_matches($req, 'target', $currentUid, $currentUuid, $currentName, $currentAccountName)) {
            $received[] = $req;
        }
    }
    return [array_values($sent), array_values($received)];
}

/**
 * Determine current follow relationship status from $from user to $to user.
 */
function follow_proxy_relation_status($map, $requests, $fromUid, $fromUuid, $fromName, $fromAccount, $toUid, $toUuid, $toName, $toAccount) {
    $fromKey = (string) $fromUid;
    $fromRows = (isset($map[$fromKey]) && is_array($map[$fromKey])) ? $map[$fromKey] : [];
    foreach ($fromRows as $row) {
        if (is_array($row) && follow_proxy_identity_matches($row, 'target', $toUid, $toUuid, $toName, $toAccount)) {
            return 'following';
        }
    }
    if (is_array($requests)) {
        foreach ($requests as $req) {
            if (!is_array($req)) {
                continue;
            }
            $isFrom = follow_proxy_identity_matches($req, 'follower', $fromUid, $fromUuid, $fromName, $fromAccount);
            $isTo = follow_proxy_identity_matches($req, 'target', $toUid, $toUuid, $toName, $toAccount);
            if ($isFrom && $isTo) {
                return 'requested';
            }
        }
    }
    return 'none';
}

/**
 * Emit standard follow_proxy JSON payload.
 */
function follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, $extra = []) {
    [$sent, $received] = follow_proxy_partition_requests(
        $requests,
        $currentUid,
        $currentUuid,
        $currentName,
        $currentAccountName
    );
    openserver_json(array_merge([
        'status' => 'ok',
        'current_user' => [
            'uid' => (string) $currentUid,
            'uuid' => $currentUuid,
            'name' => $currentName,
            'account_name' => $currentAccountName,
        ],
        'data' => follow_proxy_flatten_follows($map),
        'requests_sent' => $sent,
        'requests_received' => $received,
    ], $extra));
}

$account = \Drupal::currentUser();
if (!$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required'], 401);
}

$currentUid = (int) $account->id();
$currentUuid = '';
$currentAccountName = (string) $account->getAccountName();

try {
    $userEntity = \Drupal\user\Entity\User::load($currentUid);
    if ($userEntity) {
        $currentUuid = (string) $userEntity->uuid();
        if ($currentAccountName === '') {
            $currentAccountName = (string) $userEntity->getAccountName();
        }
    }
} catch (\Throwable $e) {
    $currentUuid = '';
}

$currentName = (string) $account->getDisplayName();
if ($currentName === '') {
    $currentName = $currentAccountName;
}

$state = \Drupal::state();
$STATE_KEY = 'openserver_user_follows_v2';
$REQUESTS_KEY = 'openserver_follow_requests_v1';

$map = $state->get($STATE_KEY, []);
if (!is_array($map)) {
    $map = [];
}

$requests = $state->get($REQUESTS_KEY, []);
if (!is_array($requests)) {
    $requests = [];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName);
}

if ($method === 'POST') {
    $input = openserver_json_input();
    $action = strtolower(trim((string) ($input['action'] ?? 'follow')));

    if ($action === 'remove_follower') {
        $followerUid = trim((string) ($input['follower_uid'] ?? ''));
        $followerUuid = trim((string) ($input['follower_uuid'] ?? ''));
        $followerName = trim((string) ($input['follower_name'] ?? ''));

        if ($followerUid === '' && $followerUuid === '' && $followerName === '') {
            openserver_json(['error' => 'Follower user required'], 400);
        }

        foreach ($map as $fKey => $follows) {
            if (!is_array($follows)) {
                continue;
            }
            $updated = [];
            foreach ($follows as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $rowWithKey = $row;
                $rowWithKey['follower_uid'] = (string) ($row['follower_uid'] ?? $fKey);
                $isTargetMe = follow_proxy_identity_matches($rowWithKey, 'target', $currentUid, $currentUuid, $currentName, $currentAccountName);
                $isMatchingFollower = follow_proxy_identity_matches($rowWithKey, 'follower', $followerUid, $followerUuid, $followerName);
                if ($isTargetMe && $isMatchingFollower) {
                    continue;
                }
                $updated[] = $row;
            }
            $map[$fKey] = array_values($updated);
        }

        $state->set($STATE_KEY, $map);
        follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName);
    }

    if ($action === 'accept_request' || $action === 'decline_request') {
        $requestId = trim((string) ($input['request_id'] ?? ''));
        $followerUid = trim((string) ($input['follower_uid'] ?? ''));
        $followerUuid = trim((string) ($input['follower_uuid'] ?? ''));
        $followerName = trim((string) ($input['follower_name'] ?? ''));

        if ($requestId === '' && $followerUid === '' && $followerUuid === '' && $followerName === '') {
            openserver_json(['error' => 'Follow request identifier required'], 400);
        }

        $matchedReq = NULL;
        $remainingRequests = [];

        foreach ($requests as $req) {
            if (!is_array($req)) {
                continue;
            }
            $isForMe = follow_proxy_identity_matches($req, 'target', $currentUid, $currentUuid, $currentName, $currentAccountName);
            $idMatch = ($requestId !== '' && (string) ($req['id'] ?? '') === $requestId);
            $followerMatch = follow_proxy_identity_matches($req, 'follower', $followerUid, $followerUuid, $followerName);

            if ($isForMe && ($idMatch || $followerMatch)) {
                if (!$matchedReq) {
                    $matchedReq = $req;
                }
                continue;
            }
            $remainingRequests[] = $req;
        }

        $resolvedFollower = follow_proxy_resolve_user(
            $matchedReq['follower_uid'] ?? $followerUid,
            $matchedReq['follower_uuid'] ?? $followerUuid,
            $matchedReq['follower_account_name'] ?? ($matchedReq['follower_name'] ?? $followerName)
        );

        $fUid = $resolvedFollower['uid'];
        $fUuid = $resolvedFollower['uuid'];
        $fDisplay = $resolvedFollower['display_name'] !== '' ? $resolvedFollower['display_name'] : $resolvedFollower['account_name'];
        $fAccount = $resolvedFollower['account_name'] !== '' ? $resolvedFollower['account_name'] : $fDisplay;

        $requests = array_values($remainingRequests);
        $state->set($REQUESTS_KEY, $requests);

        $actorLabel = $currentName !== '' ? $currentName : $currentAccountName;

        if ($action === 'accept_request') {
            $fKey = $fUid !== '' ? (string) $fUid : ($fUuid !== '' ? $fUuid : $fAccount);
            if ($fKey !== '') {
                $followerList = (isset($map[$fKey]) && is_array($map[$fKey])) ? $map[$fKey] : [];
                $alreadyFollowing = FALSE;
                foreach ($followerList as $row) {
                    if (is_array($row) && follow_proxy_identity_matches($row, 'target', $currentUid, $currentUuid, $currentName, $currentAccountName)) {
                        $alreadyFollowing = TRUE;
                        break;
                    }
                }
                if (!$alreadyFollowing) {
                    $followerList[] = [
                        'follower_uid' => (string) $fUid,
                        'follower_uuid' => $fUuid,
                        'follower_name' => $fDisplay,
                        'target_uid' => (string) $currentUid,
                        'target_uuid' => $currentUuid,
                        'target_name' => $actorLabel,
                        'created' => date('c'),
                    ];
                }
                $map[$fKey] = array_values($followerList);
                $state->set($STATE_KEY, $map);
            }

            $reverseStatus = follow_proxy_relation_status(
                $map,
                $requests,
                $currentUid,
                $currentUuid,
                $currentName,
                $currentAccountName,
                $fUid,
                $fUuid,
                $fDisplay,
                $fAccount
            );

            if (function_exists('openserver_update_follow_request_notification')) {
                openserver_update_follow_request_notification(
                    $fUid,
                    $fUuid,
                    $currentUid,
                    $currentUuid,
                    'accepted',
                    "You accepted {$fDisplay}'s follow request",
                    ['reverse_status' => $reverseStatus]
                );
            }
            if (function_exists('openserver_update_follow_request_reverse_status')) {
                openserver_update_follow_request_reverse_status($fUid, $currentUid, $currentUuid, 'following');
            }

            if ((int) $fUid > 0 && function_exists('openserver_notify_user')) {
                openserver_notify_user(
                    (int) $fUid,
                    $fAccount,
                    "{$actorLabel} accepted your follow request",
                    'follow_accepted',
                    [
                        'target_uid' => (string) $currentUid,
                        'target_uuid' => $currentUuid,
                        'target_name' => $actorLabel,
                    ]
                );
            }

            follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
                'follow_status' => 'accepted',
                'reverse_status' => $reverseStatus,
            ]);
        }

        if (function_exists('openserver_update_follow_request_notification')) {
            openserver_update_follow_request_notification(
                $fUid,
                $fUuid,
                $currentUid,
                $currentUuid,
                'declined',
                "You declined {$fDisplay}'s follow request"
            );
        }

        follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
            'follow_status' => 'declined',
        ]);
    }

    $targetUid = trim((string) ($input['target_uid'] ?? ''));
    $targetUuid = trim((string) ($input['target_uuid'] ?? ''));
    $targetName = trim((string) ($input['target_name'] ?? ''));

    if ($targetUuid === '' && $targetUid === '' && $targetName === '') {
        openserver_json(['error' => 'Target user required'], 400);
    }

    $resolvedTarget = follow_proxy_resolve_user($targetUid, $targetUuid, $targetName);
    $tUid = $resolvedTarget['uid'];
    $tUuid = $resolvedTarget['uuid'];
    $tDisplay = $resolvedTarget['display_name'] !== '' ? $resolvedTarget['display_name'] : $targetName;
    $tAccount = $resolvedTarget['account_name'] !== '' ? $resolvedTarget['account_name'] : $tDisplay;

    if (($tUid !== '' && $tUid === (string) $currentUid) || ($tUuid !== '' && $currentUuid !== '' && strtolower($tUuid) === strtolower($currentUuid))) {
        openserver_json(['error' => 'You cannot follow yourself'], 400);
    }

    $currentKey = (string) $currentUid;
    $mine = (isset($map[$currentKey]) && is_array($map[$currentKey])) ? $map[$currentKey] : [];

    if ($action === 'unfollow' || $action === 'cancel_request') {
        $newMine = [];
        if ($action === 'unfollow') {
            foreach ($mine as $row) {
                if (!is_array($row)) {
                    continue;
                }
                if (!follow_proxy_identity_matches($row, 'target', $tUid, $tUuid, $tDisplay, $tAccount)) {
                    $newMine[] = $row;
                }
            }
            $map[$currentKey] = array_values($newMine);
            $state->set($STATE_KEY, $map);
        }

        $newRequests = [];
        foreach ($requests as $req) {
            if (!is_array($req)) {
                continue;
            }
            $isMine = follow_proxy_identity_matches($req, 'follower', $currentUid, $currentUuid, $currentName, $currentAccountName);
            $sameTarget = follow_proxy_identity_matches($req, 'target', $tUid, $tUuid, $tDisplay, $tAccount);
            if ($isMine && $sameTarget) {
                continue;
            }
            $newRequests[] = $req;
        }
        $requests = array_values($newRequests);
        $state->set($REQUESTS_KEY, $requests);

        if (function_exists('openserver_update_follow_request_notification')) {
            openserver_update_follow_request_notification(
                $currentUid,
                $currentUuid,
                $tUid,
                $tUuid,
                'cancelled'
            );
        }
        if (function_exists('openserver_update_follow_request_reverse_status')) {
            openserver_update_follow_request_reverse_status($currentUid, $tUid, $tUuid, 'none');
        }

        follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
            'follow_status' => 'none',
        ]);
    }

    // Check if already following
    foreach ($mine as $row) {
        if (is_array($row) && follow_proxy_identity_matches($row, 'target', $tUid, $tUuid, $tDisplay, $tAccount)) {
            if (function_exists('openserver_update_follow_request_reverse_status')) {
                openserver_update_follow_request_reverse_status($currentUid, $tUid, $tUuid, 'following');
            }
            follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
                'follow_status' => 'following',
            ]);
        }
    }

    // Check if a pending follow request already exists
    foreach ($requests as $req) {
        if (!is_array($req)) {
            continue;
        }
        $isMine = follow_proxy_identity_matches($req, 'follower', $currentUid, $currentUuid, $currentName, $currentAccountName);
        $sameTarget = follow_proxy_identity_matches($req, 'target', $tUid, $tUuid, $tDisplay, $tAccount);
        if ($isMine && $sameTarget) {
            if (function_exists('openserver_update_follow_request_reverse_status')) {
                openserver_update_follow_request_reverse_status($currentUid, $tUid, $tUuid, 'requested');
            }
            follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
                'follow_status' => 'requested',
            ]);
        }
    }

    $reqId = 'freq-' . bin2hex(random_bytes(6));
    $actorLabel = $currentName !== '' ? $currentName : $currentAccountName;

    $requests[] = [
        'id' => $reqId,
        'follower_uid' => (string) $currentUid,
        'follower_uuid' => $currentUuid,
        'follower_name' => $actorLabel,
        'follower_account_name' => $currentAccountName,
        'target_uid' => (string) $tUid,
        'target_uuid' => $tUuid,
        'target_name' => $tDisplay,
        'target_account_name' => $tAccount,
        'created' => date('c'),
    ];
    $state->set($REQUESTS_KEY, array_values($requests));

    if (function_exists('openserver_update_follow_request_reverse_status')) {
        openserver_update_follow_request_reverse_status($currentUid, $tUid, $tUuid, 'requested');
    }

    if ((int) $tUid > 0 && function_exists('openserver_notify_user')) {
        openserver_notify_user(
            (int) $tUid,
            $tAccount,
            "{$actorLabel} sent you a follow request",
            'follow_request',
            [
                'request_id' => $reqId,
                'follower_uid' => (string) $currentUid,
                'follower_uuid' => $currentUuid,
                'follower_name' => $actorLabel,
                'follower_account_name' => $currentAccountName,
                'target_uid' => (string) $tUid,
                'target_uuid' => $tUuid,
                'status' => 'pending',
            ]
        );
    }

    follow_proxy_respond($map, $requests, $currentUid, $currentUuid, $currentName, $currentAccountName, [
        'follow_status' => 'requested',
    ]);
}

openserver_json(['error' => 'Invalid request'], 400);
