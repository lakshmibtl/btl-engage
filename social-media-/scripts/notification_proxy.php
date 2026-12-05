<?php
/**
 * notification_proxy.php
 *
 * REPLACE your existing notification_proxy.php with this updated version.
 * It now includes field_activity_message (the notification text) in the response.
 *
 * GET /notification_proxy.php
 * Returns notifications for the current logged-in user.
 */

require_once __DIR__ . '/../openserver_bootstrap.php';

openserver_cors('GET, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'GET') {
    openserver_json([
        'error' => 'Only GET is supported',
        'data' => []
    ], 405);
    exit;
}

try {

    $uid = (int) \Drupal::currentUser()->id();

    if ($uid <= 0) {
        openserver_json([
            'error' => 'User is not logged in',
            'data' => []
        ], 401);
        exit;
    }

    $storage = \Drupal::entityTypeManager()
        ->getStorage('message');

    $query = $storage->getQuery()
        ->accessCheck(FALSE)
        ->condition('uid', $uid)
        ->sort('created', 'DESC')
        ->range(0, 50);

    $ids = $query->execute();

    $data = [];

    if (!empty($ids)) {

        $messages = $storage->loadMultiple($ids);

        foreach ($messages as $message) {

            $bundle = $message->bundle();

            $created = 0;

            if ($message->hasField('created')) {
                $created = (int) $message->get('created')->value;
            }

            $isNotification = FALSE;

            if ($message->hasField('field_message_destination')) {

                $destinationItems =
                    $message->get('field_message_destination')->getValue();

                foreach ($destinationItems as $item) {

                    $value = '';

                    if (isset($item['value'])) {
                        $value = (string) $item['value'];
                    }

                    if (isset($item['target_id'])) {
                        $value = (string) $item['target_id'];
                    }

                    if ($value === 'notifications') {
                        $isNotification = TRUE;
                        break;
                    }
                }
            }

            if (
                $message->hasField('field_message_destination') &&
                !$isNotification
            ) {
                continue;
            }

            $context = '';

            if ($message->hasField('field_message_context')) {
                $context = (string)
                    $message->get('field_message_context')->value;
            }

            /* Read the notification text */
            $fieldMessage = '';

            if ($message->hasField('field_activity_message')) {
                $val = $message->get('field_activity_message')->getValue();
                if (is_array($val) && isset($val[0]['value'])) {
                    $fieldMessage = (string) $val[0]['value'];
                } elseif (is_string($val)) {
                    $fieldMessage = $val;
                }
            }

            $data[] = [
                'id' => (string) $message->uuid(),

                'type' => 'notification',

                'attributes' => [
                    'bundle'                  => $bundle,
                    'created'                 => date('c', $created),
                    'message_context'         => $context,
                    'recipient_uid'           => $uid,
                    'field_activity_message'  => $fieldMessage,
                    'unread'                  => TRUE,
                ],
            ];
        }
    }

    openserver_json([
        'data' => $data
    ]);

}
catch (\Throwable $e) {

    \Drupal::logger('openserver_notification_proxy')
        ->error(
            'Notification error: @message',
            [
                '@message' => $e->getMessage(),
            ]
        );

    openserver_json([
        'error' => $e->getMessage(),
        'data' => []
    ], 500);
}
