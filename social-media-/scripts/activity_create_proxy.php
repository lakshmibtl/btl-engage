<?php
/**
 * activity_create_proxy.php
 *
 * Copy this file to your Drupal web root.
 *
 * Creates an activity entity for the activity stream.
 *
 * POST JSON: { data: { message, output } }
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
    $uid = (int) \Drupal::currentUser()->id();

    if ($uid <= 0) {
        openserver_json(['error' => 'User is not logged in'], 401);
        exit;
    }

    $input = json_decode(file_get_contents('php://input'), TRUE);
    $data = $input['data'] ?? NULL;

    if (!$data) {
        openserver_json(['error' => 'Missing data'], 400);
        exit;
    }

    $message = $data['message'] ?? '';
    $output  = $data['output'] ?? $message;

    if (!$message) {
        openserver_json(['error' => 'Missing message'], 400);
        exit;
    }

    $storage = \Drupal::entityTypeManager()->getStorage('activity');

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
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_activity_create_proxy')
        ->error('Activity create error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage()], 500);
}
