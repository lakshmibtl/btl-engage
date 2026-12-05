<?php
/**
 * login_proxy.php
 *
 * Engage portal login with username OR email support and CORS-safe sessions.
 *
 * POST JSON: {
 *   name: "john.doe" | "john@example.com",
 *   pass: "secret123"
 * }
 *
 * Response: { current_user: { uid, name, roles }, csrf_token, logout_token }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\HttpKernelInterface;

openserver_cors('GET, POST, OPTIONS');
$kernel = openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'POST') {
    openserver_json(['error' => 'Only POST is supported'], 405);
    exit;
}

/**
 * Run Drupal REST login with the real client IP forwarded.
 */
function login_proxy_attempt_login($kernel, $name, $pass, $clientIp) {
    $loginRequest = Request::create(
        '/user/login?_format=json',
        'POST',
        [],
        $_COOKIE,
        [],
        [
            'REMOTE_ADDR' => $clientIp,
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ],
        json_encode(['name' => $name, 'pass' => $pass])
    );

    $response = $kernel->handle($loginRequest, HttpKernelInterface::MAIN_REQUEST);
    $kernel->terminate($loginRequest, $response);
    return $response;
}

try {
    $input = json_decode(file_get_contents('php://input'), TRUE);
    if (!is_array($input)) {
        $input = [];
    }

    $identifier = trim((string) ($input['name'] ?? ''));
    $pass = (string) ($input['pass'] ?? '');

    if ($identifier === '') {
        openserver_json(['error' => 'Missing credentials.name.', 'message' => 'Missing credentials.name.'], 400);
        exit;
    }
    if ($pass === '') {
        openserver_json(['error' => 'Missing credentials.pass.', 'message' => 'Missing credentials.pass.'], 400);
        exit;
    }

    if (\Drupal::currentUser()->isAuthenticated()) {
        user_logout();
    }

    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $name = $identifier;

    // REST login only accepts usernames; resolve email to account name first.
    if (str_contains($identifier, '@')) {
        $byMail = $storage->loadByProperties(['mail' => $identifier, 'status' => 1]);
        $mailAccount = reset($byMail);
        if ($mailAccount) {
            $name = $mailAccount->getAccountName();
        }
    }

    $clientIp = openserver_client_ip();
    $lanBypass = openserver_is_trusted_lan_ip($clientIp);

    if ($lanBypass) {
        openserver_clear_login_flood($name, $clientIp);
    }

    $response = login_proxy_attempt_login($kernel, $name, $pass, $clientIp);

    if ($lanBypass && ($response->getStatusCode() === Response::HTTP_TOO_MANY_REQUESTS
        || ($response->getStatusCode() === 403 && stripos($response->getContent(), 'failed login attempts') !== FALSE))) {
        openserver_clear_login_flood($name, $clientIp);
        $response = login_proxy_attempt_login($kernel, $name, $pass, $clientIp);
    }

    if ($response->isSuccessful()) {
        $payload = json_decode($response->getContent(), TRUE);
        if (is_array($payload)) {
            $uid = $payload['current_user']['uid'] ?? NULL;
            if ($uid) {
                $account = $storage->load($uid);
                if ($account) {
                    $payload['current_user']['roles'] = array_values($account->getRoles());
                }
            }
            $response->setContent(json_encode($payload));
        }
    }
    else {
        $payload = json_decode($response->getContent(), TRUE);
        if (!is_array($payload)) {
            $payload = [];
        }
        $message = $payload['message'] ?? 'Sorry, unrecognized username or password.';
        $isFlood = $response->getStatusCode() === Response::HTTP_TOO_MANY_REQUESTS
            || ($response->getStatusCode() === 403 && stripos($message, 'failed login attempts') !== FALSE);
        if ($isFlood) {
            $message = $payload['message'] ?? 'Too many failed login attempts. Please wait and try again.';
        }
        $response->setContent(json_encode([
            'error' => $message,
            'message' => $message,
            'flood_blocked' => $isFlood,
        ] + $payload));
    }

    openserver_forward_response($response);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_login_proxy')
        ->error('Login error: @message', ['@message' => $e->getMessage()]);
    openserver_json(['error' => $e->getMessage(), 'message' => $e->getMessage()], 500);
}
