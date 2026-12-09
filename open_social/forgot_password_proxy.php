<?php
/**
 * forgot_password_proxy.php
 *
 * Self-service password recovery with 15-minute expiring one-time tokens.
 * Actions (POST JSON):
 *   - request: { action: "request", identifier: "<username or email>" }
 *   - verify:  { action: "verify",  token: "<hex>" }
 *   - reset:   { action: "reset",   token: "<hex>", password: "<newPass>" }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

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

const FORGOT_PASSWORD_KV_COLLECTION = 'password_resets';
const FORGOT_PASSWORD_KV_NAME = 'openserver_reset_tokens_v1';
const FORGOT_PASSWORD_TTL_SECONDS = 900; // 15 minutes
const FORGOT_PASSWORD_COOLDOWN_SECONDS = 60;

/**
 * Resolve an active Drupal user by username or email (case-insensitive fallback).
 */
function forgot_password_find_active_user(string $identifier) {
    $needle = trim($identifier);
    if ($needle === '') {
        return NULL;
    }
    $storage = \Drupal::entityTypeManager()->getStorage('user');

    foreach (['mail', 'name'] as $field) {
        $matches = $storage->loadByProperties([$field => $needle, 'status' => 1]);
        if (!empty($matches)) {
            $user = reset($matches);
            if ($user && (int) $user->id() > 0 && $user->isActive()) {
                return $user;
            }
        }
    }

    $lower = strtolower($needle);
    $activeIds = $storage->getQuery()
        ->accessCheck(FALSE)
        ->condition('status', 1)
        ->condition('uid', 0, '>')
        ->execute();
    if (!empty($activeIds)) {
        foreach ($storage->loadMultiple($activeIds) as $candidate) {
            if (
                strtolower((string) $candidate->getAccountName()) === $lower
                || strtolower((string) $candidate->getEmail()) === $lower
            ) {
                return $candidate;
            }
        }
    }

    return NULL;
}

/**
 * Remove expired reset tokens from map.
 */
function forgot_password_prune_tokens(array $tokens): array {
    $now = time();
    $kept = [];
    foreach ($tokens as $hash => $row) {
        if (!is_array($row)) {
            continue;
        }
        $expiresAt = (int) ($row['expires_at'] ?? 0);
        if ($expiresAt > $now) {
            $kept[$hash] = $row;
        }
    }
    return $kept;
}

/**
 * Determine safe portal base URL from trusted HTTP_ORIGIN/referer or config.
 */
function forgot_password_portal_base_url(): string {
    $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '' && preg_match('#^https?://[a-zA-Z0-9._:-]+$#', $origin)) {
        $host = strtolower((string) parse_url($origin, PHP_URL_HOST));
        $allowed = ['localhost', '127.0.0.1', '172.30.0.190', 'engage.brihaspathi.in'];
        if (in_array($host, $allowed, TRUE)) {
            return rtrim($origin, '/');
        }
    }
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $hostHeader = trim((string) ($_SERVER['HTTP_HOST'] ?? 'engage.brihaspathi.in'));
    if (preg_match('/^[a-zA-Z0-9._:-]+$/', $hostHeader)) {
        return $scheme . '://' . preg_replace('/:\d+$/', ':8889', $hostHeader);
    }
    return 'http://localhost:8889';
}

/**
 * Attempt to send password reset email via Drupal mail manager.
 */
function forgot_password_send_mail($account, string $resetUrl): bool {
    $to = trim((string) $account->getEmail());
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return FALSE;
    }

    $username = (string) $account->getAccountName();
    $subject = 'Brihaspathi Engage - Password Reset Request';
    $body = "Hello {$username},\n\n"
        . "We received a request to reset your password for Brihaspathi Engage.\n\n"
        . "Reset link (valid for 15 minutes):\n{$resetUrl}\n\n"
        . "If you did not request this, you can safely ignore this email.\n";

    try {
        if (\Drupal::hasService('plugin.manager.mail')) {
            $mailManager = \Drupal::service('plugin.manager.mail');
            $langcode = $account->getPreferredLangcode() ?: 'en';
            $result = $mailManager->mail(
                'system',
                'mail',
                $to,
                $langcode,
                [
                    'context' => [
                        'subject' => $subject,
                        'message' => $body,
                    ],
                ],
                NULL,
                TRUE
            );
            if (!empty($result['result'])) {
                return TRUE;
            }
        }
    } catch (\Throwable $e) {
        \Drupal::logger('openserver_forgot_password')->warning(
            'Drupal mail failed: @message',
            ['@message' => $e->getMessage()]
        );
    }

    return FALSE;
}

$input = openserver_json_input();
$action = strtolower(trim((string) ($input['action'] ?? 'request')));

