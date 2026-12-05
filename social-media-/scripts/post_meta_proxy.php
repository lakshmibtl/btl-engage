<?php
/**
 * post_meta_proxy.php
 *
 * Returns post visibility metadata and following overrides.
 * GET /post_meta_proxy.php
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
    openserver_json(['error' => 'Only GET is supported', 'data' => []], 405);
    exit;
}

try {
    $uid = (int) \Drupal::currentUser()->id();

    if ($uid <= 0) {
        openserver_json(['error' => 'User is not logged in', 'data' => (object) []], 401);
        exit;
    }

    $data = [];

    openserver_json(['data' => (object) $data]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_post_meta_proxy')
        ->error('Post meta error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage(), 'data' => (object) []], 500);
}
