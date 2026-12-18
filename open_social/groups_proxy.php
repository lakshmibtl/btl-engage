<?php

// ======================================================
// CORS
// ======================================================

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';

$allowed_origins = [
    'http://172.30.0.190:8889',
    'http://localhost:8889',
    'http://127.0.0.1:8889',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
];

if (in_array($origin, $allowed_origins, true)) {
    header("Access-Control-Allow-Origin: $origin");
}

header('Access-Control-Allow-Credentials: true');

header(
    'Access-Control-Allow-Methods: GET, POST, OPTIONS'
);

header(
    'Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Accept, X-Requested-With'
);

header('Content-Type: application/json');


// ======================================================
// OPTIONS
// ======================================================

if (
    ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS'
) {
    http_response_code(204);
    exit;
}


// ======================================================
// PHP ERRORS
// ======================================================

ini_set('display_errors', 1);
ini_set('display_startup_errors', 1);
error_reporting(E_ALL);


// ======================================================
// DRUPAL BOOTSTRAP
// ======================================================

use Drupal\Core\DrupalKernel;
use Symfony\Component\HttpFoundation\Request;

try {

    $autoloader =
        require 'autoload.php';

    $request =
        Request::createFromGlobals();

    $kernel =
        DrupalKernel::createFromRequest(
            $request,
            $autoloader,
            'prod'
        );

    $kernel->boot();

    $kernel->preHandle(
        $request
    );

} catch (\Throwable $e) {

    http_response_code(500);

    echo json_encode([
        'errors' => [[
            'title' =>
                'Bootstrap Error',

            'detail' =>
                $e->getMessage()
        ]]
    ]);

    exit;
}


// ======================================================
// REQUEST
// ======================================================

$method =
    $_SERVER['REQUEST_METHOD']
    ?? 'GET';

$action =
    $_GET['action']
    ?? '';


function _groups_resolve_user($uidParam = null, $uuidParam = '', $usernameParam = '') {
    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $uidStr = trim((string) $uidParam);
    $uuidStr = trim((string) $uuidParam);
    $nameStr = trim((string) $usernameParam);

    if ($uidStr !== '' && is_numeric($uidStr) && (int) $uidStr > 0) {
        $loaded = $storage->load((int) $uidStr);
        if ($loaded) {
            return $loaded;
        }
    }

    if ($uuidStr !== '') {
        $byUuid = $storage->loadByProperties(['uuid' => $uuidStr]);
        if (!empty($byUuid)) {
            return reset($byUuid);
        }
    }

    if ($nameStr !== '') {
        $byName = $storage->loadByProperties(['name' => $nameStr]);
        if (!empty($byName)) {
            return reset($byName);
        }
        $needle = strtolower($nameStr);
        foreach ($storage->loadMultiple() as $candidate) {
            if ((int) $candidate->id() <= 0) {
                continue;
            }
            if (
                strtolower(trim((string) $candidate->getAccountName())) === $needle
                || strtolower(trim((string) $candidate->getDisplayName())) === $needle
            ) {
                return $candidate;
            }
        }
    }

    $current = \Drupal::currentUser();
    if ($current && $current->isAuthenticated() && (int) $current->id() > 0) {
        return $storage->load((int) $current->id());
    }

    return null;
}

function _groups_image_store() {
    return \Drupal::keyValue('openserver_group_images');
}

function _groups_sanitize_image_url($raw): string {
    $val = trim((string) $raw);
    if ($val === '' || strlen($val) > 1500000) {
        return '';
    }
    if (preg_match('#^data:image/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$#i', $val)) {
        return $val;
    }
    if (preg_match('#^(?:https?://|/)[^\s"\'<>]+$#i', $val)) {
        return $val;
    }
    return '';
}

// ======================================================
// HELPER: IS SECRET GROUP
//
// A group is treated as "secret" when its type term is
// "Secret" or when its visibility is set to "members"
// (Group members only).
// ======================================================

function _is_secret_group($group): bool {

    if (
        $group->hasField('field_group_type') &&
        !$group->get('field_group_type')->isEmpty()
    ) {

        $term = $group->get('field_group_type')->entity;

        if ($term) {

            $name = strtolower(
                trim((string) $term->label())
            );

            if ($name === 'secret') {

                return true;

            }

        }

    }

    if (
        $group->hasField('field_flexible_group_visibility') &&
        !$group->get('field_flexible_group_visibility')->isEmpty()
    ) {

        $visibility = strtolower(
            trim(
                (string) $group->get(
                    'field_flexible_group_visibility'
                )->value
            )
        );

        if ($visibility === 'members') {

            return true;

        }

    }

    return false;

}


// ======================================================
// GET - LIST COMMUNITIES
// ======================================================

