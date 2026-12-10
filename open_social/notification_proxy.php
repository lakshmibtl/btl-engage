<?php

/**
 * OpenServer Notification Proxy
 *
 * GET:
 *   Returns notifications for logged-in user.
 *
 * POST:
 *
 * Create:
 * {
 *   "action": "create",
 *   "recipient": "admin",
 *   "text": "New message",
 *   "type": "private_message"
 * }
 *
 * Or:
 *
 * {
 *   "action": "create",
 *   "recipient_uid": 2,
 *   "text": "New message",
 *   "type": "private_message"
 * }
 *
 * Mark seen:
 * {
 *   "action": "mark_seen"
 * }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';


/* ============================================================
 * CURRENT USER
 * ============================================================ */

function notification_get_current_user(): array
{
    $account = \Drupal::currentUser();

    return [
        'uid' => (int) $account->id(),
        'username' => $account->isAuthenticated()
            ? (string) $account->getAccountName()
            : '',
        'authenticated' => $account->isAuthenticated(),
    ];
}


/* ============================================================
 * FIND USER UID
 * ============================================================ */

function notification_find_user_uid(string $username): int
{
    $username = trim($username);

    if ($username === '') {
        return 0;
    }

    $storage = \Drupal::entityTypeManager()
        ->getStorage('user');

    $uids = $storage
        ->getQuery()
        ->condition('name', $username)
        ->accessCheck(FALSE)
        ->execute();

    if (empty($uids)) {
        return 0;
    }

    return (int) reset($uids);
}


/* ============================================================
 * FIND USERNAME FROM UID
 * ============================================================ */

function notification_find_username(int $uid): string
{
    if ($uid <= 0) {
        return '';
    }

    try {
        $user = \Drupal::entityTypeManager()
            ->getStorage('user')
            ->load($uid);

        if ($user) {
            return (string) $user->getAccountName();
        }
    }
    catch (\Throwable $e) {
        // Ignore.
    }

    return '';
}


/* ============================================================
 * CHECK WHETHER NOTIFICATION BELONGS TO USER
 * ============================================================ */

function notification_matches_user(
    array $row,
    int $uid,
    string $username
): bool {

    $row_uid = (int) ($row['recipient_uid'] ?? 0);

    $row_name = trim(
        (string) ($row['recipient_name'] ?? '')
    );

    /*
     * Prefer UID.
     */
    if (
        $uid > 0 &&
        $row_uid > 0 &&
        $row_uid === $uid
    ) {
        return TRUE;
    }

    /*
     * Fallback to username.
     */
    if (
        $username !== '' &&
        $row_name !== '' &&
        strcasecmp($row_name, $username) === 0
    ) {
        return TRUE;
    }

    return FALSE;
}


/* ============================================================
 * SAVE NOTIFICATION
 * ============================================================ */

function notification_save(
    int $recipient_uid,
    string $recipient_name,
    string $text,
    string $type
): array {

    $locked = function_exists('openserver_inbox_lock_acquire')
        ? openserver_inbox_lock_acquire()
        : FALSE;

    try {

        $items = openserver_kv_get(
            'notifications',
            'openserver_inbox_v1',
            []
        );

        if (!is_array($items)) {
            $items = [];
        }


        $notification = [
            'id' =>
                'notif-' .
                time() .
                '-' .
                bin2hex(random_bytes(5)),

            'recipient_uid' =>
                $recipient_uid,

            'recipient_name' =>
                $recipient_name,

            'text' =>
                $text,

            'type' =>
                $type !== ''
                    ? $type
                    : 'message',

            'created' =>
                date(DATE_ATOM),

            'unread' =>
                TRUE,
        ];


        /*
         * New notification goes first.
         */
        array_unshift(
            $items,
            $notification
        );


        /*
         * Keep maximum 500 notifications.
         */
        $items = array_slice(
            $items,
            0,
            500
        );


        /*
         * SAVE TO DATABASE / KV STORAGE.
         */
        openserver_kv_set(
            'notifications',
            'openserver_inbox_v1',
            $items
        );


        return $notification;

    }
    finally {
        if ($locked && function_exists('openserver_inbox_lock_release')) {
            openserver_inbox_lock_release();
        }
    }
}


/* ============================================================
 * POST REQUESTS
 * ============================================================ */

