<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors();
openserver_boot();

header('Content-Type: application/json; charset=utf-8');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';


// ======================================================
// OPTIONS
// ======================================================

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}


// ======================================================
// HELPER - GET USER NAME
// ======================================================

function get_activity_user_name($uid) {

    $uid = (int) $uid;

    if ($uid <= 0) {
        return 'Unknown user';
    }

    try {

        $user = \Drupal\user\Entity\User::load($uid);

        if (!$user) {
            return 'Unknown user';
        }

        // Prefer display name.
        $name = trim((string) $user->getDisplayName());

        if ($name !== '') {
            return $name;
        }

        return trim((string) $user->getAccountName());

    } catch (\Throwable $e) {

        return 'Unknown user';
    }
}


// ======================================================
// HELPER - GET FIELD VALUE
// ======================================================

function get_activity_field_value($entity, array $fieldNames) {

    foreach ($fieldNames as $fieldName) {

        if (!$entity->hasField($fieldName)) {
            continue;
        }

        $field = $entity->get($fieldName);

        if ($field->isEmpty()) {
            continue;
        }

        // Normal text field.
        if (isset($field->value)) {

            $value = trim((string) $field->value);

            if ($value !== '') {
                return $value;
            }
        }

        // Entity reference.
        if (isset($field->target_id)) {

            $targetId = (int) $field->target_id;

            if ($targetId > 0) {
                return (string) $targetId;
            }
        }
    }

    return '';
}


// ======================================================
// HELPER - GET IMAGE URL FROM POST ENTITY
// ======================================================

function get_post_image_url($post) {

    if (!$post) {
        return '';
    }

    // Check field_post_image on post entity.
    if ($post->hasField('field_post_image')
        && !$post->get('field_post_image')->isEmpty()
    ) {

        foreach ($post->get('field_post_image') as $item) {

            if (!isset($item->target_id)) {
                continue;
            }

            $targetId = (int) $item->target_id;

            if ($targetId <= 0) {
                continue;
            }

            // Load file entity.
            $file = \Drupal\file\Entity\File::load($targetId);

            if ($file) {

                $uri = $file->getFileUri();

                if ($uri) {

                    return \Drupal::service('file_url_generator')
                        ->generateAbsoluteString($uri);
                }
            }
        }
    }

    return '';
}


// ======================================================
// HELPER - GET IMAGE URL FROM ACTIVITY
// ======================================================

function get_activity_image_url($activity) {

    if (!$activity) {
        return '';
    }

    // Follow field_activity_entity to get related post/comment.
    if (!$activity->hasField('field_activity_entity')
        || $activity->get('field_activity_entity')->isEmpty()
    ) {
        return '';
    }

    $relatedValue = $activity->get('field_activity_entity')->getValue();

    if (empty($relatedValue[0]['target_type'])
        || empty($relatedValue[0]['target_id'])
    ) {
        return '';
    }

    $targetType = $relatedValue[0]['target_type'];
    $targetId = (int) $relatedValue[0]['target_id'];

    if ($targetId <= 0) {
        return '';
    }

    try {

        $entity = \Drupal::entityTypeManager()
            ->getStorage($targetType)
            ->load($targetId);

        if (!$entity) {
            return '';
        }

        // If it is a comment, get the commented entity (post).
        if ($targetType === 'comment'
            && method_exists($entity, 'getCommentedEntity')
        ) {

            $commentedEntity = $entity->getCommentedEntity();

            if ($commentedEntity) {

                return get_post_image_url($commentedEntity);
            }
        }

        // If it is a post, get image directly.
        if ($targetType === 'post') {

            return get_post_image_url($entity);
        }

        // If it is a node, check field_post_image.
        if ($targetType === 'node'
            && $entity->hasField('field_post_image')
        ) {

            return get_post_image_url($entity);
        }

    } catch (\Throwable $e) {
        // Ignore load errors.
    }

    return '';
}


// ======================================================
// HELPER - GET COMMENT TEXT FROM ACTIVITY
// ======================================================