if ($method === 'GET') {

    try {

        $group_storage =
            \Drupal::entityTypeManager()
                ->getStorage('group');


        // ------------------------------------------------
        // GET - PENDING JOIN REQUESTS
        // For a given community (uuid in ?id), return the
        // users still waiting for owner approval.
        // Only the owner or admin may view these.
        // ------------------------------------------------

        if ($action === 'pending_join_requests') {

            $groupUuid =
                $_GET['id']
                ?? $_GET['group']
                ?? '';

            $actorUsername =
                $_GET['actor']
                ?? $_GET['username']
                ?? '';

            if ($groupUuid === '') {

                http_response_code(400);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Missing group',
                        'detail' => 'Community uuid is required.'
                    ]]
                ]);

                exit;
            }

            $gids = $group_storage
                ->getQuery()
                ->condition('uuid', $groupUuid)
                ->accessCheck(false)
                ->execute();

            if (empty($gids)) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'Community not found.'
                    ]]
                ]);

                exit;
            }

            $group = $group_storage->load(reset($gids));

            if (!$group) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'Community could not be loaded.'
                    ]]
                ]);

                exit;
            }

            // Only the owner or admin may see pending requests.
            $isAdmin = (strtolower(trim((string) $actorUsername)) === 'admin');
            $actorUid = null;

            if ($actorUsername !== '') {
                $uids = \Drupal::entityTypeManager()
                    ->getStorage('user')
                    ->getQuery()
                    ->condition('name', $actorUsername)
                    ->accessCheck(false)
                    ->execute();
                if (!empty($uids)) {
                    $actorUid = (int) reset($uids);
                }
            }

            if (!$isAdmin && (!$actorUid || $actorUid !== (int) $group->getOwnerId())) {

                http_response_code(403);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Forbidden',
                        'detail' => 'Only the community owner or admin can view join requests.'
                    ]]
                ]);

                exit;
            }

            $requests = \Drupal::entityTypeManager()
                ->getStorage('group_content')
                ->loadByProperties([
                    'type' => \Drupal::entityTypeManager()
                        ->getStorage('group_content_type')
                        ->getRelationshipTypeId(
                            $group->getGroupType()->id(),
                            'group_membership_request'
                        ),
                    'gid' => $group->id(),
                    'grequest_status' => 'pending',
                ]);

            $data = [];

            foreach ($requests as $request) {

                $requestUser = $request->get('entity_id')->entity;

                if (!$requestUser) {
                    continue;
                }

                $data[] = [
                    'request_id' => (int) $request->id(),
                    'user_uuid' => $requestUser->uuid(),
                    'user_id' => (int) $requestUser->id(),
                    'username' => $requestUser->getAccountName(),
                    'status' => $request->get('grequest_status')->value,
                    'created' => date('c', (int) $request->getCreatedTime()),
                ];

            }

            echo json_encode([
                'data' => $data,
                'meta' => ['count' => count($data)],
            ]);

            exit;
        }

        if ($action === 'group_image') {
            $groupUuid = trim((string) ($_GET['id'] ?? $_GET['group'] ?? ''));
            if ($groupUuid === '') {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing group', 'detail' => 'Community uuid is required.']]]);
                exit;
            }
            $profileImage = _groups_image_store()->get($groupUuid, null);
            echo json_encode([
                'id' => $groupUuid,
                'profile_image' => $profileImage ?: null,
            ]);
            exit;
        }


        // ------------------------------------------------
        // LOAD GROUPS
        // ------------------------------------------------

        $group_ids =
            $group_storage
                ->getQuery()
                ->accessCheck(false)
                ->sort(
                    'created',
                    'DESC'
                )
                ->execute();


        $groups =
            $group_storage
                ->loadMultiple(
                    $group_ids
                );


        $data = [];


        // ------------------------------------------------
        // LOOP GROUPS
        // ------------------------------------------------

        foreach ($groups as $group) {

            // ============================================
            // GROUP TYPE
            // Only TWO values are exposed to the frontend:
            // public and secret.
            //
            // Older Drupal records may contain "flexible".
            // "flexible" is treated as Public.
            // ============================================

            $groupType = 'public';

            if ($group->hasField('field_group_type')) {

                $field = $group->get('field_group_type');

                if (!$field->isEmpty()) {

                    // field_group_type is an entity reference to a
                    // "group_type" taxonomy term. Resolve the referenced
                    // term name to determine public vs secret.
                    $typeTerm = $field->entity;

                    if ($typeTerm) {

                        $termName = strtolower(
                            trim((string) $typeTerm->label())
                        );

                        if (
                            $termName === 'secret'
                        ) {

                            $groupType = 'secret';

                        }

                    }

                }

            }


            // ============================================
            // DESCRIPTION
            // ============================================

            $description =
                '';


            if (
                $group->hasField(
                    'field_group_description'
                )
            ) {

                $descriptionField =
                    $group->get(
                        'field_group_description'
                    );


                if (
                    !$descriptionField->isEmpty()
                ) {

                    $description =
                        (string)
                        $descriptionField->value;

                }

            }


            // ============================================
            // OWNER
            // ============================================

          // ============================================
// OWNER + CURRENT USER MEMBERSHIP
// ============================================

$ownerName = '';
$ownerAccountName = '';
$ownerUid = null;
$ownerUuid = null;

$isMember = false;

$currentUsername =
    trim(
        (string) (
            $_GET['username']
            ?? ''
        )
    );

$currentUid = null;


// --------------------------------------------
// GET OWNER
// --------------------------------------------

try {

    $owner =
        $group->getOwner();

    if ($owner) {

        $ownerName =
            $owner->getDisplayName();

        $ownerAccountName =
            $owner->getAccountName();

        $ownerUid =
            (int) $owner->id();

        $ownerUuid =
            $owner->uuid();

    }

} catch (\Throwable $ownerError) {

    \Drupal::logger('groups')->warning(
        'Owner lookup failed: @error',
        [
            '@error' =>
                $ownerError->getMessage()
        ]
    );

}


// --------------------------------------------
// RESOLVE CURRENT USER FROM USERNAME
// --------------------------------------------

if ($currentUsername !== '') {

    try {
        $resolvedCurrent = _groups_resolve_user(null, '', $currentUsername);
        if ($resolvedCurrent) {
            $currentUid = (int) $resolvedCurrent->id();
        }
    } catch (\Throwable $userError) {

        \Drupal::logger('groups')->warning(
            'Current user lookup failed: @error',
            [
                '@error' =>
                    $userError->getMessage()
            ]
        );

    }

}


// --------------------------------------------
// CHECK CURRENT USER MEMBERSHIP
// --------------------------------------------

if ($currentUid) {

    try {

        $members =
            $group->getMembers();

        foreach ($members as $member) {

            $memberAccount =
                $member->getUser();

            if (
                $memberAccount &&
                (int) $memberAccount->id()
                    === $currentUid
            ) {

                $isMember = true;

                break;

            }

        }

    } catch (\Throwable $memberError) {

        \Drupal::logger('groups')->warning(
            'Membership lookup failed: @error',
            [
                '@error' =>
                    $memberError->getMessage()
            ]
        );

    }

}

            try {

                $owner =
                    $group->getOwner();


                if ($owner) {

                    $ownerName =
                        $owner->getDisplayName();

                    $ownerAccountName =
                        $owner->getAccountName();

                    $ownerUid =
                        (int) $owner->id();

                    $ownerUuid =
                        $owner->uuid();

                }

            } catch (\Throwable $ownerError) {

                // Ignore owner error

            }


            // ============================================
            // CREATED DATE
            // ============================================

            $created =
                $group->getCreatedTime();


            $createdIso =
                $created
                    ? date(
                        'c',
                        $created
                    )
                    : null;


            // ============================================
            // RESPONSE DATA
            // ============================================

            $groupImage = _groups_image_store()->get($group->uuid(), null) ?: null;

$data[] = [

                'type' =>
                    'group--flexible_group',

                'id' =>
                    $group->uuid(),

                'groupType' =>
                    $groupType,

                'profile_image' =>
                    $groupImage,

                'ownerName' =>
                    $ownerName,

                'ownerAccountName' =>
                    $ownerAccountName,

                'creatorName' =>
                    $ownerName,

                'ownerUid' =>
                    $ownerUid,

                'ownerUuid' =>
    $ownerUuid,

'isMember' =>
    $isMember,

'member' =>
    $isMember,

'joined' =>
    $isMember,

'attributes' => [

                    'label' =>
                        $group->label(),

                    'groupType' =>
                        $groupType,

                    'field_group_type' => [

                        'value' =>
                            $groupType

                    ],

                    'field_group_description' => [

                        'value' =>
                            $description,

                        'format' =>
                            'basic_html'

                    ],

                    'profile_image' =>
                        $groupImage,

                    'created' =>
                        $createdIso

                ]

            ];

        }


        // ================================================
        // RESPONSE
        // ================================================

        echo json_encode([

            'data' =>
                $data,

            'meta' => [

                'count' =>
                    count($data)

            ]

        ]);

        exit;


    } catch (\Throwable $e) {

        http_response_code(500);

        \Drupal::logger(
            'groups'
        )->error(

            'Get communities failed: @error',

            [
                '@error' =>
                    $e->getMessage()
            ]

        );


        echo json_encode([

            'errors' => [[

                'title' =>
                    'Get Groups Error',

                'detail' =>
                    $e->getMessage()

            ]]

        ]);

        exit;

    }

}


// ======================================================
// POST
// ======================================================

