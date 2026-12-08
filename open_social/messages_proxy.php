<?php

require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors('GET, POST, PATCH, DELETE, OPTIONS');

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
    // Fall back to the authenticated Drupal session user when username is missing/empty.
    if (!$username || !trim((string) $username)) {
        $account = \Drupal::currentUser();
        if ($account && $account->isAuthenticated()) {
            $username = $account->getAccountName();
        }
    }
    if (!$username || !trim((string) $username)) {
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

// POST / PATCH / DELETE Actions
if ($method === 'POST' || $method === 'PATCH' || $method === 'DELETE') {
    $input = json_decode(file_get_contents('php://input'), true) ?? [];
    if ($action === '' && $method === 'PATCH') {
        $action = 'edit_message';
    } elseif ($action === '' && $method === 'DELETE') {
        $action = 'delete_message';
    }

    // ACTION: Edit message
    if ($action === 'edit_message') {
        try {
            $account = \Drupal::currentUser();
            if (!$account || !$account->isAuthenticated()) {
                http_response_code(401);
                echo json_encode(['errors' => [['title' => 'Unauthorized', 'detail' => 'Authentication required']]]);
                exit;
            }

            $msgId = $_GET['id'] ?? $input['id'] ?? $input['data']['id'] ?? null;
            $newText = trim((string) ($input['text'] ?? $input['message'] ?? $input['data']['attributes']['message']['value'] ?? ''));

            if (!$msgId || !is_numeric($msgId)) {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing parameter', 'detail' => 'Message ID is required']]]);
                exit;
            }
            if ($newText === '') {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Invalid message', 'detail' => 'Message text cannot be empty']]]);
                exit;
            }

            $msg_storage = \Drupal::entityTypeManager()->getStorage('private_message');
            $msg = $msg_storage->load((int) $msgId);
            if (!$msg) {
                http_response_code(404);
                echo json_encode(['errors' => [['title' => 'Not found', 'detail' => 'Message not found']]]);
                exit;
            }

            $actingUid = (int) $account->id();
            $ownerUid = (int) $msg->getOwnerId();
            $isAdmin = $account->hasRole('administrator') || $account->hasPermission('administer private messages');
            if ($ownerUid !== $actingUid && !$isAdmin) {
                http_response_code(403);
                echo json_encode(['errors' => [['title' => 'Forbidden', 'detail' => 'You can only edit your own messages']]]);
                exit;
            }

            $msg->set('message', [
                'value' => $newText,
                'format' => 'basic_html',
            ]);
            $msg->save();

            echo json_encode([
                'status' => 'updated',
                'data' => [
                    'type' => 'private_message--private_message',
                    'id' => (string) $msg->id(),
                    'text' => $newText,
                ],
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Edit Message Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    // ACTION: Delete message
    if ($action === 'delete_message') {
        try {
            $account = \Drupal::currentUser();
            if (!$account || !$account->isAuthenticated()) {
                http_response_code(401);
                echo json_encode(['errors' => [['title' => 'Unauthorized', 'detail' => 'Authentication required']]]);
                exit;
            }

            $msgId = $_GET['id'] ?? $input['id'] ?? $input['data']['id'] ?? null;
            $threadId = $_GET['thread_id'] ?? $input['thread_id'] ?? null;

            if (!$msgId || !is_numeric($msgId)) {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing parameter', 'detail' => 'Message ID is required']]]);
                exit;
            }

            $msg_storage = \Drupal::entityTypeManager()->getStorage('private_message');
            $msg = $msg_storage->load((int) $msgId);
            if (!$msg) {
                http_response_code(404);
                echo json_encode(['errors' => [['title' => 'Not found', 'detail' => 'Message not found']]]);
                exit;
            }

            $actingUid = (int) $account->id();
            $ownerUid = (int) $msg->getOwnerId();
            $isAdmin = $account->hasRole('administrator') || $account->hasPermission('administer private messages');
            if ($ownerUid !== $actingUid && !$isAdmin) {
                http_response_code(403);
                echo json_encode(['errors' => [['title' => 'Forbidden', 'detail' => 'You can only delete your own messages']]]);
                exit;
            }

            // Detach message reference from any private_message_thread so thread loads cleanly.
            $thread_storage = \Drupal::entityTypeManager()->getStorage('private_message_thread');
            $tids = [];
            if ($threadId && is_numeric($threadId)) {
                $tids[] = (int) $threadId;
            } else {
                $tids = $thread_storage->getQuery()
                    ->condition('private_messages', (int) $msgId)
                    ->accessCheck(FALSE)
                    ->execute();
            }
            if (!empty($tids)) {
                $threads = $thread_storage->loadMultiple($tids);
                foreach ($threads as $thread) {
                    $items = $thread->get('private_messages');
                    $changed = FALSE;
                    for ($idx = count($items) - 1; $idx >= 0; $idx--) {
                        if ((int) ($items->get($idx)->target_id ?? 0) === (int) $msgId) {
                            $items->removeItem($idx);
                            $changed = TRUE;
                        }
                    }
                    if ($changed) {
                        $thread->set('updated', time());
                        $thread->save();
                    }
                }
            }

            $msg->delete();

            echo json_encode([
                'status' => 'deleted',
                'id' => (string) $msgId,
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Delete Message Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

    // ACTION: Delete thread / conversation
    if ($action === 'delete_thread') {
        try {
            $account = \Drupal::currentUser();
            if (!$account || !$account->isAuthenticated()) {
                http_response_code(401);
                echo json_encode(['errors' => [['title' => 'Unauthorized', 'detail' => 'Authentication required']]]);
                exit;
            }

            $actingUid = (int) $account->id();
            $isAdmin = $account->hasRole('administrator') || $account->hasPermission('administer private messages');
            $thread_storage = \Drupal::entityTypeManager()->getStorage('private_message_thread');
            $msg_storage = \Drupal::entityTypeManager()->getStorage('private_message');

            $tids = [];
            if (!empty($input['thread_ids']) && is_array($input['thread_ids'])) {
                foreach ($input['thread_ids'] as $tid) {
                    if (is_numeric($tid)) $tids[] = (int) $tid;
                }
            }
            $singleTid = $_GET['thread_id'] ?? $input['thread_id'] ?? null;
            if ($singleTid && is_numeric($singleTid)) {
                $tids[] = (int) $singleTid;
            }
            if (empty($tids)) {
                $recipientUid = resolve_uid($input['recipient_id'] ?? null);
                if ($recipientUid) {
                    $found = $thread_storage->getQuery()
                        ->condition('members', $actingUid)
                        ->condition('members', $recipientUid)
                        ->accessCheck(FALSE)
                        ->execute();
                    foreach ($found as $tid) {
                        $tids[] = (int) $tid;
                    }
                }
            }
            $tids = array_values(array_unique(array_filter($tids)));

            if (empty($tids)) {
                http_response_code(400);
                echo json_encode(['errors' => [['title' => 'Missing parameter', 'detail' => 'thread_id is required']]]);
                exit;
            }

            $deletedIds = [];
            foreach ($thread_storage->loadMultiple($tids) as $thread) {
                $isMember = FALSE;
                foreach ($thread->get('members') as $m) {
                    if ($m->entity && (int) $m->entity->id() === $actingUid) {
                        $isMember = TRUE;
                        break;
                    }
                }
                if (!$isMember && !$isAdmin) {
                    continue;
                }

                $msgIdsToDelete = [];
                foreach ($thread->get('private_messages') as $pm) {
                    if ($pm->target_id) {
                        $msgIdsToDelete[] = (int) $pm->target_id;
                    }
                }
                $deletedIds[] = (string) $thread->id();
                $thread->delete();
                if (!empty($msgIdsToDelete)) {
                    $msgEntities = $msg_storage->loadMultiple($msgIdsToDelete);
                    if (!empty($msgEntities)) {
                        $msg_storage->delete($msgEntities);
                    }
                }
            }

            echo json_encode([
                'status' => 'deleted',
                'thread_ids' => $deletedIds,
            ]);
            exit;
        } catch (\Throwable $e) {
            http_response_code(500);
            echo json_encode(['errors' => [['title' => 'Delete Thread Error', 'detail' => $e->getMessage()]]]);
            exit;
        }
    }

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

            // Near-instant notify via socket.io realtime service (best-effort).
            try {
                $member_names = [];
                $from_username = '';
                $message_text = '';
                $msg_storage = \Drupal::entityTypeManager()->getStorage('private_message');
                $user_storage = \Drupal::entityTypeManager()->getStorage('user');

                foreach ($thread->get('members') as $m) {
                    if ($m->entity) {
                        $member_names[] = $m->entity->getAccountName();
                    }
                }

                $first_msg_id = $message_ids[0] ?? NULL;
                if ($first_msg_id) {
                    $msg_entity = $msg_storage->load($first_msg_id);
                    if ($msg_entity) {
                        $message_text = (string) ($msg_entity->get('message')->value ?? '');
                        $owner = $msg_entity->getOwner();
                        if ($owner) {
                            $from_username = $owner->getAccountName();
                        }
                    }
                }

                $payload = json_encode([
                    'threadId' => (string) $thread->id(),
                    'messageId' => $first_msg_id !== NULL ? (string) $first_msg_id : NULL,
                    'text' => $message_text,
                    'fromUsername' => $from_username,
                    'memberUsernames' => array_values(array_unique($member_names)),
                    'created' => date('c'),
                ]);
                $secret = getenv('REALTIME_INTERNAL_SECRET') ?: 'engage-realtime-secret-v1';
                $ctx = stream_context_create([
                    'http' => [
                        'method' => 'POST',
                        'header' => "Content-Type: application/json\r\nX-Realtime-Secret: {$secret}\r\n",
                        'content' => $payload,
                        'timeout' => 1,
                        'ignore_errors' => TRUE,
                    ],
                ]);
                @file_get_contents('http://127.0.0.1:8893/internal/emit', FALSE, $ctx);
            } catch (\Throwable $emitErr) {
                // Never fail the message save if realtime is down.
            }

            // In-app notification for every recipient except the sender.
            try {
                $preview = $message_text !== '' ? $message_text : 'sent you a message';
                if (function_exists('mb_strlen') && mb_strlen($preview) > 80) {
                    $preview = mb_substr($preview, 0, 77) . '...';
                } elseif (strlen($preview) > 80) {
                    $preview = substr($preview, 0, 77) . '...';
                }
                foreach ($thread->get('members') as $m) {
                    $member = $m->entity ?? NULL;
                    if (!$member) {
                        continue;
                    }
                    $memberName = $member->getAccountName();
                    if ($from_username && strcasecmp($memberName, $from_username) === 0) {
                        continue;
                    }
                    $text = ($from_username ?: 'Someone') . ' sent you a message: "' . $preview . '"';
                    openserver_notify_user((int) $member->id(), $memberName, $text, 'private_message');
                }
            } catch (\Throwable $notifyErr) {
                // Message already saved.
            }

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
