<?php

$allowedOrigins = [
    'http://172.30.0.190:8890',
    'http://172.30.0.190:8889',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8889',
    'http://127.0.0.1:8889',
];

$requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';

if (in_array($requestOrigin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $requestOrigin);
    header('Access-Control-Allow-Credentials: true');
}

header('Vary: Origin');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Accept, X-CSRF-Token');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

ini_set('display_errors', 1);
ini_set('display_startup_errors', 1);
error_reporting(E_ALL);

// Bootstrap Drupal
use Drupal\Core\DrupalKernel;
use Symfony\Component\HttpFoundation\Request;

try {
    $autoloader = require_once 'autoload.php';
    $request = Request::createFromGlobals();
    $kernel = DrupalKernel::createFromRequest($request, $autoloader, 'prod');
    $kernel->boot();
    $kernel->preHandle($request);
} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['errors' => [['title' => 'Bootstrap Error', 'detail' => $e->getMessage()]]]);
    exit;
}

// Helper to resolve UUID/numeric ID to numeric UID
function resolve_uid($id) {
    if (!$id) return null;
    if (is_numeric($id)) return (int)$id;
    try {
        $user_storage = \Drupal::entityTypeManager()->getStorage('user');
        $uids = $user_storage->getQuery()
            ->condition('uuid', $id)
            ->accessCheck(FALSE)
            ->execute();
        return !empty($uids) ? (int)reset($uids) : null;
    } catch (\Throwable $e) {
        return null;
    }
}

// Helper to get UUID of a user from numeric UID
function get_user_uuid($uid) {
    if (!$uid) return '';
    try {
        $user = \Drupal\user\Entity\User::load($uid);
        return $user ? $user->uuid() : '';
    } catch (\Throwable $e) {
        return '';
    }
}

header('Content-Type: application/json');

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';

// 1. GET ALL THREADS/CONVERSATIONS (GET)
if ($method === 'GET') {
    $username = $_GET['username'] ?? null;
    if (!$username) {
        http_response_code(400);
        echo json_encode(['errors' => [['title' => 'Missing parameter', 'detail' => 'username parameter is required']]]);
        exit;
    }

    try {
        $user_storage = \Drupal::entityTypeManager()->getStorage('user');
        $uids = $user_storage->getQuery()
            ->condition('name', $username)
            ->accessCheck(FALSE)
            ->execute();

        if (empty($uids)) {
            echo json_encode(['data' => [], 'included' => []]);
            exit;
        }

        $my_uid = (int)reset($uids);

        $thread_storage = \Drupal::entityTypeManager()->getStorage('private_message_thread');
        $query = $thread_storage->getQuery()
            ->condition('members', $my_uid)
            ->accessCheck(FALSE)
            ->sort('updated', 'DESC');
        $tids = $query->execute();

        if (empty($tids)) {
            echo json_encode(['data' => [], 'included' => []]);
            exit;
        }

        $threads = $thread_storage->loadMultiple($tids);
        $data = [];
        $included = [];
        $user_cache = [];

        // Preload self info
        $my_user = $user_storage->load($my_uid);
        if ($my_user) {
            $user_cache[$my_uid] = [
                'name' => $my_user->getAccountName(),
                'display_name' => $my_user->getDisplayName(),
                'uuid' => $my_user->uuid()
            ];
            $included[] = [
                'type' => 'user--user',
                'id' => $my_user->uuid(),
                'attributes' => [
                    'name' => $my_user->getAccountName(),
                    'display_name' => $my_user->getDisplayName(),
                ]
            ];
        }

        foreach ($threads as $thread) {
            $member_uids = [];
            foreach ($thread->get('members') as $m) {
                if ($m->entity) {
                    $m_uid = (int)$m->entity->id();
                    $member_uids[] = $m_uid;

                    if (!isset($user_cache[$m_uid])) {
                        $user_cache[$m_uid] = [
                            'name' => $m->entity->getAccountName(),
                            'display_name' => $m->entity->getDisplayName(),
                            'uuid' => $m->entity->uuid()
                        ];
                        $included[] = [
                            'type' => 'user--user',
                            'id' => $m->entity->uuid(),
                            'attributes' => [
                                'name' => $m->entity->getAccountName(),
                                'display_name' => $m->entity->getDisplayName(),
                            ]
                        ];
                    }
                }
            }

            $message_references = [];
            foreach ($thread->get('private_messages') as $pm) {
                if ($pm->entity) {
                    $pm_id = $pm->entity->id();
                    $owner_uid = (int)$pm->entity->getOwnerId();

                    // Make sure owner info is cached/included
                    if ($owner_uid && !isset($user_cache[$owner_uid])) {
                        $owner_user = $user_storage->load($owner_uid);
                        if ($owner_user) {
                            $user_cache[$owner_uid] = [
                                'name' => $owner_user->getAccountName(),
                                'display_name' => $owner_user->getDisplayName(),
                                'uuid' => $owner_user->uuid()
                            ];
                            $included[] = [
                                'type' => 'user--user',
                                'id' => $owner_user->uuid(),
                                'attributes' => [
                                    'name' => $owner_user->getAccountName(),
                                    'display_name' => $owner_user->getDisplayName(),
                                ]
                            ];
                        }
                    }

                    $owner_uuid = isset($user_cache[$owner_uid]) ? $user_cache[$owner_uid]['uuid'] : '';

                    $message_references[] = [
                        'type' => 'private_message--private_message',
                        'id' => $pm_id
                    ];

                    $included[] = [
                        'type' => 'private_message--private_message',
                        'id' => $pm_id,
                        'attributes' => [
                            'message' => [
                                'value' => $pm->entity->get('message')->value,
                            ],
                            'created' => date('c', $pm->entity->get('created')->value),
                        ],
                        'relationships' => [
                          'owner' => [
                            'data' => [
                              'type' => 'user--user',
                              'id' => $owner_uuid,
                            ]
                          ]
                        ]
                    ];
                }
            }

            $data[] = [
                'type' => 'private_message_thread--private_message_thread',
                'id' => $thread->id(),
                'attributes' => [
                    'updated' => date('c', $thread->get('updated')->value),
                ],
                'relationships' => [
                    'members' => [
                        'data' => array_map(function($uid) use ($user_cache) {
                            $uuid = isset($user_cache[$uid]) ? $user_cache[$uid]['uuid'] : '';
                            return ['type' => 'user--user', 'id' => $uuid];
                        }, $member_uids)
                    ],
                    'private_messages' => [
                        'data' => $message_references
                    ]
                ]
            ];
        }

        echo json_encode([
            'data' => $data,
            'included' => $included
        ]);
        exit;
    } catch (\Throwable $e) {
        http_response_code(500);
        echo json_encode(['errors' => [['title' => 'GET Error', 'detail' => $e->getMessage()]]]);
        exit;
    }
}