if ($method === 'POST') {

    // ==================================================
    // READ JSON
    // ==================================================

    $rawInput =
        file_get_contents(
            'php://input'
        );


    $input =
        json_decode(
            $rawInput,
            true
        );


    if (
        !is_array($input)
    ) {

        $input =
            [];

    }

    if ($action === '' && !empty($input['action'])) {
        $action = trim((string) $input['action']);
    }


    // ==================================================
    // DELETE GROUP
    //
    // ADMIN:
    //     Can delete ANY group.
    //
    // EMPLOYEE:
    //     Can delete ONLY OWN group.
    // ==================================================

    if (
        $action === 'delete_group'
    ) {

        try {

            // --------------------------------------------
            // GROUP UUID
            // --------------------------------------------

            $groupUuid =
                $_GET['id']
                ??
                $input['id']
                ??
                '';


            if (
                $groupUuid === ''
            ) {

                http_response_code(400);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Missing group ID',

                        'detail' =>
                            'Group UUID is required.'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // CURRENT USER
            //
            // NOTE: This script only calls
            // $kernel->boot() + $kernel->preHandle(),
            // it never calls $kernel->handle(). Drupal's
            // authentication providers (cookie/session auth)
            // run on the kernel.request event, which is only
            // dispatched during $kernel->handle(). That means
            // \Drupal::currentUser() is NOT reliably populated
            // here — it will usually resolve to anonymous.
            //
            // So, same as create_group, we accept a
            // "username" from the client and resolve the uid
            // ourselves, falling back to currentUser() only
            // as a last resort.
            // --------------------------------------------

            $usernameParam =
                $_GET['username']
                ??
                $input['username']
                ??
                null;


            $currentUid =
                null;

            $username =
                '';


            if (
                $usernameParam
            ) {

                $user_storage =
                    \Drupal::entityTypeManager()
                        ->getStorage('user');


                $uids =
                    $user_storage
                        ->getQuery()
                        ->condition(
                            'name',
                            $usernameParam
                        )
                        ->accessCheck(false)
                        ->execute();


                if (
                    !empty($uids)
                ) {

                    $currentUid =
                        (int)
                        reset(
                            $uids
                        );


                    $username =
                        strtolower(
                            trim(
                                (string)
                                $usernameParam
                            )
                        );

                }

            }


            // --------------------------------------------
            // FALLBACK: try Drupal session user
            // (kept in case auth ever does run in this
            // context, e.g. different bootstrap setup)
            // --------------------------------------------

            if (
                !$currentUid
            ) {

                $sessionUser =
                    \Drupal::currentUser();


                if (
                    $sessionUser &&
                    $sessionUser->isAuthenticated()
                ) {

                    $currentUid =
                        (int)
                        $sessionUser->id();


                    $username =
                        strtolower(
                            trim(
                                $sessionUser
                                    ->getAccountName()
                            )
                        );

                }

            }


            if (
                !$currentUid
            ) {

                http_response_code(401);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Unauthorized',

                        'detail' =>
                            'You must be logged in.'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // ADMIN
            // --------------------------------------------

            $isAdmin =
                ($username === 'admin');


            // --------------------------------------------
            // LOAD GROUP
            // --------------------------------------------

            $group_storage =
                \Drupal::entityTypeManager()
                    ->getStorage(
                        'group'
                    );


            $groupIds =
                $group_storage
                    ->getQuery()
                    ->condition(
                        'uuid',
                        $groupUuid
                    )
                    ->accessCheck(false)
                    ->execute();


            if (
                empty($groupIds)
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'Community not found.'

                    ]]

                ]);

                exit;

            }


            $groupId =
                reset(
                    $groupIds
                );


            $group =
                $group_storage
                    ->load(
                        $groupId
                    );


            if (
                !$group
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'Community could not be loaded.'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // CREATOR UID
            // --------------------------------------------

            $creatorUid =
                (int)
                $group->getOwnerId();


            // --------------------------------------------
            // PERMISSION
            //
            // ADMIN  -> ANY GROUP
            // CREATOR -> OWN GROUP
            // --------------------------------------------

            if (
                !$isAdmin &&
                $creatorUid !== $currentUid
            ) {

                http_response_code(403);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Forbidden',

                        'detail' =>
                            'Only Admin or the community creator can delete this community.'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // DELETE
            // --------------------------------------------

            $label =
                $group->label();


            $group->delete();

            try {
                _groups_image_store()->delete($groupUuid);
            } catch (\Throwable $imgErr) {
                // Non-fatal cleanup.
            }


            // --------------------------------------------
            // RESPONSE
            // --------------------------------------------

            echo json_encode([

                'success' =>
                    true,

                'deleted' =>
                    true,

                'id' =>
                    $groupUuid,

                'label' =>
                    $label,

                'message' =>
                    'Community deleted successfully.'

            ]);

            exit;


        } catch (\Throwable $e) {

            \Drupal::logger(
                'groups'
            )->error(

                'DELETE GROUP ERROR: @error',

                [
                    '@error' =>
                        $e->getMessage()
                ]

            );


            http_response_code(500);

            echo json_encode([

                'errors' => [[

                    'title' =>
                        'Delete Group Error',

                    'detail' =>
                        $e->getMessage()

                ]]

            ]);

            exit;

        }

    }


    // ==================================================
    // CREATE GROUP
    // ==================================================

    if (
        $action === 'create_group'
    ) {

        try {

            // --------------------------------------------
            // DATA
            // --------------------------------------------

            $data =
                $input['data']
                ?? [];


            $attributes =
                $data['attributes']
                ?? [];


            // --------------------------------------------
            // NAME
            // --------------------------------------------

            $label =
                trim(
                    (string)
                    (
                        $attributes['label']
                        ?? ''
                    )
                );


            if (
                $label === ''
            ) {

                http_response_code(400);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Missing parameter',

                        'detail' =>
                            'Community name is required'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // DESCRIPTION
            // --------------------------------------------

            $desc =
                '';


            if (
                isset(
                    $attributes[
                        'field_group_description'
                    ]
                )
            ) {

                $descriptionValue =
                    $attributes[
                        'field_group_description'
                    ];


                if (
                    is_array(
                        $descriptionValue
                    )
                ) {

                    $desc =
                        (string)
                        (
                            $descriptionValue['value']
                            ?? ''
                        );

                } else {

                    $desc =
                        (string)
                        $descriptionValue;

                }

            }


            // =================================================
            // GROUP TYPE
            // Only public and secret are accepted.
            // =================================================

            $groupType =
                $attributes['groupType']
                ??
                $attributes['field_group_type']
                ??
                'public';

            if (is_array($groupType)) {

                $groupType =
                    $groupType['value']
                    ??
                    $groupType['name']
                    ??
                    'public';

            }

            $groupType = strtolower(
                trim((string) $groupType)
            );

            if (
                $groupType === 'secret' ||
                $groupType === 'secret_group'
            ) {

                $groupType = 'secret';

            } else {

                // public, flexible, flexible_group, open,
                // closed, empty, etc. are Public.
                $groupType = 'public';

            }


            // =================================================
            // OWNER
            // =================================================

            $username =
                $_GET['username']
                ?? null;


            $uid =
                null;


            if (
                $username
            ) {

                $user_storage =
                    \Drupal::entityTypeManager()
                        ->getStorage('user');


                $uids =
                    $user_storage
                        ->getQuery()
                        ->condition(
                            'name',
                            $username
                        )
                        ->accessCheck(false)
                        ->execute();


                if (
                    !empty($uids)
                ) {

                    $uid =
                        (int)
                        reset(
                            $uids
                        );

                }

            }


            // --------------------------------------------
            // CURRENT USER FALLBACK
            // --------------------------------------------

            if (
                !$uid
            ) {

                $uid =
                    (int)
                    \Drupal::currentUser()
                        ->id();

            }


            if (
                !$uid
            ) {

                $uid =
                    1;

            }


            // =================================================
            // GROUP STORAGE
            // =================================================

            $group_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('group');


            // =================================================
            // CREATE
            // =================================================

            $group =
                $group_storage->create([

                    'type' =>
                        'flexible_group',

                    'label' =>
                        $label,

                    'uid' =>
                        $uid,

                    'status' =>
                        1

                ]);


            // =================================================
            // DESCRIPTION
            // =================================================

            if (
                $group->hasField(
                    'field_group_description'
                )
            ) {

                $group->set(

                    'field_group_description',

                    [

                        'value' =>
                            $desc,

                        'format' =>
                            'basic_html'

                    ]

                );

            }


            // =================================================
            // GROUP TYPE
            // field_group_type is an entity reference to a
            // "group_type" taxonomy term (Public/Secret/...).
            // Resolve the requested public|secret value to the
            // matching term and store its reference. Also store
            // the visibility field so access controls work.
            // =================================================

            if ($group->hasField('field_group_type')) {

                $termName =
                    ($groupType === 'secret')
                        ? 'Secret'
                        : 'Public';

                $typeTermId =
                    null;

                try {

                    $term_storage =
                        \Drupal::entityTypeManager()
                            ->getStorage('taxonomy_term');

                    $termIds =
                        $term_storage
                            ->getQuery()
                            ->condition('vid', 'group_type')
                            ->condition('name', $termName)
                            ->accessCheck(false)
                            ->execute();

                    if (!empty($termIds)) {

                        $typeTermId =
                            (int) reset($termIds);

                    }

                } catch (\Throwable $termError) {

                    \Drupal::logger('groups')->warning(
                        'group type term lookup failed: @error',
                        ['@error' => $termError->getMessage()]
                    );

                }

                if ($typeTermId) {

                    $group->set(
                        'field_group_type',
                        ['target_id' => $typeTermId]
                    );

                }

            }

            // =================================================
            // VISIBILITY
            // field_flexible_group_visibility is a list_string:
            //   public   -> any logged-in user can see/join
            //   members  -> only group members (secret)
            // =================================================

            if ($group->hasField('field_flexible_group_visibility')) {

                $group->set(
                    'field_flexible_group_visibility',
                    ($groupType === 'secret')
                        ? 'members'
                        : 'public'
                );

            }


            // =================================================
            // SAVE
            // =================================================

            $profileImage = _groups_sanitize_image_url(
                $attributes['profile_image']
                ?? $attributes['avatar']
                ?? $attributes['field_group_image']
                ?? $input['profile_image']
                ?? ''
            );

            $group->save();

            if ($profileImage !== '') {
                try {
                    _groups_image_store()->set($group->uuid(), $profileImage);
                } catch (\Throwable $imgSaveErr) {
                    // Non-fatal image persistence warning.
                }
            }


            // =================================================
            // READ SAVED TYPE
            // Always return only public or secret to React.
            // =================================================

            $savedGroupType = 'public';

            if ($group->hasField('field_group_type')) {

                $savedField =
                    $group->get('field_group_type');

                if (!$savedField->isEmpty()) {

                    $savedTerm = $savedField->entity;

                    if ($savedTerm) {

                        $savedValue = strtolower(
                            trim((string) $savedTerm->label())
                        );

                        if ($savedValue === 'secret') {

                            $savedGroupType = 'secret';

                        } else {

                            // Flexible/Public/Open/Closed = Public.
                            $savedGroupType = 'public';

                        }

                    }

                }

            }


            // =================================================
            // ACTIVITY
            // =================================================

            try {

                $message_storage =
                    \Drupal::entityTypeManager()
                        ->getStorage(
                            'message'
                        );


                $activityText =
                    'Created community "' .
                    $label .
                    '"';


                $activity =
                    $message_storage->create([

                        'template' =>
                            'create_post_profile',

                        'uid' =>
                            $uid

                    ]);


                if (
                    $activity->hasField(
                        'field_activity_message'
                    )
                ) {

                    $activity->set(

                        'field_activity_message',

                        [

                            'value' =>
                                $activityText,

                            'format' =>
                                'basic_html'

                        ]

                    );

                }


                if (
                    $activity->hasField(
                        'field_activity_output'
                    )
                ) {

                    $activity->set(

                        'field_activity_output',

                        [

                            'value' =>
                                $activityText,

                            'format' =>
                                'basic_html'

                        ]

                    );

                }


                $activity->save();


            } catch (\Throwable $activityError) {

                \Drupal::logger(
                    'activity'
                )->error(

                    'Activity creation failed: @error',

                    [

                        '@error' =>
                            $activityError
                                ->getMessage()

                    ]

                );

            }


            // =================================================
            // ADD CREATOR (must succeed — creator is always a member)
            // =================================================

            try {

                $user =
                    \Drupal\user\Entity\User::load(
                        $uid
                    );


                if (!$user) {
                    throw new \RuntimeException(
                        'Creator user account could not be loaded.'
                    );
                }

                // Drupal Group may already have added the owner via
                // creator_membership; still ensure membership + manager role.
                if (!$group->getMember($user)) {
                    $roleIds = [];
                    try {
                        $groupTypeEntity = $group->getGroupType();
                        $preferred = [
                            'flexible_group-group_manager',
                            $groupTypeEntity->id() . '-group_manager',
                            $groupTypeEntity->id() . '-admin',
                        ];
                        $available = [];
                        foreach ($groupTypeEntity->getRoles() as $role) {
                            $available[] = $role->id();
                        }
                        foreach ($preferred as $rid) {
                            if (in_array($rid, $available, TRUE)) {
                                $roleIds = [$rid];
                                break;
                            }
                        }
                        if (!$roleIds) {
                            foreach ($available as $rid) {
                                if (
                                    str_ends_with($rid, '-group_manager')
                                    || str_ends_with($rid, '-admin')
                                ) {
                                    $roleIds = [$rid];
                                    break;
                                }
                            }
                        }
                    } catch (\Throwable $roleLookupError) {
                        $roleIds = [];
                    }

                    if ($roleIds) {
                        $group->addMember($user, ['group_roles' => $roleIds]);
                    } else {
                        $group->addMember($user);
                    }
                }

                // Reload membership check after add.
                if (!$group->getMember($user)) {
                    throw new \RuntimeException(
                        'Creator could not be added as a community member.'
                    );
                }

            } catch (\Throwable $creatorError) {

                \Drupal::logger('groups')->error(
                    'Creator membership failed: @error',
                    ['@error' => $creatorError->getMessage()]
                );

                http_response_code(500);
                echo json_encode([
                    'errors' => [[
                        'title' => 'Creator membership failed',
                        'detail' => $creatorError->getMessage(),
                    ]],
                ]);
                exit;

            }


            // =================================================
            // RESPONSE
            // =================================================

            $owner =
                $group->getOwner();


            echo json_encode([

                'data' => [

                    'type' =>
                        'group--flexible_group',

                    'id' =>
                        $group->uuid(),

                    'groupType' =>
                        $savedGroupType,

                    'ownerName' =>
                        $owner
                            ? $owner->getDisplayName()
                            : '',

                    'ownerAccountName' =>
                        $owner
                            ? $owner->getAccountName()
                            : '',

                    'creatorName' =>
                        $owner
                            ? $owner->getDisplayName()
                            : '',

                    'ownerUid' =>
                        $owner
                            ? (int) $owner->id()
                            : null,

                    'ownerUuid' =>
                        $owner
                            ? $owner->uuid()
                            : null,

                    'isMember' => true,
                    'joined' => true,
                    'member' => true,
                    'memberCount' => count($group->getMembers()),

                    'profile_image' => $profileImage !== '' ? $profileImage : null,

                    'attributes' => [

                        'label' =>
                            $group->label(),

                        'groupType' =>
                            $savedGroupType,

                        'field_group_type' => [

                            'value' =>
                                $savedGroupType

                        ],

                        'field_group_description' => [

                            'value' =>
                                $desc,

                            'format' =>
                                'basic_html'

                        ],

                        'isMember' => true,
                        'joined' => true,
                        'profile_image' => $profileImage !== '' ? $profileImage : null,

                    ]

                ]

            ]);

            exit;


        } catch (\Throwable $e) {

            http_response_code(500);

            \Drupal::logger(
                'groups'
            )->error(

                'CREATE GROUP ERROR: @error',

                [

                    '@error' =>
                        $e->getMessage()

                ]

            );


            echo json_encode([

                'errors' => [[

                    'title' =>
                        'Create Group Error',

                    'detail' =>
                        $e->getMessage()

                ]]

            ]);

            exit;

        }

    }


    // ==================================================
    // UPDATE GROUP PROFILE IMAGE
    // Owner, group manager, or admin can set or clear a
    // community profile image.
    // ==================================================

    if ($action === 'update_group_image') {

        try {
            $groupUuid = trim((string) ($_GET['id'] ?? $input['id'] ?? ''));
            if ($groupUuid === '') {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing group ID', 'detail' => 'Group UUID is required.']]]);
                exit;
            }

            $group_storage = \Drupal::entityTypeManager()->getStorage('group');
            $user_storage = \Drupal::entityTypeManager()->getStorage('user');
            $groupIds = $group_storage->getQuery()->condition('uuid', $groupUuid)->accessCheck(FALSE)->execute();
            if (empty($groupIds)) {
                http_response_code(404);
                echo json_encode(['errors' => [['title' => 'Not found', 'detail' => 'Community could not be found.']]]);
                exit;
            }
            $group = $group_storage->load(reset($groupIds));
            if (!$group) {
                http_response_code(404);
                echo json_encode(['errors' => [['title' => 'Not found', 'detail' => 'Community could not be loaded.']]]);
                exit;
            }

            $actorUsername = trim((string) ($_GET['actor'] ?? $input['actor'] ?? ''));
            $actorUid = (int) \Drupal::currentUser()->id();
            $actorAccountName = (string) \Drupal::currentUser()->getAccountName();
            if ($actorUsername !== '') {
                $actorUser = _groups_resolve_user(null, '', $actorUsername);
                if ($actorUser) {
                    $actorUid = (int) $actorUser->id();
                    $actorAccountName = (string) $actorUser->getAccountName();
                }
            }
            $isAdmin = in_array(strtolower($actorUsername), ['admin', 'administrator'], TRUE)
                || in_array(strtolower(trim($actorAccountName)), ['admin', 'administrator'], TRUE);
            if (!$isAdmin && $actorUid !== (int) $group->getOwnerId()) {
                $actorEntity = $actorUid > 0 ? $user_storage->load($actorUid) : null;
                $actorMember = $actorEntity ? $group->getMember($actorEntity) : FALSE;
                $isManager = FALSE;
                if ($actorMember) {
                    foreach ($actorMember->getRoles() as $role) {
                        $rid = $role->id();
                        if (str_ends_with($rid, '-group_manager') || str_ends_with($rid, '-admin')) {
                            $isManager = TRUE;
                            break;
                        }
                    }
                }
                if (!$isManager) {
                    http_response_code(403);
                    echo json_encode(['errors' => [['title' => 'Forbidden', 'detail' => 'Only the community owner or admin can update the profile image.']]]);
                    exit;
                }
            }

            $rawImg = $input['profile_image'] ?? $input['attributes']['profile_image'] ?? '';
            $profileImage = _groups_sanitize_image_url($rawImg);
            if (trim((string) $rawImg) !== '' && $profileImage === '') {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Invalid image', 'detail' => 'Please upload a valid image under 1 MB.']]]);
                exit;
            }

            if ($profileImage === '') {
                _groups_image_store()->delete($group->uuid());
            } else {
                _groups_image_store()->set($group->uuid(), $profileImage);
            }

            echo json_encode([
                'success' => TRUE,
                'id' => $group->uuid(),
                'profile_image' => $profileImage !== '' ? $profileImage : null,
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Update Image Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    // ==================================================
    // JOIN GROUP
    // ==================================================

    if (
        $action === 'join_group'
    ) {

        try {

            // --------------------------------------------
            // GROUP UUID
            // --------------------------------------------

            $gidUuid =
                $input['data']
                    ['relationships']
                    ['gid']
                    ['data']
                    ['id']
                ?? null;


            // --------------------------------------------
            // USER UUID
            // --------------------------------------------

            $userUuid =
                $input['data']
                    ['relationships']
                    ['entity_id']
                    ['data']
                    ['id']
                ?? null;


            if (
                !$gidUuid
            ) {

                http_response_code(400);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Missing group',

                        'detail' =>
                            'Group UUID is required'

                    ]]

                ]);

                exit;

            }


            if (
                !$userUuid
            ) {

                http_response_code(400);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Missing user',

                        'detail' =>
                            'User UUID is required'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // GROUP
            // --------------------------------------------

            $group_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('group');


            $gids =
                $group_storage
                    ->getQuery()
                    ->condition(
                        'uuid',
                        $gidUuid
                    )
                    ->accessCheck(false)
                    ->execute();


            if (
                empty($gids)
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'Group not found'

                    ]]

                ]);

                exit;

            }


            $gid =
                reset(
                    $gids
                );


            $group =
                $group_storage
                    ->load(
                        $gid
                    );


            if (
                !$group
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'Group could not be loaded'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // USER
            // --------------------------------------------

            $user_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('user');


            $uids =
                $user_storage
                    ->getQuery()
                    ->condition(
                        'uuid',
                        $userUuid
                    )
                    ->accessCheck(false)
                    ->execute();


            if (
                empty($uids)
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'User not found'

                    ]]

                ]);

                exit;

            }


            $uid =
                reset(
                    $uids
                );


            $user =
                $user_storage
                    ->load(
                        $uid
                    );


            if (
                !$user
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [[

                        'title' =>
                            'Not found',

                        'detail' =>
                            'User could not be loaded'

                    ]]

                ]);

                exit;

            }


            // --------------------------------------------
            // ALREADY A MEMBER?
            // --------------------------------------------

            if ($group->getMember($user)) {

                http_response_code(409);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Already a member',
                        'detail' => 'This user is already a member of the community.'
                    ]]
                ]);

                exit;
            }


            // --------------------------------------------
            // SECRET GROUP -> REQUEST FOR APPROVAL
            //
            // A secret community is not open to join. The
            // user is put into a pending request. The group
            // owner must approve it before they become a
            // member; if rejected they will not join.
            // --------------------------------------------

            if (_is_secret_group($group)) {

                // Prevent creating a duplicate pending request.
                $existingRequests =
                    \Drupal::entityTypeManager()
                        ->getStorage('group_content')
                        ->loadByProperties([
                            'type' => \Drupal::entityTypeManager()
                                ->getStorage('group_content_type')
                                ->getRelationshipTypeId(
                                    $group->getGroupType()->id(),
                                    'group_membership_request'
                                ),
                            'gid' => $group->id(),
                            'entity_id' => $user->id(),
                            'grequest_status' => 'pending',
                        ]);

                if (empty($existingRequests)) {

                    $request = \Drupal\group\Entity\GroupRelationship::create([
                        'type' => \Drupal::entityTypeManager()
                            ->getStorage('group_content_type')
                            ->getRelationshipTypeId(
                                $group->getGroupType()->id(),
                                'group_membership_request'
                            ),
                        'gid' => $group->id(),
                        'entity_id' => $user->id(),
                        'grequest_status' => \Drupal\grequest\Plugin\Group\Relation\GroupMembershipRequest::REQUEST_NEW,
                    ]);

                    // Apply the "create" transition so the request
                    // becomes "pending".
                    $statusItem = $request->get(
                        \Drupal\grequest\Plugin\Group\Relation\GroupMembershipRequest::STATUS_FIELD
                    )->first();

                    if ($statusItem->isTransitionAllowed('create')) {
                        $statusItem->applyTransitionById('create');
                    }

                    $request->save();
                }

                echo json_encode([
                    'status' => 'request_sent',
                    'request' => true,
                    'pending' => true,
                    'joined' => false,
                    'isMember' => false,
                    'member' => false,
                ]);

                exit;
            }


            // --------------------------------------------
            // PUBLIC GROUP -> DIRECT JOIN
            // --------------------------------------------

            $group->addMember($user);


            echo json_encode([
                'status' => 'joined',
                'joined' => true,
                'isMember' => true,
                'member' => true,
            ]);

            exit;


        } catch (\Throwable $e) {

            http_response_code(500);

            echo json_encode([

                'errors' => [[

                    'title' =>
                        'Join Error',

                    'detail' =>
                        $e->getMessage()

                ]]

            ]);

            exit;

        }

    }

