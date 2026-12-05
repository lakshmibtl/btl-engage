<?php
/**
 * activity_proxy.php
 *
 * Copy this file to your Drupal web root (same directory as notification_proxy.php).
 *
 * Returns all activity entries for the activity stream, newest first.
 */

require_once __DIR__ . '/../openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

try {
    $uid = (int) \Drupal::currentUser()->id();

    if ($uid <= 0) {
        openserver_json(['error' => 'User is not logged in', 'data' => []], 401);
        exit;
    }

    $storage = \Drupal::entityTypeManager()->getStorage('activity');

    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), TRUE);
        $message = $input['message'] ?? $input['data']['message'] ?? '';
        $output  = $input['output'] ?? $input['data']['output'] ?? $message;

        if (!$message) {
            openserver_json(['error' => 'Missing message'], 400);
            exit;
        }

        $entity = $storage->create([
            'bundle' => 'activity',
            'uid'    => $uid,
            'field_activity_message' => ['value' => $message],
            'field_activity_output'  => ['value' => $output],
        ]);

        $entity->save();

        openserver_json([
            'success' => TRUE,
            'id'      => (string) $entity->id(),
            'uuid'    => (string) $entity->uuid(),
        ]);
        exit;
    }

    if ($method !== 'GET') {
        openserver_json(['error' => 'Only GET and POST are supported', 'data' => []], 405);
        exit;
    }

    $query = $storage->getQuery()
        ->accessCheck(FALSE)
        ->sort('created', 'DESC')
        ->range(0, 100);

    $ids = $query->execute();

    $data = [];

    if (!empty($ids)) {
        $entities = $storage->loadMultiple($ids);

        foreach ($entities as $entity) {
            $created = 0;
            if ($entity->hasField('created')) {
                $created = (int) $entity->get('created')->value;
            }

            $message = '';
            if ($entity->hasField('field_activity_message')) {
                $val = $entity->get('field_activity_message')->getValue();
                if (is_array($val) && isset($val[0]['value'])) {
                    $message = (string) $val[0]['value'];
                }
            }

            $output = '';
            if ($entity->hasField('field_activity_output')) {
                $val = $entity->get('field_activity_output')->getValue();
                if (is_array($val) && isset($val[0]['value'])) {
                    $output = (string) $val[0]['value'];
                }
            }

            $data[] = [
                'id' => (string) $entity->uuid(),
                'type' => $entity->bundle() ? 'activity--' . $entity->bundle() : 'activity--activity',
                'attributes' => [
                    'bundle' => $entity->bundle(),
                    'created' => date('c', $created),
                    'field_activity_message' => $message,
                    'field_activity_output' => $output,
                ],
            ];
        }
    }

    openserver_json(['data' => $data]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_activity_proxy')
        ->error('Activity error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage(), 'data' => []], 500);
}