if ($method === 'POST') {

    try {

        $current = notification_get_current_user();

        $uid = $current['uid'];
        $username = $current['username'];

        $payload = openserver_json_input();

        if (!is_array($payload)) {
            $payload = [];
        }

        $action = trim(
            (string) ($payload['action'] ?? '')
        );


        /* ======================================================
         * CREATE NOTIFICATION
         * ====================================================== */

        if ($action === 'create') {

            $text = trim(
                (string) (
                    $payload['text']
                    ?? $payload['message']
                    ?? ''
                )
            );

            $type = trim(
                (string) (
                    $payload['type']
                    ?? 'message'
                )
            );

            $recipient_name = trim(
                (string) (
                    $payload['recipient']
                    ?? $payload['recipient_name']
                    ?? ''
                )
            );

            $recipient_uid = (int) (
                $payload['recipient_uid']
                ?? 0
            );


            /*
             * Find UID from username.
             */
            if (
                $recipient_uid <= 0 &&
                $recipient_name !== ''
            ) {

                $recipient_uid =
                    notification_find_user_uid(
                        $recipient_name
                    );
            }


            /*
             * Text required.
             */
            if ($text === '') {

                openserver_json(
                    [
                        'ok' => FALSE,
                        'error' =>
                            'Notification text is required',
                        'data' => [],
                    ],
                    400
                );

                exit;
            }


            /*
             * Recipient required.
             */
            if ($recipient_uid <= 0) {

                openserver_json(
                    [
                        'ok' => FALSE,
                        'error' =>
                            'Recipient user was not found',
                        'data' => [],
                    ],
                    400
                );

                exit;
            }


            /*
             * If only UID was provided,
             * get username.
             */
            if ($recipient_name === '') {

                $recipient_name =
                    notification_find_username(
                        $recipient_uid
                    );
            }


            /*
             * SAVE NOTIFICATION.
             * Use notification_save only — do not also call
             * openserver_notify_user (same KV inbox; would duplicate).
             */
            $recipient_prefs = openserver_user_prefs_get(
                $recipient_uid,
                $recipient_name
            );
            if (!openserver_user_pref_allows_notification($type, $recipient_prefs)) {
                openserver_json(
                    [
                        'ok' => TRUE,
                        'skipped' => TRUE,
                        'reason' => 'Recipient has disabled this notification type',
                        'data' => [],
                    ],
                    200
                );
                exit;
            }

            $notification =
                notification_save(
                    $recipient_uid,
                    $recipient_name,
                    $text,
                    $type
                );


            openserver_json(
                [
                    'ok' => TRUE,
                    'data' => $notification,
                ],
                201
            );

            exit;
        }


        /* ======================================================
         * MARK ALL NOTIFICATIONS AS SEEN
         * ====================================================== */

        if ($action === 'mark_seen') {

            if ($uid <= 0) {

                openserver_json(
                    [
                        'ok' => FALSE,
                        'error' =>
                            'User is not logged in',
                        'data' => [],
                        'unread_count' => 0,
                    ],
                    401
                );

                exit;
            }

            $filter_type = '';
            if (isset($input['type']) && is_string($input['type'])) {
                $filter_type = strtolower(trim($input['type']));
            }
            $notification_id = trim((string) ($input['notification_id'] ?? $input['id'] ?? ''));

            /*
             * Drupal Activity Creator notifications.
             * Only mark all when neither filtering by type nor targeting one item.
             */
            if ($notification_id !== '') {
                if (ctype_digit($notification_id)) {
                    try {
                        $storage = \Drupal::entityTypeManager()->getStorage('activity');
                        $activity = $storage->load((int) $notification_id);
                        if ($activity && $activity->hasField('field_activity_status')) {
                            $activity->set('field_activity_status', ACTIVITY_STATUS_SEEN);
                            $activity->save();
                        }
                    }
                    catch (\Throwable $e) {
                        \Drupal::logger('openserver_notification_proxy')->warning(
                            'Single activity mark seen failed: @message',
                            ['@message' => $e->getMessage()]
                        );
                    }
                }
            }
            elseif ($filter_type === '') {
                try {

                    if (
                        \Drupal::hasService(
                            'activity_creator.activity_notifications'
                        )
                    ) {

                        $notifications =
                            \Drupal::service(
                                'activity_creator.activity_notifications'
                            );

                        $notifications
                            ->markAllNotificationsAsSeen(
                                \Drupal::currentUser()
                            );
                    }

                }
                catch (\Throwable $e) {

                    \Drupal::logger(
                        'openserver_notification_proxy'
                    )->warning(
                        'Drupal mark seen failed: @message',
                        [
                            '@message' =>
                                $e->getMessage(),
                        ]
                    );
                }
            }


            /*
             * KV notifications (locked against concurrent creates).
             */
            $locked = function_exists('openserver_inbox_lock_acquire')
                ? openserver_inbox_lock_acquire()
                : FALSE;

            $remaining_unread = 0;

            try {

                $items = openserver_kv_get(
                    'notifications',
                    'openserver_inbox_v1',
                    []
                );


                if (is_array($items)) {

                    foreach (
                        $items as &$row
                    ) {

                        if (
                            !notification_matches_user(
                                $row,
                                $uid,
                                $username
                            )
                        ) {
                            if (!empty($row['unread'])) {
                                // Other users' rows ignored for count.
                            }
                            continue;
                        }

                        $row_type = strtolower((string) ($row['type'] ?? ''));
                        $row_text = strtolower((string) ($row['text'] ?? ''));
                        $is_message_row = (
                            strpos($row_type, 'message') !== FALSE
                            || strpos($row_text, 'sent you a message') !== FALSE
                            || strpos($row_text, 'private message') !== FALSE
                        );

                        $should_mark = FALSE;
                        if ($notification_id !== '') {
                            $should_mark = ((string) ($row['id'] ?? '') === $notification_id);
                        }
                        elseif ($filter_type === '') {
                            $should_mark = TRUE;
                        }
                        elseif (
                            $filter_type === 'private_message'
                            || $filter_type === 'message'
                        ) {
                            $should_mark = $is_message_row;
                        }
                        else {
                            $should_mark = ($row_type === $filter_type);
                        }

                        if ($should_mark) {
                            $row['unread'] = FALSE;
                        }

                        if (
                            !empty($row['unread'])
                            && notification_matches_user(
                                $row,
                                $uid,
                                $username
                            )
                        ) {
                            $remaining_unread++;
                        }
                    }

                    unset($row);


                    openserver_kv_set(
                        'notifications',
                        'openserver_inbox_v1',
                        $items
                    );
                }

            }
            finally {
                if ($locked && function_exists('openserver_inbox_lock_release')) {
                    openserver_inbox_lock_release();
                }
            }


            openserver_json(
                [
                    'ok' => TRUE,
                    'marked_id' => $notification_id !== '' ? $notification_id : NULL,
                    'unread_count' => ($filter_type === '' && $notification_id === '') ? 0 : $remaining_unread,
                    'filtered_type' => $filter_type !== '' ? $filter_type : NULL,
                ]
            );

            exit;
        }

/* ======================================================
 * CLEAR ALL NOTIFICATIONS
 * ====================================================== */

if ($action === 'clear_all') {

    if ($uid <= 0) {
        openserver_json(
            [
                'ok' => FALSE,
                'error' => 'User is not logged in',
                'data' => [],
            ],
            401
        );
        exit;
    }

    $locked = function_exists('openserver_inbox_lock_acquire')
        ? openserver_inbox_lock_acquire()
        : FALSE;

    try {

        /* ==========================================
         * 1. CLEAR KV NOTIFICATIONS
         * ========================================== */

        $items = openserver_kv_get(
            'notifications',
            'openserver_inbox_v1',
            []
        );

        if (!is_array($items)) {
            $items = [];
        }

        $remaining = [];
        $cleared = 0;

        foreach ($items as $row) {

            if (
                notification_matches_user(
                    $row,
                    $uid,
                    $username
                )
            ) {
                $cleared++;
                continue;
            }

            $remaining[] = $row;
        }

        openserver_kv_set(
            'notifications',
            'openserver_inbox_v1',
            $remaining
        );


        /* ==========================================
         * 2. SAVE DRUPAL ACTIVITY NOTIFICATIONS
         *    AS CLEARED FOR THIS USER
         * ========================================== */

        $clearedKey =
            'cleared_activity_' . $uid;

        $clearedActivities = openserver_kv_get(
            'notifications',
            $clearedKey,
            []
        );

        if (!is_array($clearedActivities)) {
            $clearedActivities = [];
        }

        try {

            $activityNotifications =
                \Drupal::service(
                    'activity_creator.activity_notifications'
                );

            $receivedIds =
                $activityNotifications->getNotifications(
                    \Drupal::currentUser(),
                    [ACTIVITY_STATUS_RECEIVED]
                );

            $seenIds =
                $activityNotifications->getNotifications(
                    \Drupal::currentUser(),
                    [ACTIVITY_STATUS_SEEN]
                );

            $activityIds = array_unique(
                array_merge(
                    $receivedIds,
                    $seenIds
                )
            );

            foreach ($activityIds as $activityId) {

                $activityId = (string) $activityId;

                if ($activityId !== '') {
                    $clearedActivities[$activityId] = TRUE;
                }
            }

        } catch (\Throwable $e) {

            \Drupal::logger(
                'openserver_notification_proxy'
            )->warning(
                'Unable to clear Activity Creator notifications: @message',
                [
                    '@message' => $e->getMessage(),
                ]
            );
        }

        openserver_kv_set(
            'notifications',
            $clearedKey,
            $clearedActivities
        );


        /* ==========================================
         * 3. RETURN SUCCESS
         * ========================================== */

        openserver_json(
            [
                'ok' => TRUE,
                'cleared' => $cleared,
                'activity_cleared' => count($clearedActivities),
                'unread_count' => 0,
                'message' => 'All notifications cleared.',
            ]
        );

        exit;

    } finally {

        if (
            $locked &&
            function_exists(
                'openserver_inbox_lock_release'
            )
        ) {
            openserver_inbox_lock_release();
        }
    }
}
        /*
         * Unknown action.
         */
        openserver_json(
            [
                'ok' => FALSE,
                'error' =>
                    'Unsupported action',
                'data' => [],
            ],
            400
        );

        exit;

    }
    catch (\Throwable $e) {

        \Drupal::logger(
            'openserver_notification_proxy'
        )->error(
            $e->getMessage() .
            "\n" .
            $e->getTraceAsString()
        );


        openserver_json(
            [
                'ok' => FALSE,
                'error' =>
                    $e->getMessage(),
                'data' => [],
                'unread_count' => 0,
            ],
            500
        );

        exit;
    }
}


