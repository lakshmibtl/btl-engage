<?php
/**
 * notification_create_proxy.php
 *
 * Copy this file to your Drupal web root (same directory as notification_proxy.php).
 *
 * Creates a message entity with:
 *   - uid = recipient's uid (so notification_proxy.php returns it to the right user)
 *   - field_message_destination = 'notifications' (so the proxy includes it)
 *   - field_activity_message = the notification text
 *
 * Accepts:
 *   POST JSON: { data: { bundle, message, recipient_uid } }
 *   POST JSON: { data: { bundle, message, recipient_uuid } }
 *   (recipient_uid takes priority if both are provided)
 */

require_once __DIR__ . '/../openserver_bootstrap.php';

openserver_cors('POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'POST') {
    openserver_json(['error' => 'Only POST is supported'], 405);
    exit;
}

try {
    $actor_uid = (int) \Drupal::currentUser()->id();

    if ($actor_uid <= 0) {
        openserver_json(['error' => 'User is not logged in'], 401);
        exit;
    }

    $input = json_decode(file_get_contents('php://input'), TRUE);
    $data = $input['data'] ?? NULL;

    if (!$data) {
        openserver_json(['error' => 'Missing data'], 400);
        exit;
    }

    $bundle   = $data['bundle']   ?? '';
    $message  = $data['message']  ?? '';
    $recipient_uid = (int) ($data['recipient_uid'] ?? 0);

    if (!$bundle || !$message) {
        openserver_json(['error' => 'Missing bundle or message'], 400);
        exit;
    }

    /* If no integer uid provided, try resolving from UUID */
    if ($recipient_uid <= 0) {
        $recipient_uuid = $data['recipient_uuid'] ?? '';
        if (!empty($recipient_uuid)) {
            $users = \Drupal::entityTypeManager()
                ->getStorage('user')
                ->loadByProperties(['uuid' => $recipient_uuid]);
            $user = $users ? reset($users) : NULL;
            if ($user) {
                $recipient_uid = (int) $user->id();
            }
        }
    }

    if ($recipient_uid <= 0) {
        openserver_json(['error' => 'Missing or invalid recipient_uid / recipient_uuid'], 400);
        exit;
    }

    $storage = \Drupal::entityTypeManager()->getStorage('message');

    $message_entity = $storage->create([
        'bundle'                 => $bundle,
        'uid'                    => $recipient_uid,
        'field_activity_message' => [
            'value' => $message,
        ],
    ]);

    if ($message_entity->hasField('field_message_destination')) {
        $message_entity->set('field_message_destination', [
            ['value' => 'notifications'],
        ]);
    }

    $message_entity->save();

    openserver_json([
        'success' => TRUE,
        'mid'     => (string) $message_entity->id(),
        'uuid'    => (string) $message_entity->uuid(),
    ]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_notification_create_proxy')
        ->error('Notification create error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage()], 500);
}
