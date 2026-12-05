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
// GET - FETCH ACTIVITIES
// ======================================================

if ($method === 'GET') {

    try {

        $storage = \Drupal::entityTypeManager()
            ->getStorage('message');

        $query = $storage
            ->getQuery()
            ->accessCheck(FALSE)
            ->sort('created', 'DESC')
            ->range(0, 100);

        $ids = $query->execute();

        $messages = $storage->loadMultiple($ids);

        $data = [];

        foreach ($messages as $message) {

            $messageText = '';
            $outputText = '';


            // ------------------------------------------
            // READ ACTIVITY MESSAGE
            // ------------------------------------------

            if ($message->hasField('field_activity_message')) {

                $field = $message->get('field_activity_message');

                if (!$field->isEmpty()) {
                    $messageText = (string) $field->value;
                }
            }


            // ------------------------------------------
            // READ ACTIVITY OUTPUT
            // ------------------------------------------

            if ($message->hasField('field_activity_output')) {

                $field = $message->get('field_activity_output');

                if (!$field->isEmpty()) {
                    $outputText = (string) $field->value;
                }
            }


            // ------------------------------------------
            // CREATED TIME
            // ------------------------------------------

            $created = '';

            if ($message->hasField('created')) {

                $createdValue = $message->get('created')->value;

                if (!empty($createdValue)) {

                    $created = date(
                        DATE_ATOM,
                        (int) $createdValue
                    );
                }
            }


            // ------------------------------------------
            // DISPLAY MESSAGE
            // ------------------------------------------

            $displayMessage = trim($outputText);

            if ($displayMessage === '') {
                $displayMessage = trim($messageText);
            }

            if ($displayMessage === '') {
                $displayMessage = 'New activity recorded';
            }


            // ------------------------------------------
            // RETURN ACTIVITY
            // ------------------------------------------

            $data[] = [

                'type' => 'activity--activity',

                'id' => (string) $message->uuid(),

                'attributes' => [

                    'field_activity_message' => $messageText,

                    'field_activity_output' => $outputText,

                    'message' => $displayMessage,

                    'created' => $created,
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
        // STORAGE
        // ------------------------------------------

        $storage = \Drupal::entityTypeManager()
            ->getStorage('message');


        // ------------------------------------------
        // CREATE MESSAGE ENTITY
        // ------------------------------------------

        $message = $storage->create([
            'template' => $template,
            'uid' => $uid,
        ]);


        // ------------------------------------------
        // CHECK MESSAGE FIELD
        // ------------------------------------------

        if (!$message->hasField('field_activity_message')) {

            throw new \RuntimeException(
                'field_activity_message does not exist on message entity'
            );
        }


        // ------------------------------------------
        // SAVE MESSAGE
        // ------------------------------------------

        $message->set(
            'field_activity_message',
            $messageText
        );


        // ------------------------------------------
        // CHECK OUTPUT FIELD
        // ------------------------------------------

        if (!$message->hasField('field_activity_output')) {

            throw new \RuntimeException(
                'field_activity_output does not exist on message entity'
            );
        }


        // ------------------------------------------
        // SAVE OUTPUT
        // ------------------------------------------

        $message->set(
            'field_activity_output',
            $outputText
        );


        // ------------------------------------------
        // SAVE ENTITY
        // ------------------------------------------

        $message->save();


        // ------------------------------------------
        // VERIFY SAVED MESSAGE
        // ------------------------------------------

        $savedMessage = '';

        if (!$message->get('field_activity_message')->isEmpty()) {

            $savedMessage = (string) $message
                ->get('field_activity_message')
                ->value;
        }


        $savedOutput = '';

        if (!$message->get('field_activity_output')->isEmpty()) {

            $savedOutput = (string) $message
                ->get('field_activity_output')
                ->value;
        }


        // ------------------------------------------
        // RESPONSE
        // ------------------------------------------

        openserver_json([

            'status' => 'success',

            'mid' => (string) $message->id(),

            'uuid' => (string) $message->uuid(),

            'message' => $savedMessage,

            'output' => $savedOutput,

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