// POST Actions
if ($method === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true) ?? [];

    // ACTION: Create thread
    if ($action === 'create_thread') {
        try {
            $thread_storage = \Drupal::entityTypeManager()->getStorage('private_message_thread');
            $members_data = $input['data']['relationships']['members']['data'] ?? [];
            $member_uids = [];
            foreach ($members_data as $m) {
                $uid = resolve_uid($m['id']);
                if ($uid) {
                    $member_uids[] = $uid;
                }
            }

            if (empty($member_uids)) {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Invalid members', 'detail' => 'Could not resolve any member UIDs']]]);
                exit;
            }

            // Check if thread already exists with these exact members
            $query = $thread_storage->getQuery()->accessCheck(FALSE);
            foreach ($member_uids as $m_uid) {
                $query->condition('members', $m_uid);
            }
            $tids = $query->execute();

            if (!empty($tids)) {
                $thread = $thread_storage->load(reset($tids));
            } else {
                $thread = $thread_storage->create([
                    'members' => $member_uids,
                ]);
                $thread->save();
            }

            echo json_encode([
                'data' => [
                    'type' => 'private_message_thread--private_message_thread',
                    'id' => $thread->id(),
                ]
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Create Thread Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    // ACTION: Create message
    if ($action === 'create_message') {
        try {
            $msg_storage = \Drupal::entityTypeManager()->getStorage('private_message');
            $owner_id = resolve_uid($input['data']['relationships']['owner']['data']['id'] ?? null);
            $message_value = $input['data']['attributes']['message']['value'] ?? '';

            $msg = $msg_storage->create([
                'message' => [
                    'value' => $message_value,
                    'format' => 'basic_html',
                ],
                'owner' => $owner_id ?: 1,
            ]);
            $msg->save();

            echo json_encode([
                'data' => [
                    'type' => 'private_message--private_message',
                    'id' => $msg->id(),
                ]
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Create Message Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    // ACTION: Add message to thread
    if ($action === 'add_message_to_thread') {
        try {
            $thread_id = $_GET['thread_id'] ?? null;
            if (!$thread_id) {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing parameter', 'detail' => 'thread_id parameter is required']]]);
                exit;
            }

            $messages_data = $input['data'] ?? [];
            $message_ids = [];
            foreach ($messages_data as $m) {
                $message_ids[] = (int)$m['id'];
            }

            $thread_storage = \Drupal::entityTypeManager()->getStorage('private_message_thread');
            $thread = $thread_storage->load($thread_id);
            if (!$thread) {
                http_response_code(404);
                echo json_encode(['errors' => [['title' => 'Not found', 'detail' => 'Thread not found']]]);
                exit;
            }

            foreach ($message_ids as $msg_id) {
                $thread->get('private_messages')->appendItem(['target_id' => $msg_id]);
            }
            $thread->set('updated', time());
            $thread->save();

            echo json_encode(['status' => 'success']);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Add Message to Thread Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    http_response_code(400);
    echo json_encode(['errors' => [['title' => 'Bad Action', 'detail' => 'Unknown action: ' . $action]]]);
    exit;
}

http_response_code(405);
echo json_encode(['errors' => [['title' => 'Method Not Allowed', 'detail' => "Method $method is not supported"]]]);
