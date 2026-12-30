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

use Drupal\Component\Utility\Crypt;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\HttpKernelInterface;

openserver_cors('GET, POST, OPTIONS');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// Clear incoming session cookies BEFORE openserver_boot() on POST so Drupal does not
// call user_logout() / emit `Set-Cookie: SESS...=deleted` over the new login cookie.
$staleSessionCookies = [];
if ($method === 'POST' && !empty($_COOKIE)) {
    foreach ($_COOKIE as $ck => $cv) {
        if (str_starts_with((string) $ck, 'SESS') || str_starts_with((string) $ck, 'SSESS')) {
            $staleSessionCookies[] = (string) $cv;
            unset($_COOKIE[$ck]);
        }
    }
}

$kernel = openserver_boot();

if ($method !== 'POST') {
    openserver_json(['error' => 'Only POST is supported'], 405);
    exit;
}

/**
 * Run Drupal REST login with the real client IP forwarded.
 */
function login_proxy_attempt_login($kernel, $name, $pass, $clientIp) {
    // Pass empty cookies so a prior session cookie never causes a 403 session conflict.
    $loginRequest = Request::create(
        '/user/login?_format=json',
        'POST',
        [],
        [],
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

    // Silently purge any prior session row from DB without emitting Set-Cookie: deleted.
    if (!empty($staleSessionCookies)) {
        try {
            $db = \Drupal::database();
            foreach ($staleSessionCookies as $oldSid) {
                if ($oldSid !== '') {
                    $db->delete('sessions')->condition('sid', Crypt::hashBase64($oldSid))->execute();
                }
            }
        }
        catch (\Throwable $se) {
            // Non-fatal cleanup.
        }
    }

    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $name = $identifier;

    // REST login only accepts usernames; resolve email (case-insensitive) to account name first.
    if (str_contains($identifier, '@')) {
        $byMail = $storage->loadByProperties(['mail' => $identifier, 'status' => 1]);
        $mailAccount = reset($byMail);
        if (!$mailAccount) {
            $conflict = openserver_find_user_conflict('mail', $identifier);
            if ($conflict && !empty($conflict['uid'])) {
                $candidate = $storage->load((int) $conflict['uid']);
                if ($candidate && $candidate->isActive()) {
                    $mailAccount = $candidate;
                }
            }
        }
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
                    $payload['current_user'] = array_merge(
                        $payload['current_user'],
                        openserver_user_session_payload($account, $account)
                    );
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