if ($action === 'request') {
    $identifier = trim((string) ($input['identifier'] ?? $input['email'] ?? $input['username'] ?? ''));
    if ($identifier === '') {
        openserver_json(['error' => 'Please enter your username or email address.'], 400);
        exit;
    }

    $genericOk = [
        'ok' => TRUE,
        'expires_in_minutes' => 15,
        'message' => 'If an active account matches that username or email, a password reset link valid for 15 minutes has been sent.',
    ];

    $user = forgot_password_find_active_user($identifier);
    if (!$user) {
        openserver_json($genericOk);
        exit;
    }

    $uid = (int) $user->id();
    $tokens = forgot_password_prune_tokens(
        openserver_kv_get(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, [])
    );

    $now = time();
    foreach ($tokens as $existing) {
        if ((int) ($existing['uid'] ?? 0) === $uid && ($now - (int) ($existing['created_at'] ?? 0)) < FORGOT_PASSWORD_COOLDOWN_SECONDS) {
            openserver_json($genericOk);
            exit;
        }
    }

    $rawToken = bin2hex(random_bytes(32));
    $hash = hash('sha256', $rawToken);
    $tokens[$hash] = [
        'uid' => $uid,
        'name' => (string) $user->getAccountName(),
        'created_at' => $now,
        'expires_at' => $now + FORGOT_PASSWORD_TTL_SECONDS,
    ];
    openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);

    $baseUrl = forgot_password_portal_base_url();
    $resetUrl = $baseUrl . '/forgot-password?token=' . urlencode($rawToken);
    $sent = forgot_password_send_mail($user, $resetUrl);

    \Drupal::logger('openserver_forgot_password')->notice(
        'Issued password reset token for uid @uid (@name). Mail sent: @sent',
        [
            '@uid' => $uid,
            '@name' => $user->getAccountName(),
            '@sent' => $sent ? 'yes' : 'no',
        ]
    );

    openserver_json($genericOk);
    exit;
}

if ($action === 'verify') {
    $rawToken = trim((string) ($input['token'] ?? ''));
    if ($rawToken === '') {
        openserver_json(['ok' => FALSE, 'valid' => FALSE, 'error' => 'Reset token is missing.'], 400);
        exit;
    }

    $tokens = forgot_password_prune_tokens(
        openserver_kv_get(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, [])
    );
    openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);

    $hash = hash('sha256', $rawToken);
    if (!isset($tokens[$hash])) {
        openserver_json(['ok' => FALSE, 'valid' => FALSE, 'error' => 'This reset link is invalid or has expired. Please request a new one.'], 400);
        exit;
    }

    $record = $tokens[$hash];
    openserver_json([
        'ok' => TRUE,
        'valid' => TRUE,
        'username' => (string) ($record['name'] ?? ''),
        'expires_at' => (int) ($record['expires_at'] ?? 0),
    ]);
    exit;
}

if ($action === 'reset') {
    $rawToken = trim((string) ($input['token'] ?? ''));
    $newPassword = (string) ($input['password'] ?? '');

    if ($rawToken === '') {
        openserver_json(['error' => 'Reset token is required.'], 400);
        exit;
    }

    [$pwValid, $pwError] = openserver_validate_password_strength($newPassword);
    if (!$pwValid) {
        openserver_json(['error' => $pwError], 400);
        exit;
    }

    $tokens = forgot_password_prune_tokens(
        openserver_kv_get(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, [])
    );
    $hash = hash('sha256', $rawToken);

    if (!isset($tokens[$hash])) {
        openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);
        openserver_json(['error' => 'This reset link is invalid or has expired. Please request a new one.'], 400);
        exit;
    }

    $record = $tokens[$hash];
    $uid = (int) ($record['uid'] ?? 0);
    $user = $uid > 0 ? \Drupal\user\Entity\User::load($uid) : NULL;

    if (!$user || !$user->isActive()) {
        unset($tokens[$hash]);
        openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);
        openserver_json(['error' => 'Account not found or inactive.'], 400);
        exit;
    }

    $user->setPassword($newPassword);
    $user->save();

    // Invalidate all reset tokens for this user (single-use enforcement).
    foreach ($tokens as $k => $row) {
        if ((int) ($row['uid'] ?? 0) === $uid) {
            unset($tokens[$k]);
        }
    }
    openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);

    if (\Drupal::hasService('flood')) {
        try {
            \Drupal::service('flood')->clear('user.failed_login_user', (string) $uid);
        } catch (\Throwable $e) {
            // Best-effort clear.
        }
    }

    openserver_json([
        'ok' => TRUE,
        'username' => (string) $user->getAccountName(),
        'message' => 'Your password has been reset. You can now sign in with your new password.',
    ]);
    exit;
}

openserver_json(['error' => 'Unsupported action'], 400);