function get_activity_comment_text($activity) {

    if (!$activity) {
        return '';
    }

    // Follow field_activity_entity to get related entity.
    if (!$activity->hasField('field_activity_entity')
        || $activity->get('field_activity_entity')->isEmpty()
    ) {
        return '';
    }

    $relatedValue = $activity->get('field_activity_entity')->getValue();

    if (empty($relatedValue[0]['target_type'])
        || empty($relatedValue[0]['target_id'])
    ) {
        return '';
    }

    $targetType = $relatedValue[0]['target_type'];
    $targetId = (int) $relatedValue[0]['target_id'];

    if ($targetId <= 0) {
        return '';
    }

    try {

        $entity = \Drupal::entityTypeManager()
            ->getStorage($targetType)
            ->load($targetId);

        if (!$entity) {
            return '';
        }

        // If it is a comment, get the comment body.
        if ($targetType === 'comment'
            && $entity->hasField('field_comment_body')
            && !$entity->get('field_comment_body')->isEmpty()
        ) {

            $body = (string) $entity->get('field_comment_body')->value;

            return trim(strip_tags($body));
        }

        // If it is a post, check field_post_comments (comment field).
        if ($targetType === 'post'
            && $entity->hasField('field_post_comments')
            && !$entity->get('field_post_comments')->isEmpty()
        ) {

            $commentId = (int) $entity->get('field_post_comments')
                ->target_id;

            if ($commentId > 0) {

                $comment = \Drupal::entityTypeManager()
                    ->getStorage('comment')
                    ->load($commentId);

                if ($comment
                    && $comment->hasField('field_comment_body')
                    && !$comment->get('field_comment_body')->isEmpty()
                ) {

                    $body = (string) $comment
                        ->get('field_comment_body')->value;

                    return trim(strip_tags($body));
                }
            }
        }

    } catch (\Throwable $e) {
        // Ignore load errors.
    }

    return '';
}


// ======================================================
// HELPER - EXTRACT IMAGE FROM MESSAGE
// ======================================================

function extract_activity_image(&$message) {

    $imageUrl = '';

    if (!$message) {
        return $imageUrl;
    }

    // Supports:
    // [img:https://example.com/image.jpg]

    if (preg_match('/\[img:(.*?)\]/i', $message, $matches)) {

        $imageUrl = trim($matches[1]);

        // Remove image marker from displayed message.
        $message = preg_replace(
            '/\[img:.*?\]/i',
            '',
            $message
        );

        $message = trim($message);
    }

    return $imageUrl;
}


// ======================================================
// GET - FETCH ACTIVITIES
// ======================================================