// ==================================================
// ADD MEMBER (owner/admin direct add — no approval)
// ==================================================

if ($action === 'add_member') {

    try {

        $gidUuid =
            $input['data']['relationships']['gid']['data']['id']
            ?? $input['id']
            ?? $_GET['id']
            ?? null;

        $userUuid =
            $input['data']['relationships']['entity_id']['data']['id']
            ?? $input['user_uuid']
            ?? null;

        $actorUsername =
            $_GET['actor']
            ?? $input['actor']
            ?? '';

        if (!$gidUuid || !$userUuid) {
            http_response_code(400);
            echo json_encode([
                'errors' => [[
                    'title' => 'Missing parameters',
                    'detail' => 'Group UUID and user UUID are required.',
                ]],
            ]);
            exit;
        }

        $group_storage = \Drupal::entityTypeManager()->getStorage('group');
        $user_storage = \Drupal::entityTypeManager()->getStorage('user');

        $gids = $group_storage->getQuery()
            ->condition('uuid', $gidUuid)
            ->accessCheck(FALSE)
            ->execute();

        if (empty($gids)) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'Not found',
                    'detail' => 'Community not found.',
                ]],
            ]);
            exit;
        }

        $group = $group_storage->load(reset($gids));
        if (!$group) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'Not found',
                    'detail' => 'Community could not be loaded.',
                ]],
            ]);
            exit;
        }

        $users = $user_storage->loadByProperties(['uuid' => $userUuid]);
        $user = $users ? reset($users) : NULL;
        if (!$user) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'Not found',
                    'detail' => 'User not found.',
                ]],
            ]);
            exit;
        }

        // Resolve actor — must be owner or admin.
        $actorUid = (int) \Drupal::currentUser()->id();
        if ($actorUsername !== '') {
            $uids = $user_storage->getQuery()
                ->condition('name', $actorUsername)
                ->accessCheck(FALSE)
                ->execute();
            if (!empty($uids)) {
                $actorUid = (int) reset($uids);
            }
        }

        $isAdmin = (strtolower(trim((string) $actorUsername)) === 'admin')
            || (strtolower(trim((string) \Drupal::currentUser()->getAccountName())) === 'admin');

        if (!$isAdmin && $actorUid !== (int) $group->getOwnerId()) {
            // Also allow group managers who are already members with manager role.
            $actorUser = $user_storage->load($actorUid);
            $actorMember = $actorUser ? $group->getMember($actorUser) : FALSE;
            $isManager = FALSE;
            if ($actorMember) {
                foreach ($actorMember->getRoles() as $role) {
                    $rid = $role->id();
                    if (
                        str_ends_with($rid, '-group_manager')
                        || str_ends_with($rid, '-admin')
                    ) {
                        $isManager = TRUE;
                        break;
                    }
                }
            }
            if (!$isManager) {
                http_response_code(403);
                echo json_encode([
                    'errors' => [[
                        'title' => 'Forbidden',
                        'detail' => 'Only the community owner or admin can add members directly.',
                    ]],
                ]);
                exit;
            }
        }

        if ($group->getMember($user)) {
            echo json_encode([
                'status' => 'already_member',
                'joined' => TRUE,
                'isMember' => TRUE,
                'member' => TRUE,
                'pending' => FALSE,
            ]);
            exit;
        }

        $group->addMember($user);

        // Cancel any pending join request for this user.
        try {
            $request_storage = \Drupal::entityTypeManager()->getStorage('group_content');
            $plugin_id = 'group_membership_request';
            $type_id = \Drupal::entityTypeManager()
                ->getStorage('group_content_type')
                ->getRelationshipTypeId($group->getGroupType()->id(), $plugin_id);
            $pending = $request_storage->loadByProperties([
                'type' => $type_id,
                'gid' => $group->id(),
                'entity_id' => $user->id(),
                'grequest_status' => 'pending',
            ]);
            foreach ($pending as $req) {
                if (method_exists($req, 'get') && $req->hasField('grequest_status')) {
                    $req->set('grequest_status', 'rejected');
                    $req->save();
                } else {
                    $req->delete();
                }
            }
        } catch (\Throwable $pendingErr) {
            // Non-fatal — membership already added.
        }

        echo json_encode([
            'status' => 'joined',
            'joined' => TRUE,
            'isMember' => TRUE,
            'member' => TRUE,
            'pending' => FALSE,
        ]);
        exit;

    } catch (\Throwable $e) {

        http_response_code(500);
        echo json_encode([
            'errors' => [[
                'title' => 'Add Member Error',
                'detail' => $e->getMessage(),
            ]],
        ]);
        exit;
    }
}