/* ============================================================
 * GET REQUEST
 * ============================================================ */

if ($method !== 'GET') {

    openserver_json(
        [
            'ok' => FALSE,
            'error' =>
                'Only GET and POST are supported',
            'data' => [],
            'unread_count' => 0,
        ],
        405
    );

    exit;
}


try {

    $current =
        notification_get_current_user();

    $uid =
        $current['uid'];

    $username =
        $current['username'];


    if ($uid <= 0) {

        openserver_json(
            [
                'ok' => FALSE,
                'error' =>
                    'User is not logged in',
                'data' => [],
                'unread_count' => 0,
            ],
            401
        );

        exit;
    }


    $data = [];

    $unread_count = 0;


    /* ==========================================================
     * DRUPAL ACTIVITY CREATOR
     * ========================================================== */

    try {

        if (
            \Drupal::hasService(
                'activity_creator.activity_notifications'
            )
        ) {

            $notifications =
                \Drupal::service(
                    'activity_creator.activity_notifications'
                );


            $received_ids =
                $notifications->getNotifications(
                    \Drupal::currentUser(),
                    [ACTIVITY_STATUS_RECEIVED]
                );


            $seen_ids =
                $notifications->getNotifications(
                    \Drupal::currentUser(),
                    [ACTIVITY_STATUS_SEEN]
                );


            $received_map =
                array_fill_keys(
                    array_map(
                        'strval',
                        $received_ids
                    ),
                    TRUE
                );


            $all_ids =
                array_values(
                    array_unique(
                        array_merge(
                            $received_ids,
                            $seen_ids
                        )
                    )
                );
$clearedKey =
    'cleared_activity_' . $uid;

$clearedActivities = openserver_kv_get(
    'notifications',
    $clearedKey,
    []
);

if (!is_array($clearedActivities)) {
    $clearedActivities = [];
}

$all_ids = array_values(
    array_filter(
        $all_ids,
        static function ($activityId) use ($clearedActivities) {
            return !isset(
                $clearedActivities[(string) $activityId]
            );
        }
    )
);

            if (!empty($all_ids)) {

                $storage =
                    \Drupal::entityTypeManager()
                        ->getStorage('activity');


                $entities =
                    $storage->loadMultiple(
                        $all_ids
                    );


                usort(
                    $entities,
                    static function ($a, $b) {

                        return
                            $b->getCreatedTime()
                            <=>
                            $a->getCreatedTime();
                    }
                );


                foreach (
                    $entities
                    as $activity
                ) {

                    $aid =
                        (string)
                        $activity->id();


                    $is_unread =
                        isset(
                            $received_map[$aid]
                        );


                    if ($is_unread) {
                        $unread_count++;
                    }


                    $message = '';

                    if (
                        $activity->hasField(
                            'field_activity_message'
                        )
                    ) {

                        $message =
                            (string)
                            $activity
                                ->get(
                                    'field_activity_message'
                                )
                                ->value;
                    }


                    $output = '';

                    if (
                        $activity->hasField(
                            'field_activity_output'
                        )
                    ) {

                        $output =
                            (string)
                            $activity
                                ->get(
                                    'field_activity_output'
                                )
                                ->value;
                    }


                    $plain =
                        trim(
                            html_entity_decode(
                                strip_tags(
                                    $output !== ''
                                        ? $output
                                        : $message
                                ),
                                ENT_QUOTES |
                                ENT_HTML5,
                                'UTF-8'
                            )
                        );


                    $data[] = [

                        'id' =>
                            $aid,

                        'type' =>
                            'activity--activity',

                        'attributes' => [

                            'field_activity_message' =>
                                $message,

                            'field_activity_output' =>
                                $output,

                            'text' =>
                                $plain,

                            'created' =>
                                date(
                                    DATE_ATOM,
                                    (int)
                                    $activity
                                        ->getCreatedTime()
                                ),

                            'status' =>
                                $is_unread
                                    ? ACTIVITY_STATUS_RECEIVED
                                    : ACTIVITY_STATUS_SEEN,

                            'unread' =>
                                $is_unread,
                        ],
                    ];


                    if (
                        count($data) >= 50
                    ) {

                        break;
                    }
                }
            }
        }

    }
    catch (\Throwable $e) {

        \Drupal::logger(
            'openserver_notification_proxy'
        )->warning(
            'Activity notification fetch failed: @message',
            [
                '@message' =>
                    $e->getMessage(),
            ]
        );
    }


    /* ==========================================================
     * KV NOTIFICATIONS
     * ========================================================== */

    $kv = openserver_kv_get(
        'notifications',
        'openserver_inbox_v1',
        []
    );


    if (is_array($kv)) {

        foreach (
            $kv
            as $row
        ) {

            /*
             * Only return notifications belonging
             * to the logged-in user.
             */
            if (
                !notification_matches_user(
                    $row,
                    $uid,
                    $username
                )
            ) {
                continue;
            }


            $is_unread =
                !empty(
                    $row['unread']
                );


            if ($is_unread) {
                $unread_count++;
            }


            $text =
                (string) (
                    $row['text']
                    ?? 'New notification'
                );


            $created =
                (string) (
                    $row['created']
                    ?? date(DATE_ATOM)
                );


            $type =
                (string) (
                    $row['type']
                    ?? 'message'
                );


            $data[] = [

                'id' =>
                    $row['id']
                    ?? ('kv-' . uniqid()),

                'type' =>
                    'notification--' .
                    $type,

                'attributes' => [

                    'field_activity_message' =>
                        $text,

                    'field_activity_output' =>
                        $text,

                    'text' =>
                        $text,

                    'created' =>
                        $created,

                    'unread' =>
                        $is_unread,

                    'label' =>
                        $text,

                    'notification_type' =>
                        $type,

                    'meta' =>
                        $row['meta'] ?? NULL,

                    'resolved' =>
                        $row['resolved'] ?? NULL,
                ],
            ];
        }
    }


    /* ==========================================================
     * SORT NEWEST FIRST
     * ========================================================== */

    usort(
        $data,
        static function ($a, $b) {

            return strcmp(
                (string) (
                    $b['attributes']['created']
                    ?? ''
                ),
                (string) (
                    $a['attributes']['created']
                    ?? ''
                )
            );
        }
    );


    $data =
        array_slice(
            $data,
            0,
            50
        );


    /* ==========================================================
     * FINAL RESPONSE
     * ========================================================== */

    openserver_json(
        [
            'ok' => TRUE,
            'data' => $data,
            'unread_count' =>
                $unread_count,
        ]
    );

    exit;

}
catch (\Throwable $e) {

    \Drupal::logger(
        'openserver_notification_proxy'
    )->error(
        $e->getMessage() .
        "\n" .
        $e->getTraceAsString()
    );


    openserver_json(
        [
            'ok' => FALSE,
            'error' =>
                $e->getMessage(),
            'data' => [],
            'unread_count' => 0,
        ],
        500
    );

    exit;
}