if ($method === 'GET') {

    try {

        $storage = \Drupal::entityTypeManager()
            ->getStorage('activity');

        $query = $storage
            ->getQuery()
            ->accessCheck(FALSE)
            ->sort('created', 'DESC')
            ->range(0, 100);

        $ids = $query->execute();

        $activities = $storage->loadMultiple($ids);

        $data = [];

        foreach ($activities as $activity) {

            $messageText = '';
            $outputText = '';


            // ------------------------------------------
            // LOAD REFERENCED MESSAGE
            // ------------------------------------------

            $messageEntity = NULL;

            if ($activity->hasField('field_activity_message')
                && !$activity->get('field_activity_message')->isEmpty()
            ) {

                $messageId = (int) $activity
                    ->get('field_activity_message')
                    ->target_id;

                if ($messageId > 0) {

                    $messageEntity = \Drupal::entityTypeManager()
                        ->getStorage('message')
                        ->load($messageId);
                }
            }


            // ------------------------------------------
            // READ ACTIVITY MESSAGE (from message template)
            // ------------------------------------------

            if ($messageEntity) {

                try {

                    $factory = \Drupal::service(
                        'activity_creator.activity_factory'
                    );

                    $text = $factory->getMessageText($messageEntity);

                    if (!empty($text[0])) {

                        $messageText = trim(
                            strip_tags((string) $text[0])
                        );
                    }

                } catch (\Throwable $e) {
                    // Fallback: use message template text directly.
                }
            }


            // ------------------------------------------
            // READ ACTIVITY OUTPUT TEXT
            // ------------------------------------------

            if ($activity->hasField('field_activity_output_text')
                && !$activity->get('field_activity_output_text')->isEmpty()
            ) {

                $outputField = $activity->get('field_activity_output_text');

                if (isset($outputField->value)) {

                    $outputText = trim(
                        strip_tags((string) $outputField->value)
                    );
                }
            }


            // ------------------------------------------
            // ACTOR / USER
            // ------------------------------------------

            $uid = 0;

            if ($activity->hasField('user_id')
                && !$activity->get('user_id')->isEmpty()
            ) {

                $uid = (int) $activity->get('user_id')->target_id;
            }

            $actorName = get_activity_user_name($uid);


            // ------------------------------------------
            // GET IMAGE from related post
            // ------------------------------------------

            $imageUrl = get_activity_image_url($activity);


            // ------------------------------------------
            // GET COMMENT TEXT from related comment
            // ------------------------------------------

            $commentText = get_activity_comment_text($activity);


            // ------------------------------------------
            // DISPLAY MESSAGE
            // ------------------------------------------

            $displayMessage = $outputText !== ''
                ? $outputText
                : $messageText;


            // ------------------------------------------
            // EXTRACT IMAGE FROM ACTIVITY TEXT
            // ------------------------------------------

            $imageFromMessage = '';

            $imageFromMessage = extract_activity_image(
                $displayMessage
            );

            if ($imageFromMessage !== '') {
                $imageUrl = $imageFromMessage;
            }


            // Also remove image marker from original fields.
            $cleanMessageText = $messageText;

            extract_activity_image($cleanMessageText);

            $cleanOutputText = $outputText;

            extract_activity_image($cleanOutputText);


            if ($displayMessage === '') {
                $displayMessage = 'New activity recorded';
            }


            // ------------------------------------------
            // CREATED TIME
            // ------------------------------------------

            $created = '';

            $created = date(
                DATE_ATOM,
                (int) $activity->getCreatedTime()
            );


            // ------------------------------------------
            // RETURN ACTIVITY
            // ------------------------------------------

            $data[] = [

                'type' => 'activity--activity',

                'id' => (string) $activity->uuid(),

                'attributes' => [

                    'field_activity_message' =>
                        $cleanMessageText,

                    'field_activity_output' =>
                        $cleanOutputText,

                    'message' =>
                        $displayMessage,

                    'actor_uid' =>
                        $uid,

                    'actor_name' =>
                        $actorName,

                    'comment_text' =>
                        $commentText,

                    'image_url' =>
                        $imageUrl,

                    'created' =>
                        $created,
                ],
            ];
        }


        openserver_json([
            'data' => $data,
            'count' => count($data),
        ]);

        exit;

    } catch (\Throwable $e) {

        \Drupal::logger('openserver_activity_proxy')
            ->error(
                $e->getMessage() .
                "\n" .
                $e->getTraceAsString()
            );

        openserver_json([
            'status' => 'error',
            'error' => 'Activity fetch failed',
            'detail' => $e->getMessage(),
            'data' => [],
        ], 500);

        exit;
    }
}


// ======================================================
// POST - CREATE ACTIVITY
// ======================================================