// ==================================================
// LEAVE GROUP
// Any current member can leave the community.
// ==================================================

if (
    $action === 'leave_group'
) {

    try {

        // --------------------------------------------
        // GROUP UUID
        // --------------------------------------------

        $groupUuid =
            $_GET['id']
            ??
            $input['id']
            ??
            '';

        if (
            $groupUuid === ''
        ) {

            http_response_code(400);

            echo json_encode([
                'errors' => [[
                    'title' =>
                        'Missing group ID',

                    'detail' =>
                        'Group UUID is required.'
                ]]
            ]);

            exit;
        }


        // --------------------------------------------
        // RESOLVE USER (uid / uuid / username / session)
        // --------------------------------------------

        $usernameParam = trim((string) (
            $_GET['username']
            ?? $input['username']
            ?? ''
        ));
        $uidParam = $_GET['uid'] ?? $input['uid'] ?? null;
        $uuidParam = trim((string) ($_GET['user_uuid'] ?? $input['user_uuid'] ?? $input['uuid'] ?? ''));

        $user = _groups_resolve_user($uidParam, $uuidParam, $usernameParam);

        if (!$user) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'User not found',
                    'detail' => 'Employee could not be found.'
                ]]
            ]);
            exit;
        }

        $uid = (int) $user->id();


        // --------------------------------------------
        // FIND GROUP
        // --------------------------------------------

        $group_storage =
            \Drupal::entityTypeManager()
                ->getStorage('group');


        $groupIds =
            $group_storage
                ->getQuery()
                ->condition(
                    'uuid',
                    $groupUuid
                )
                ->accessCheck(false)
                ->execute();


        if (
            empty($groupIds)
        ) {

            http_response_code(404);

            echo json_encode([
                'errors' => [[
                    'title' =>
                        'Community not found',

                    'detail' =>
                        'Community could not be found.'
                ]]
            ]);

            exit;
        }


        $groupId =
            reset($groupIds);


        $group =
            $group_storage->load(
                $groupId
            );


        if (
            !$group
        ) {

            http_response_code(404);

            echo json_encode([
                'errors' => [[
                    'title' =>
                        'Community not found',

                    'detail' =>
                        'Community could not be loaded.'
                ]]
            ]);

            exit;
        }


        // --------------------------------------------
        // CHECK & REMOVE MEMBERSHIP
        // --------------------------------------------

        $membership = $group->getMember($user);
        $isMember = (bool) $membership;

        if (!$isMember) {
            foreach ($group->getMembers() as $member) {
                $memberUser = $member->getUser();
                if ($memberUser && (int) $memberUser->id() === $uid) {
                    $isMember = true;
                    break;
                }
            }
        }

        if (!$isMember) {
            http_response_code(400);
            echo json_encode([
                'errors' => [[
                    'title' => 'Not a member',
                    'detail' => 'This user is not a member of the community.'
                ]]
            ]);
            exit;
        }

        $owner = $group->getOwner();

        $group->removeMember($user);

        // Also delete any remaining membership / pending join request relationships for this user in the group.
        try {
            $relStorage = \Drupal::entityTypeManager()->hasDefinition('group_relationship')
                ? \Drupal::entityTypeManager()->getStorage('group_relationship')
                : (\Drupal::entityTypeManager()->hasDefinition('group_content')
                    ? \Drupal::entityTypeManager()->getStorage('group_content')
                    : null);
            if ($relStorage) {
                $rels = $relStorage->loadByProperties([
                    'gid' => $group->id(),
                    'entity_id' => $uid,
                ]);
                if (!empty($rels)) {
                    foreach ($rels as $rel) {
                        $pluginId = method_exists($rel, 'getPluginId') ? (string) $rel->getPluginId() : '';
                        if ($pluginId === '' || strpos($pluginId, 'group_membership') === 0) {
                            $rel->delete();
                        }
                    }
                }
            }
        } catch (\Throwable $relErr) {
            // Best-effort cleanup.
        }

        $group_storage->resetCache([$group->id()]);
        $reloadedGroup = $group_storage->load($group->id());
        $remainingMembers = $reloadedGroup ? count($reloadedGroup->getMembers()) : count($group->getMembers());

        // --------------------------------------------
        // RESPONSE
        // --------------------------------------------

        echo json_encode([

            'success' =>
                true,

            'left' =>
                true,

            'id' =>
                $groupUuid,

            'username' =>
                $usernameParam !== '' ? $usernameParam : (string) $user->getAccountName(),

            'group_title' =>
                (string) $group->label(),

            'memberCount' =>
                $remainingMembers,

            'owner_uid' =>
                $owner
                    ? (int) $owner->id()
                    : null,

            'owner_username' =>
                $owner
                    ? (string) $owner->getAccountName()
                    : '',

            'owner_name' =>
                $owner
                    ? (string) $owner->getDisplayName()
                    : '',

            'message' =>
                'You left the community.'

        ]);

        exit;


    } catch (\Throwable $e) {

        \Drupal::logger(
            'groups'
        )->error(

            'LEAVE GROUP ERROR: @error',

            [
                '@error' =>
                    $e->getMessage()
            ]

        );


        http_response_code(500);

        echo json_encode([
            'errors' => [[
                'title' =>
                    'Leave Group Error',

                'detail' =>
                    $e->getMessage()
            ]]
        ]);

        exit;
    }
}

