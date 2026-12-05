<?php

// ======================================================
// CORS
// ======================================================

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';

$allowed_origins = [
    'http://172.30.0.190:8889',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
];

if (in_array($origin, $allowed_origins, true)) {
    header("Access-Control-Allow-Origin: $origin");
}

header('Access-Control-Allow-Credentials: true');

header(
    'Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS'
);

header(
    'Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Accept, X-Requested-With'
);

header('Content-Type: application/json');


// ======================================================
// OPTIONS
// ======================================================

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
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

    $autoloader = require 'autoload.php';

    $request = Request::createFromGlobals();

    $kernel = DrupalKernel::createFromRequest(
        $request,
        $autoloader,
        'prod'
    );

    $kernel->boot();
    $kernel->preHandle($request);

} catch (\Throwable $e) {

    http_response_code(500);

    echo json_encode([
        'errors' => [
            [
                'title' => 'Bootstrap Error',
                'detail' => $e->getMessage()
            ]
        ]
    ]);

    exit;
}


// ======================================================
// REQUEST
// ======================================================

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

$action = $_GET['action'] ?? '';


// ======================================================
// GET - LIST COMMUNITIES
// ======================================================

if ($method === 'GET') {

    try {

        $group_storage =
            \Drupal::entityTypeManager()
                ->getStorage('group');


        // ------------------------------------------------
        // LOAD GROUPS
        // ------------------------------------------------

        $group_ids =
            $group_storage
                ->getQuery()
                ->accessCheck(false)
                ->sort('created', 'DESC')
                ->execute();


        $groups =
            $group_storage
                ->loadMultiple($group_ids);


        $data = [];


        // ------------------------------------------------
        // LOOP GROUPS
        // ------------------------------------------------

        foreach ($groups as $group) {

            // ============================================
            // GROUP TYPE
            // ============================================

            $groupType = 'flexible';


            if (
                $group->hasField(
                    'field_group_type'
                )
            ) {

                $field =
                    $group->get(
                        'field_group_type'
                    );


                if (!$field->isEmpty()) {

                    $value =
                        $field->value;


                    if (
                        $value !== null &&
                        $value !== ''
                    ) {

                        $groupType =
                            strtolower(
                                trim(
                                    (string) $value
                                )
                            );

                    }

                }

            }


            // ============================================
            // NORMALIZE OLD VALUES
            // ============================================

            $typeMap = [

                'public_group' =>
                    'public',

                'open_group' =>
                    'open',

                'closed_group' =>
                    'closed',

                'secret_group' =>
                    'secret',

                'flexible_group' =>
                    'flexible'

            ];


            if (
                isset(
                    $typeMap[$groupType]
                )
            ) {

                $groupType =
                    $typeMap[$groupType];

            }


            // ============================================
            // VALID GROUP TYPES
            // ============================================

            $allowedTypes = [
                'public',
                'open',
                'closed',
                'secret',
                'flexible'
            ];


            if (
                !in_array(
                    $groupType,
                    $allowedTypes,
                    true
                )
            ) {

                $groupType =
                    'flexible';

            }


            // ============================================
            // DESCRIPTION
            // ============================================

            $description = '';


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

            $ownerName = '';

            $ownerUuid = null;


            try {

                $owner =
                    $group->getOwner();


                if ($owner) {

                    $ownerName =
                        $owner->getDisplayName();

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
                    ? date('c', $created)
                    : null;


            // ============================================
            // GROUP RESPONSE
            // ============================================

            $data[] = [

                'type' =>
                    'group--flexible_group',

                'id' =>
                    $group->uuid(),

                'groupType' =>
                    $groupType,

                'ownerName' =>
                    $ownerName,

                'ownerUuid' =>
                    $ownerUuid,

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

            'errors' => [

                [

                    'title' =>
                        'Get Groups Error',

                    'detail' =>
                        $e->getMessage()

                ]

            ]

        ]);

        exit;

    }

}


// ======================================================
// DELETE GROUP
// ADMIN = DELETE ANY GROUP
// EMPLOYEE = DELETE OWN GROUP ONLY
// ======================================================

if ($method === 'DELETE') {

    if ($action !== 'delete_group') {

        http_response_code(400);

        echo json_encode([
            'errors' => [[
                'title' =>
                    'Invalid action',

                'detail' =>
                    'Unknown DELETE action'
            ]]
        ]);

        exit;
    }


    try {

        // ------------------------------------------------
        // GROUP UUID
        // ------------------------------------------------

        $groupUuid =
            $_GET['id'] ?? '';


        if ($groupUuid === '') {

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


        // ------------------------------------------------
        // CURRENT USER
        // ------------------------------------------------

        $currentUser =
            \Drupal::currentUser();


        if (
            !$currentUser ||
            !$currentUser->isAuthenticated()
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


        $currentUid =
            (int) $currentUser->id();


        $username =
            strtolower(
                trim(
                    $currentUser->getAccountName()
                )
            );


        // ------------------------------------------------
        // ADMIN
        // ------------------------------------------------

        $isAdmin =
            ($username === 'admin');


        // ------------------------------------------------
        // LOAD GROUP
        // ------------------------------------------------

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


        if (empty($groupIds)) {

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
            reset($groupIds);


        $group =
            $group_storage
                ->load($groupId);


        if (!$group) {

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


        // ------------------------------------------------
        // GROUP CREATOR
        // ------------------------------------------------

        $creatorUid =
            (int) $group->getOwnerId();


        // ------------------------------------------------
        // PERMISSION
        //
        // ADMIN:
        //     Can delete ANY group.
        //
        // EMPLOYEE:
        //     Can delete ONLY own group.
        // ------------------------------------------------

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


        // ------------------------------------------------
        // DELETE
        // ------------------------------------------------

        $label =
            $group->label();


        $group->delete();


        // ------------------------------------------------
        // RESPONSE
        // ------------------------------------------------

        echo json_encode([

            'success' =>
                true,

            'deleted' =>
                true,

            'message' =>
                'Community deleted successfully.',

            'id' =>
                $groupUuid,

            'label' =>
                $label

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

            'errors' => [

                [

                    'title' =>
                        'Delete Group Error',

                    'detail' =>
                        $e->getMessage()

                ]

            ]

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

        $input = [];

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
                $input['data'] ?? [];


            $attributes =
                $data['attributes'] ?? [];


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

                    'errors' => [

                        [

                            'title' =>
                                'Missing parameter',

                            'detail' =>
                                'Community name is required'

                        ]

                    ]

                ]);

                exit;

            }


            // --------------------------------------------
            // DESCRIPTION
            // --------------------------------------------

            $desc = '';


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
            // =================================================

            $groupType =
                $attributes['groupType']
                ??
                $attributes['field_group_type']
                ??
                'flexible';


            if (
                is_array(
                    $groupType
                )
            ) {

                $groupType =
                    $groupType['value']
                    ??
                    $groupType['name']
                    ??
                    'flexible';

            }


            // --------------------------------------------
            // NORMALIZE
            // --------------------------------------------

            $groupType =
                strtolower(
                    trim(
                        (string)
                        $groupType
                    )
                );


            // --------------------------------------------
            // OLD VALUE SUPPORT
            // --------------------------------------------

            $typeMap = [

                'public_group' =>
                    'public',

                'open_group' =>
                    'open',

                'closed_group' =>
                    'closed',

                'secret_group' =>
                    'secret',

                'flexible_group' =>
                    'flexible'

            ];


            if (
                isset(
                    $typeMap[$groupType]
                )
            ) {

                $groupType =
                    $typeMap[$groupType];

            }


            // --------------------------------------------
            // VALIDATE
            // --------------------------------------------

            $allowedTypes = [

                'public',
                'open',
                'closed',
                'secret',
                'flexible'

            ];


            if (
                !in_array(
                    $groupType,
                    $allowedTypes,
                    true
                )
            ) {

                $groupType =
                    'flexible';

            }


            // =================================================
            // DEBUG LOG
            // =================================================

            \Drupal::logger(
                'groups'
            )->notice(

                'CREATE: @label | selected group type: @type',

                [

                    '@label' =>
                        $label,

                    '@type' =>
                        $groupType

                ]

            );


            // =================================================
            // OWNER
            // =================================================

            $username =
                $_GET['username']
                ?? null;


            $uid = null;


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
            // CURRENT USER
            // --------------------------------------------

            if (!$uid) {

                $uid =
                    (int)
                    \Drupal::currentUser()
                        ->id();

            }


            if (!$uid) {

                $uid = 1;

            }


            // =================================================
            // GROUP STORAGE
            // =================================================

            $group_storage =
                \Drupal::entityTypeManager()
                    ->getStorage('group');


            // =================================================
            // CREATE GROUP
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
            // =================================================

            if (
                $group->hasField(
                    'field_group_type'
                )
            ) {

                $group->set(
                    'field_group_type',
                    $groupType
                );

            } else {

                \Drupal::logger(
                    'groups'
                )->error(
                    'field_group_type field does not exist.'
                );

            }


            // =================================================
            // SAVE
            // =================================================

            $group->save();


            // =================================================
            // READ SAVED VALUE
            // =================================================

            $savedGroupType =
                $groupType;


            if (
                $group->hasField(
                    'field_group_type'
                )
            ) {

                $savedField =
                    $group->get(
                        'field_group_type'
                    );


                if (
                    !$savedField->isEmpty()
                ) {

                    $savedValue =
                        $savedField->value;


                    if (
                        $savedValue !== null &&
                        $savedValue !== ''
                    ) {

                        $savedGroupType =
                            strtolower(
                                trim(
                                    (string)
                                    $savedValue
                                )
                            );

                    }

                }

            }


            // =================================================
            // NORMALIZE SAVED VALUE
            // =================================================

            if (
                isset(
                    $typeMap[
                        $savedGroupType
                    ]
                )
            ) {

                $savedGroupType =
                    $typeMap[
                        $savedGroupType
                    ];

            }


            // =================================================
            // LOG
            // =================================================

            \Drupal::logger(
                'groups'
            )->notice(

                'SAVED: @label | saved group type: @type',

                [

                    '@label' =>
                        $label,

                    '@type' =>
                        $savedGroupType

                ]

            );


            // =================================================
            // ACTIVITY
            // =================================================

            try {

                $message_storage =
                    \Drupal::entityTypeManager()
                        ->getStorage('message');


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
            // ADD CREATOR
            // =================================================

            try {

                $user =
                    \Drupal\user\Entity\User::load(
                        $uid
                    );


                if (
                    $user
                ) {

                    $added =
                        false;


                    // ----------------------------------------
                    // TRY NORMAL ADMIN ROLE
                    // ----------------------------------------

                    try {

                        $groupTypeEntity =
                            $group
                                ->getGroupType();


                        $roles =
                            $groupTypeEntity
                                ->getRoles();


                        foreach (
                            $roles
                            as $role
                        ) {

                            $roleId =
                                $role->id();


                            if (
                                str_ends_with(
                                    $roleId,
                                    '-admin'
                                )
                            ) {

                                $group->addMember(
                                    $user,
                                    [
                                        'group_roles' =>
                                            [
                                                $roleId
                                            ]
                                    ]
                                );


                                $added =
                                    true;


                                break;

                            }

                        }

                    } catch (\Throwable $roleError) {

                        \Drupal::logger(
                            'groups'
                        )->warning(

                            'Admin role could not be assigned: @error',

                            [

                                '@error' =>
                                    $roleError
                                        ->getMessage()

                            ]

                        );

                    }


                    // ----------------------------------------
                    // FALLBACK
                    // ----------------------------------------

                    if (
                        !$added
                    ) {

                        try {

                            $group->addMember(
                                $user
                            );

                        } catch (\Throwable $memberError) {

                            \Drupal::logger(
                                'groups'
                            )->warning(

                                'Creator could not be added: @error',

                                [

                                    '@error' =>
                                        $memberError
                                            ->getMessage()

                                ]

                            );

                        }

                    }

                }

            } catch (\Throwable $creatorError) {

                \Drupal::logger(
                    'groups'
                )->warning(

                    'Creator membership failed: @error',

                    [

                        '@error' =>
                            $creatorError
                                ->getMessage()

                    ]

                );

            }


            // =================================================
            // RESPONSE
            // =================================================

            echo json_encode([

                'data' => [

                    'type' =>
                        'group--flexible_group',

                    'id' =>
                        $group->uuid(),

                    'groupType' =>
                        $savedGroupType,

                    'ownerName' =>
                        $group
                            ->getOwner()
                            ?->getDisplayName(),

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

                        ]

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

                'errors' => [

                    [

                        'title' =>
                            'Create Group Error',

                        'detail' =>
                            $e->getMessage()

                    ]

                ]

            ]);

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

                    'errors' => [

                        [

                            'title' =>
                                'Missing group',

                            'detail' =>
                                'Group UUID is required'

                        ]

                    ]

                ]);

                exit;

            }


            if (
                !$userUuid
            ) {

                http_response_code(400);

                echo json_encode([

                    'errors' => [

                        [

                            'title' =>
                                'Missing user',

                            'detail' =>
                                'User UUID is required'

                        ]

                    ]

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

                    'errors' => [

                        [

                            'title' =>
                                'Not found',

                            'detail' =>
                                'Group not found'

                        ]

                    ]

                ]);

                exit;

            }


            $gid =
                reset(
                    $gids
                );


            $group =
                $group_storage
                    ->load($gid);


            if (
                !$group
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [

                        [

                            'title' =>
                                'Not found',

                            'detail' =>
                                'Group could not be loaded'

                        ]

                    ]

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

                    'errors' => [

                        [

                            'title' =>
                                'Not found',

                            'detail' =>
                                'User not found'

                        ]

                    ]

                ]);

                exit;

            }


            $uid =
                reset(
                    $uids
                );


            $user =
                $user_storage
                    ->load($uid);


            if (
                !$user
            ) {

                http_response_code(404);

                echo json_encode([

                    'errors' => [

                        [

                            'title' =>
                                'Not found',

                            'detail' =>
                                'User could not be loaded'

                        ]

                    ]

                ]);

                exit;

            }


            // --------------------------------------------
            // ADD MEMBER
            // --------------------------------------------

            $group->addMember(
                $user
            );


            echo json_encode([

                'status' =>
                    'success'

            ]);

            exit;


        } catch (\Throwable $e) {

            http_response_code(500);

            echo json_encode([

                'errors' => [

                    [

                        'title' =>
                            'Join Error',

                        'detail' =>
                            $e->getMessage()

                    ]

                ]

            ]);

            exit;

        }

    }


    // ==================================================
    // UNKNOWN POST ACTION
    // ==================================================

    http_response_code(400);

    echo json_encode([

        'errors' => [

            [

                'title' =>
                    'Invalid action',

                'detail' =>
                    'Unknown POST action'

            ]

        ]

    ]);

    exit;

}


// ======================================================
// INVALID METHOD
// ======================================================

http_response_code(405);

echo json_encode([

    'errors' => [

        [

            'title' =>
                'Method not allowed',

            'detail' =>
                'Only GET, POST and DELETE are supported'

        ]

    ]

]);

exit;