if ($method === 'POST') {

    try {

        // ------------------------------------------
        // READ JSON
        // ------------------------------------------

        $rawInput = file_get_contents('php://input');

        $input = json_decode(
            $rawInput,
            TRUE
        );

        if (!is_array($input)) {
            $input = [];
        }


        // ------------------------------------------
        // MESSAGE
        // ------------------------------------------

        $messageText = trim(
            (string) ($input['message'] ?? '')
        );


        // ------------------------------------------
        // OUTPUT
        // ------------------------------------------

        $outputText = trim(
            (string) ($input['output'] ?? '')
        );

        if ($outputText === '') {
            $outputText = $messageText;
        }


        // ------------------------------------------
        // TEMPLATE
        // ------------------------------------------

        $template = trim(
            (string) (
                $input['template']
                ?? 'create_post_profile'
            )
        );


        // ------------------------------------------
        // VALIDATE MESSAGE
        // ------------------------------------------

        if ($messageText === '') {

            openserver_json([
                'status' => 'error',
                'error' => 'Activity message is required',
            ], 400);

            exit;
        }


        // ------------------------------------------
        // USER
        // ------------------------------------------

        $uid = (int) \Drupal::currentUser()->id();

        if ($uid <= 0) {
            $uid = 1;
        }


        // ------------------------------------------
        // IMAGE URL
        // ------------------------------------------

        $imageUrl = trim(
            (string) ($input['image_url'] ?? '')
        );


        // ------------------------------------------
        // COMMENT TEXT
        // ------------------------------------------

        $commentText = trim(
            (string) ($input['comment_text'] ?? '')
        );


        // ------------------------------------------
        // RELATED ENTITY
        // ------------------------------------------

        $relatedEntityType = trim(
            (string) ($input['related_entity_type'] ?? '')
        );

        $relatedEntityId = (int) (
            $input['related_entity_id'] ?? 0
        );


        // ------------------------------------------
        // CREATE MESSAGE ENTITY
        // ------------------------------------------

        $messageStorage = \Drupal::entityTypeManager()
            ->getStorage('message');

        $message = $messageStorage->create([
            'template' => $template,
            'uid' => $uid,
        ]);


        // ------------------------------------------
        // SET RELATED OBJECT ON MESSAGE
        // (for ActivityFactory to pick up)
        // ------------------------------------------

        if ($relatedEntityType !== '' && $relatedEntityId > 0) {

            if ($message->hasField('field_message_related_object')) {

                $message->set(
                    'field_message_related_object',
                    [
                        'target_type' => $relatedEntityType,
                        'target_id' => $relatedEntityId,
                    ]
                );
            }
        }


        // ------------------------------------------
        // SAVE MESSAGE
        // ------------------------------------------

        $message->save();

        $messageId = (int) $message->id();


        // ------------------------------------------
        // CREATE ACTIVITY ENTITY
        // ------------------------------------------

        $activityStorage = \Drupal::entityTypeManager()
            ->getStorage('activity');

        $activity = $activityStorage->create([
            'user_id' => $uid,
            'field_activity_message' => [
                'target_id' => $messageId,
            ],
            'field_activity_output_text' => [
                'value' => $outputText,
                'format' => 'basic_html',
            ],
            'field_activity_destinations' => [
                'stream_profile',
            ],
        ]);


        // ------------------------------------------
        // SET RELATED ENTITY ON ACTIVITY
        // ------------------------------------------

        if ($relatedEntityType !== '' && $relatedEntityId > 0) {

            if ($activity->hasField('field_activity_entity')) {

                $activity->set(
                    'field_activity_entity',
                    [
                        'target_type' => $relatedEntityType,
                        'target_id' => $relatedEntityId,
                    ]
                );
            }
        }


        // ------------------------------------------
        // SAVE ACTIVITY
        // ------------------------------------------

        $activity->save();


        // ------------------------------------------
        // RESPONSE
        // ------------------------------------------

        openserver_json([

            'status' => 'success',

            'mid' => (string) $messageId,

            'aid' => (string) $activity->id(),

            'uuid' => (string) $activity->uuid(),

            'message' => $messageText,

            'output' => $outputText,

            'image_url' => $imageUrl,

            'comment_text' => $commentText,

            'actor_uid' => $uid,

            'actor_name' => get_activity_user_name($uid),

        ]);

        exit;

    } catch (\Throwable $e) {

        \Drupal::logger('openserver_activity_proxy')
            ->error(
                $e->getMessage() .
                "\n" .
                $e->getTraceAsString()
            );

        openserver_json([

            'status' => 'error',

            'error' => 'Activity create failed',

            'detail' => $e->getMessage(),

        ], 500);

        exit;
    }
}


// ======================================================
// INVALID METHOD
// ======================================================

openserver_json([

    'status' => 'error',

    'error' => 'Method Not Allowed',

    'method' => $method,

], 405);

exit;