// ==================================================
// REMOVE MEMBER
// Community owner, group manager, or admin can remove
// an active member (other than the community owner).
// ==================================================

if ($action === 'remove_member') {

    try {

        $groupUuid = trim((string) (
            $_GET['id']
            ?? $input['id']
            ?? ''
        ));

        if ($groupUuid === '') {
            http_response_code(400);
            echo json_encode([
                'errors' => [[
                    'title' => 'Missing group ID',
                    'detail' => 'Group UUID is required.',
                ]],
            ]);
            exit;
        }

        $group_storage = \Drupal::entityTypeManager()->getStorage('group');
        $user_storage = \Drupal::entityTypeManager()->getStorage('user');

        $groupIds = $group_storage->getQuery()
            ->condition('uuid', $groupUuid)
            ->accessCheck(FALSE)
            ->execute();

        if (empty($groupIds)) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'Community not found',
                    'detail' => 'Community could not be found.',
                ]],
            ]);
            exit;
        }

        $group = $group_storage->load(reset($groupIds));
        if (!$group) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'Community not found',
                    'detail' => 'Community could not be loaded.',
                ]],
            ]);
            exit;
        }

        $actorUsername = trim((string) ($_GET['actor'] ?? $input['actor'] ?? ''));
        $actorUid = (int) \Drupal::currentUser()->id();
        $actorAccountName = (string) \Drupal::currentUser()->getAccountName();

        if ($actorUsername !== '') {
            $actorUser = _groups_resolve_user(null, '', $actorUsername);
            if ($actorUser) {
                $actorUid = (int) $actorUser->id();
                $actorAccountName = (string) $actorUser->getAccountName();
            }
        }

        $isAdmin = in_array(strtolower($actorUsername), ['admin', 'administrator'], TRUE)
            || in_array(strtolower(trim($actorAccountName)), ['admin', 'administrator'], TRUE);

        if (!$isAdmin && $actorUid !== (int) $group->getOwnerId()) {
            $actorEntity = $actorUid > 0 ? $user_storage->load($actorUid) : null;
            $actorMember = $actorEntity ? $group->getMember($actorEntity) : FALSE;
            $isManager = FALSE;
            if ($actorMember) {
                foreach ($actorMember->getRoles() as $role) {
                    $rid = $role->id();
                    if (str_ends_with($rid, '-group_manager') || str_ends_with($rid, '-admin')) {
                        $isManager = TRUE;
                        break;
                    }
                }
            }
            if (!$isManager) {
                http_response_code(403);
                echo json_encode([
                    'errors' => [[
                        'title' => 'Forbidden',
                        'detail' => 'Only the community owner or admin can remove members.',
                    ]],
                ]);
                exit;
            }
        }

        $usernameParam = trim((string) ($_GET['username'] ?? $input['username'] ?? ''));
        $uidParam = $_GET['uid'] ?? $input['uid'] ?? null;
        $uuidParam = trim((string) ($_GET['user_uuid'] ?? $input['user_uuid'] ?? $input['uuid'] ?? ''));

        if ($usernameParam === '' && empty($uidParam) && $uuidParam === '') {
            http_response_code(400);
            echo json_encode([
                'errors' => [[
                    'title' => 'Missing member',
                    'detail' => 'Target member identifier is required.',
                ]],
            ]);
            exit;
        }

        $targetUser = _groups_resolve_user($uidParam, $uuidParam, $usernameParam);
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode([
                'errors' => [[
                    'title' => 'User not found',
                    'detail' => 'Member could not be found.',
                ]],
            ]);
            exit;
        }

        $targetUid = (int) $targetUser->id();
        if ($targetUid === (int) $group->getOwnerId()) {
            http_response_code(400);
            echo json_encode([
                'errors' => [[
                    'title' => 'Cannot remove owner',
                    'detail' => 'The community owner cannot be removed.',
                ]],
            ]);
            exit;
        }

        $group->removeMember($targetUser);

        try {
            $relStorage = \Drupal::entityTypeManager()->hasDefinition('group_relationship')
                ? \Drupal::entityTypeManager()->getStorage('group_relationship')
                : (\Drupal::entityTypeManager()->hasDefinition('group_content')
                    ? \Drupal::entityTypeManager()->getStorage('group_content')
                    : null);
            if ($relStorage) {
                $rels = $relStorage->loadByProperties([
                    'gid' => $group->id(),
                    'entity_id' => $targetUid,
                ]);
                if (!empty($rels)) {
                    foreach ($rels as $rel) {
                        $pluginId = method_exists($rel, 'getPluginId') ? (string) $rel->getPluginId() : '';
                        if ($pluginId === '' || strpos($pluginId, 'group_membership') === 0) {
                            $rel->delete();
                        }
                    }
                }
            }
        } catch (\Throwable $relErr) {
            // Best-effort cleanup.
        }

        $group_storage->resetCache([$group->id()]);
        $reloadedGroup = $group_storage->load($group->id());
        $remainingMembers = $reloadedGroup ? count($reloadedGroup->getMembers()) : count($group->getMembers());

        echo json_encode([
            'success' => TRUE,
            'removed' => TRUE,
            'id' => $groupUuid,
            'user_uuid' => $targetUser->uuid(),
            'username' => (string) $targetUser->getAccountName(),
            'memberCount' => $remainingMembers,
            'message' => 'Member removed from community.',
        ]);
        exit;

    } catch (\Throwable $e) {
        http_response_code(500);
        echo json_encode([
            'errors' => [[
                'title' => 'Remove Member Error',
                'detail' => $e->getMessage(),
            ]],
        ]);
        exit;
    }
}

    // ==================================================
    // APPROVE / REJECT JOIN REQUEST
    // Only the group owner (or admin) may approve or
    // reject a pending membership request for a secret
    // community. On approve the user becomes a member;
    // on reject the user does not join.
    // ==================================================

    if (
        $action === 'approve_join_request' ||
        $action === 'reject_join_request'
    ) {

        try {

            $groupUuid =
                $_GET['id']
                ??
                $input['id']
                ??
                $input['data']['relationships']['gid']['data']['id']
                ??
                '';

            // The user whose request is being decided.
            $targetUsername =
                $_GET['username']
                ??
                $input['username']
                ??
                $input['data']['relationships']['entity_id']['data']['id']
                ??
                '';

            // The owner/admin who is deciding.
            $actorUsername =
                $_GET['actor']
                ??
                $input['actor']
                ??
                $targetUsername
                ??
                '';

            if ($groupUuid === '' || $targetUsername === '') {

                http_response_code(400);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Missing parameters',
                        'detail' => 'Both group id and target username are required.'
                    ]]
                ]);

                exit;
            }

            $user_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('user');

            // Resolve actor (must be owner/admin).
            $actorUid = null;

            if ($actorUsername !== '') {

                $uids = $user_storage
                    ->getQuery()
                    ->condition('name', $actorUsername)
                    ->accessCheck(false)
                    ->execute();

                if (!empty($uids)) {
                    $actorUid = (int) reset($uids);
                }
            }

            if (!$actorUid) {
                $actorUid = (int) \Drupal::currentUser()->id();
            }

            $group_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('group');

            $gids = $group_storage
                ->getQuery()
                ->condition('uuid', $groupUuid)
                ->accessCheck(false)
                ->execute();

            if (empty($gids)) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'Community not found.'
                    ]]
                ]);

                exit;
            }

            $group = $group_storage->load(reset($gids));

            if (!$group) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'Community could not be loaded.'
                    ]]
                ]);

                exit;
            }

            // Only the group owner or an admin may decide.
            $isAdmin = (strtolower(trim((string) $actorUsername)) === 'admin');

            if (!$isAdmin && $actorUid !== (int) $group->getOwnerId()) {

                http_response_code(403);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Forbidden',
                        'detail' => 'Only the community owner or admin can approve or reject join requests.'
                    ]]
                ]);

                exit;
            }

            // Resolve the target user.
            $uids = $user_storage
                ->getQuery()
                ->condition('name', $targetUsername)
                ->accessCheck(false)
                ->execute();

            if (empty($uids)) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'User not found.'
                    ]]
                ]);

                exit;
            }

            $targetUid = reset($uids);
            $user = $user_storage->load($targetUid);

            if (!$user) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'User could not be loaded.'
                    ]]
                ]);

                exit;
            }

            // Find the pending request.
            $request_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('group_content');

            $requests = $request_storage->loadByProperties([
                'type' => \Drupal::entityTypeManager()
                    ->getStorage('group_content_type')
                    ->getRelationshipTypeId(
                        $group->getGroupType()->id(),
                        'group_membership_request'
                    ),
                'gid' => $group->id(),
                'entity_id' => $targetUid,
                'grequest_status' => 'pending',
            ]);

            if (empty($requests)) {

                http_response_code(404);

                echo json_encode([
                    'errors' => [[
                        'title' => 'Not found',
                        'detail' => 'No pending join request found for this user.'
                    ]]
                ]);

                exit;
            }

            $request = reset($requests);

            if ($action === 'approve_join_request') {

                // Make the user a member.
                if (!$group->getMember($user)) {
                    $group->addMember($user);
                }

                // Transition request to approved.
                $statusItem = $request->get(
                    \Drupal\grequest\Plugin\Group\Relation\GroupMembershipRequest::STATUS_FIELD
                )->first();

                if ($statusItem->isTransitionAllowed('approve')) {
                    $statusItem->applyTransitionById('approve');
                    $request->set('grequest_updated_by', $actorUid);
                    $request->save();
                }

                echo json_encode([
                    'success' => true,
                    'approved' => true,
                    'joined' => true,
                    'username' => $targetUsername,
                    'message' => 'Join request approved. The user is now a member.'
                ]);

                exit;
            }

            // REJECT
            $statusItem = $request->get(
                \Drupal\grequest\Plugin\Group\Relation\GroupMembershipRequest::STATUS_FIELD
            )->first();

            if ($statusItem->isTransitionAllowed('reject')) {
                $statusItem->applyTransitionById('reject');
                $request->set('grequest_updated_by', $actorUid);
                $request->save();
            }

            echo json_encode([
                'success' => true,
                'rejected' => true,
                'joined' => false,
                'username' => $targetUsername,
                'message' => 'Join request rejected. The user will not join the community.'
            ]);

            exit;

        } catch (\Throwable $e) {

            \Drupal::logger('groups')->error(
                'JOIN REQUEST DECISION ERROR: @error',
                ['@error' => $e->getMessage()]
            );

            http_response_code(500);

            echo json_encode([
                'errors' => [[
                    'title' => 'Join Request Decision Error',
                    'detail' => $e->getMessage()
                ]]
            ]);

            exit;
        }
    }


    // ==================================================
    // UNKNOWN POST ACTION
    // ==================================================

    http_response_code(400);

    echo json_encode([

        'errors' => [[

            'title' =>
                'Invalid action',

            'detail' =>
                'Unknown POST action'

        ]]

    ]);

    exit;

}


// ======================================================
// INVALID METHOD
// ======================================================

http_response_code(405);

echo json_encode([

    'errors' => [[

        'title' =>
            'Method not allowed',

        'detail' =>
            'Only GET and POST are supported'

    ]]

]);

exit;