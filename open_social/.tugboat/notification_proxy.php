<?php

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

    /*
     * Current logged-in Drupal user.
     */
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

    /*
     * IMPORTANT:
     *
     * In your Drupal database, the message UID is the
     * notification recipient.
     *
     * We confirmed:
     *
     * MID = 40
     * BUNDLE = create_like_node_or_post
     * UID = 1
     *
     * UID 1 = admin
     *
     * Therefore when admin is logged in, this message
     * must be returned.
     */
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

            /*
             * Only messages intended for notifications.
             */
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

            /*
             * If the destination field does not exist,
             * still allow the message.
             */
            if (
                $message->hasField('field_message_destination') &&
                !$isNotification
            ) {
                continue;
            }

            /*
             * Get actor/context information when available.
             */
            $context = '';

            if ($message->hasField('field_message_context')) {
                $context = (string)
                    $message->get('field_message_context')->value;
            }

            $data[] = [
                'id' => (string) $message->uuid(),

                'type' => 'notification',

                'attributes' => [
                    'bundle' => $bundle,
                    'created' => date('c', $created),
                    'message_context' => $context,
                    'recipient_uid' => $uid,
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