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
 * Look up a Drupal user in the database by exact username or email (case-insensitive),
 * distinguishing missing, inactive/blocked, and invalid-email accounts.
 */
function forgot_password_find_user_state(string $identifier): array {
    $needle = trim($identifier);
    if ($needle === '') {
        return ['status' => 'empty', 'user' => NULL];
    }
    if (strpos($needle, '@') !== FALSE && !filter_var($needle, FILTER_VALIDATE_EMAIL)) {
        return ['status' => 'invalid_email', 'user' => NULL];
    }

    $storage = \Drupal::entityTypeManager()->getStorage('user');
    $lower = function_exists('mb_strtolower') ? mb_strtolower($needle) : strtolower($needle);

    $matchedUids = [];
    try {
        $db = \Drupal::database();
        $rows = $db->select('users_field_data', 'u')
            ->fields('u', ['uid', 'status'])
            ->condition('u.uid', 0, '>')
            ->where('(LOWER(u.mail) = LOWER(:val) OR LOWER(u.name) = LOWER(:val))', [':val' => $needle])
            ->orderBy('u.status', 'DESC')
            ->orderBy('u.uid', 'ASC')
            ->execute()
            ->fetchAll();
        foreach ($rows as $row) {
            if (!empty($row->uid)) {
                $matchedUids[] = (int) $row->uid;
            }
        }
    } catch (\Throwable $e) {
        // Fallback below if raw table query fails.
    }

    if (empty($matchedUids)) {
        $allIds = $storage->getQuery()
            ->accessCheck(FALSE)
            ->condition('uid', 0, '>')
            ->execute();
        if (!empty($allIds)) {
            foreach ($storage->loadMultiple($allIds) as $candidate) {
                $cName = function_exists('mb_strtolower')
                    ? mb_strtolower(trim((string) $candidate->getAccountName()))
                    : strtolower(trim((string) $candidate->getAccountName()));
                $cMail = function_exists('mb_strtolower')
                    ? mb_strtolower(trim((string) $candidate->getEmail()))
                    : strtolower(trim((string) $candidate->getEmail()));
                if ($cName === $lower || ($cMail !== '' && $cMail === $lower)) {
                    $matchedUids[] = (int) $candidate->id();
                }
            }
        }
    }

    if (empty($matchedUids)) {
        return ['status' => 'not_found', 'user' => NULL];
    }

    $activeUser = NULL;
    $foundAny = FALSE;
    foreach ($storage->loadMultiple($matchedUids) as $candidate) {
        if ((int) $candidate->id() <= 0) {
            continue;
        }
        $foundAny = TRUE;
        if ($candidate->isActive()) {
            $activeUser = $candidate;
            break;
        }
    }

    if (!$foundAny) {
        return ['status' => 'not_found', 'user' => NULL];
    }
    if (!$activeUser) {
        return ['status' => 'inactive', 'user' => NULL];
    }

    $accountMail = trim((string) $activeUser->getEmail());
    if ($accountMail === '' || !filter_var($accountMail, FILTER_VALIDATE_EMAIL)) {
        return ['status' => 'no_email', 'user' => NULL];
    }

    return ['status' => 'ok', 'user' => $activeUser];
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
    $candidates = [];
    if (!empty($_SERVER['HTTP_ORIGIN'])) {
        $candidates[] = trim((string) $_SERVER['HTTP_ORIGIN']);
    }
    if (!empty($_SERVER['HTTP_REFERER'])) {
        $refParts = parse_url((string) $_SERVER['HTTP_REFERER']);
        if (!empty($refParts['scheme']) && !empty($refParts['host'])) {
            $candidates[] = $refParts['scheme'] . '://' . $refParts['host'] . (!empty($refParts['port']) ? ':' . $refParts['port'] : '');
        }
    }
    $allowed = ['localhost', '127.0.0.1', '172.30.0.190', 'engage.brihaspathi.in'];
    foreach ($candidates as $origin) {
        if ($origin !== '' && preg_match('#^https?://[a-zA-Z0-9._:-]+$#', $origin)) {
            $host = strtolower((string) parse_url($origin, PHP_URL_HOST));
            if (in_array($host, $allowed, TRUE)) {
                return rtrim($origin, '/');
            }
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
 * Parse KEY=VALUE pairs from a gitignored local env file.
 */
function forgot_password_parse_env_file(string $path): array {
    $vars = [];
    if (!is_file($path) || !is_readable($path)) {
        return $vars;
    }
    $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return $vars;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === FALSE) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ((str_starts_with($val, '"') && str_ends_with($val, '"')) || (str_starts_with($val, "'") && str_ends_with($val, "'"))) {
            $val = substr($val, 1, -1);
        }
        if ($key !== '') {
            $vars[$key] = $val;
        }
    }
    return $vars;
}

/**
 * Resolve SMTP settings from env vars, gitignored .env files, or Drupal KV.
 */
function forgot_password_smtp_config(): array {
    $fileVars = array_merge(
        forgot_password_parse_env_file(dirname(__DIR__) . '/social-media-/.env.local'),
        forgot_password_parse_env_file(__DIR__ . '/.env.smtp')
    );
    $kv = openserver_kv_get(FORGOT_PASSWORD_KV_COLLECTION, 'openserver_smtp_config', []);
    if (!is_array($kv)) {
        $kv = [];
    }

    $pick = static function (array $keys, string $default = '') use ($fileVars, $kv): string {
        foreach ($keys as $k) {
            $env = getenv($k);
            if ($env !== FALSE && trim((string) $env) !== '') {
                return trim((string) $env);
            }
            if (!empty($_ENV[$k]) && trim((string) $_ENV[$k]) !== '') {
                return trim((string) $_ENV[$k]);
            }
            if (!empty($fileVars[$k]) && trim((string) $fileVars[$k]) !== '') {
                return trim((string) $fileVars[$k]);
            }
            $lower = strtolower($k);
            if (!empty($kv[$lower]) && trim((string) $kv[$lower]) !== '') {
                return trim((string) $kv[$lower]);
            }
        }
        return $default;
    };

    $user = $pick(['OPEN_SOCIAL_SMTP_USER', 'SMTP_USER', 'user']);
    $pass = preg_replace('/\s+/', '', $pick(['OPEN_SOCIAL_SMTP_PASS', 'SMTP_PASS', 'pass']));
    $host = $pick(['OPEN_SOCIAL_SMTP_HOST', 'SMTP_HOST', 'host'], 'smtp.gmail.com');
    $port = (int) $pick(['OPEN_SOCIAL_SMTP_PORT', 'SMTP_PORT', 'port'], '465');
    if ($port <= 0) {
        $port = 465;
    }
    $from = $pick(['OPEN_SOCIAL_SMTP_FROM', 'SMTP_FROM', 'from'], $user);
    $fromName = $pick(['OPEN_SOCIAL_SMTP_FROM_NAME', 'SMTP_FROM_NAME', 'from_name'], 'Brihaspathi Engage');

    return [
        'host' => $host,
        'port' => $port,
        'user' => $user,
        'pass' => $pass,
        'from' => $from,
        'from_name' => $fromName,
    ];
}

function forgot_password_smtp_read($fp): array {
    $resp = '';
    $code = 0;
    while (($line = fgets($fp, 1024)) !== FALSE) {
        $resp .= $line;
        if (preg_match('/^(\d{3})([\s-])/', $line, $m)) {
            $code = (int) $m[1];
            if ($m[2] === ' ') {
                break;
            }
        } else {
            break;
        }
    }
    return [$code, trim($resp)];
}

function forgot_password_smtp_cmd($fp, string $cmd, array $expectedCodes): string {
    fwrite($fp, $cmd . "\r\n");
    [$code, $resp] = forgot_password_smtp_read($fp);
    if (!in_array($code, $expectedCodes, TRUE)) {
        throw new \RuntimeException("SMTP command failed ({$code}): {$resp}");
    }
    return $resp;
}

/**
 * Send email directly over SSL/STARTTLS SMTP (e.g. Gmail / Google Workspace).
 */
function forgot_password_send_smtp(string $to, string $subject, string $textBody, array $cfg, string $htmlBody = ''): bool {
    $host = trim((string) ($cfg['host'] ?? ''));
    $port = (int) ($cfg['port'] ?? 465);
    $user = trim((string) ($cfg['user'] ?? ''));
    $pass = trim((string) ($cfg['pass'] ?? ''));
    $from = trim((string) ($cfg['from'] ?? $user));
    $fromName = str_replace(["\r", "\n", '"'], '', (string) ($cfg['from_name'] ?? 'Brihaspathi Engage'));

    if ($host === '' || $user === '' || $pass === '' || $from === '') {
        return FALSE;
    }

    $cleanTo = str_replace(["\r", "\n"], '', $to);
    $cleanFrom = str_replace(["\r", "\n"], '', $from);
    $cleanSubject = str_replace(["\r", "\n"], '', $subject);

    $remote = ($port === 465 ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $ctx = stream_context_create([
        'ssl' => [
            'verify_peer' => TRUE,
            'verify_peer_name' => TRUE,
            'allow_self_signed' => FALSE,
        ],
    ]);

    $fp = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
    if (!$fp) {
        throw new \RuntimeException("SMTP connect failed ({$errno}): {$errstr}");
    }
    stream_set_timeout($fp, 15);

    try {
        [$greetCode, $greetResp] = forgot_password_smtp_read($fp);
        if ($greetCode !== 220) {
            throw new \RuntimeException("SMTP greeting failed ({$greetCode}): {$greetResp}");
        }

        $ehloHost = preg_replace('/[^a-zA-Z0-9.-]/', '', (string) ($_SERVER['SERVER_NAME'] ?? 'engage.brihaspathi.in')) ?: 'localhost';
        forgot_password_smtp_cmd($fp, "EHLO {$ehloHost}", [250]);

        if ($port !== 465) {
            forgot_password_smtp_cmd($fp, 'STARTTLS', [220]);
            if (!@stream_socket_enable_crypto($fp, TRUE, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT)) {
                throw new \RuntimeException('Failed to upgrade SMTP connection with STARTTLS');
            }
            forgot_password_smtp_cmd($fp, "EHLO {$ehloHost}", [250]);
        }

        forgot_password_smtp_cmd($fp, 'AUTH LOGIN', [334]);
        forgot_password_smtp_cmd($fp, base64_encode($user), [334]);
        forgot_password_smtp_cmd($fp, base64_encode($pass), [235]);

        forgot_password_smtp_cmd($fp, "MAIL FROM:<{$cleanFrom}>", [250]);
        forgot_password_smtp_cmd($fp, "RCPT TO:<{$cleanTo}>", [250, 251]);
        forgot_password_smtp_cmd($fp, 'DATA', [354]);

        $encodedSubject = '=?UTF-8?B?' . base64_encode($cleanSubject) . '?=';
        $normalize = static function (string $str): string {
            $s = str_replace(["\r\n", "\r"], "\n", $str);
            $s = preg_replace('/^\./m', '..', $s);
            return str_replace("\n", "\r\n", $s);
        };

        $headers = [
            "Date: " . date('r'),
            "From: \"{$fromName}\" <{$cleanFrom}>",
            "To: <{$cleanTo}>",
            "Subject: {$encodedSubject}",
            "MIME-Version: 1.0",
        ];

        if ($htmlBody !== '') {
            $boundary = '=_Engage_' . bin2hex(random_bytes(8));
            $headers[] = "Content-Type: multipart/alternative; boundary=\"{$boundary}\"";
            $mimeBody = "--{$boundary}\r\n"
                . "Content-Type: text/plain; charset=UTF-8\r\n"
                . "Content-Transfer-Encoding: 8bit\r\n\r\n"
                . $normalize($textBody) . "\r\n\r\n"
                . "--{$boundary}\r\n"
                . "Content-Type: text/html; charset=UTF-8\r\n"
                . "Content-Transfer-Encoding: 8bit\r\n\r\n"
                . $normalize($htmlBody) . "\r\n\r\n"
                . "--{$boundary}--";
        } else {
            $headers[] = "Content-Type: text/plain; charset=UTF-8";
            $headers[] = "Content-Transfer-Encoding: 8bit";
            $mimeBody = $normalize($textBody);
        }

        $message = implode("\r\n", $headers) . "\r\n\r\n" . $mimeBody . "\r\n.";

        forgot_password_smtp_cmd($fp, $message, [250]);
        @fwrite($fp, "QUIT\r\n");
        return TRUE;
    } finally {
        @fclose($fp);
    }
}

/**
 * Attempt to send password reset email via configured SMTP, falling back to Drupal mail manager.
 */
function forgot_password_send_mail($account, string $resetUrl): bool {
    $to = trim((string) $account->getEmail());
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return FALSE;
    }

    $username = (string) $account->getAccountName();
    $subject = 'Brihaspathi Engage - Reset Your Password';
    $textBody = "Hello {$username},\n\n"
        . "We received a request to reset your password for Brihaspathi Engage.\n\n"
        . "Open this link (valid for 15 minutes) to set a new password:\n{$resetUrl}\n\n"
        . "If you did not request this, you can safely ignore this email.\n";

    $safeUser = htmlspecialchars($username, ENT_QUOTES, 'UTF-8');
    $safeUrl = htmlspecialchars($resetUrl, ENT_QUOTES, 'UTF-8');
    $htmlBody = <<<HTML
<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background-color:#f5f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden;">
    <tr>
      <td style="padding:24px 28px;background:linear-gradient(135deg,#07518a 0%,#0ea5e9 100%);color:#ffffff;">
        <div style="font-size:20px;font-weight:800;letter-spacing:-0.3px;">Brihaspathi Engage</div>
        <div style="font-size:13px;opacity:0.9;margin-top:4px;">Password Reset Request</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#0f172a;">Hello <strong>{$safeUser}</strong>,</p>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#475569;">
          We received a request to reset your Brihaspathi Engage password. Click the button below to choose a new password.
        </p>
        <div style="text-align:center;margin:24px 0;">
          <a href="{$safeUrl}" style="display:inline-block;padding:12px 28px;background-color:#07518a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;">
            Reset Password
          </a>
        </div>
        <p style="margin:18px 0 8px;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
          This button expires in <strong>15 minutes</strong>.
        </p>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
        <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;">
          If you did not request a password reset, you can safely ignore this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
HTML;

    $smtpCfg = forgot_password_smtp_config();
    if ($smtpCfg['user'] !== '' && $smtpCfg['pass'] !== '') {
        $portsToTry = array_values(array_unique([(int) $smtpCfg['port'], 587, 465]));
        foreach ($portsToTry as $tryPort) {
            try {
                if (forgot_password_send_smtp($to, $subject, $textBody, array_merge($smtpCfg, ['port' => $tryPort]), $htmlBody)) {
                    return TRUE;
                }
            } catch (\Throwable $e) {
                \Drupal::logger('openserver_forgot_password')->warning(
                    'SMTP mail failed on port @port: @message',
                    ['@port' => $tryPort, '@message' => $e->getMessage()]
                );
            }
        }
    }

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
                        'message' => $textBody,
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
        openserver_json(['ok' => FALSE, 'error' => 'Please enter your registered username or email address.'], 400);
        exit;
    }

    $lookup = forgot_password_find_user_state($identifier);
    if ($lookup['status'] === 'invalid_email') {
        openserver_json(['ok' => FALSE, 'error' => 'Please enter a valid email address.'], 400);
        exit;
    }
    if ($lookup['status'] === 'not_found') {
        openserver_json(['ok' => FALSE, 'error' => 'No account found with that email address or username in the database.'], 404);
        exit;
    }
    if ($lookup['status'] === 'inactive') {
        openserver_json(['ok' => FALSE, 'error' => 'This account is inactive or blocked. Please contact your administrator.'], 403);
        exit;
    }
    if ($lookup['status'] === 'no_email' || empty($lookup['user'])) {
        openserver_json(['ok' => FALSE, 'error' => 'This account does not have a valid registered email address.'], 400);
        exit;
    }

    $user = $lookup['user'];
    $successPayload = [
        'ok' => TRUE,
        'expires_in_minutes' => 15,
        'message' => 'A password reset link valid for 15 minutes has been sent to your registered email address.',
    ];

    $uid = (int) $user->id();
    $tokens = forgot_password_prune_tokens(
        openserver_kv_get(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, [])
    );

    $now = time();
    foreach ($tokens as $existing) {
        if ((int) ($existing['uid'] ?? 0) === $uid && ($now - (int) ($existing['created_at'] ?? 0)) < FORGOT_PASSWORD_COOLDOWN_SECONDS) {
            openserver_json([
                'ok' => TRUE,
                'expires_in_minutes' => 15,
                'message' => 'A password reset link was already sent recently. Please check your inbox or try again in a minute.',
            ]);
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

    if (!$sent) {
        unset($tokens[$hash]);
        openserver_kv_set(FORGOT_PASSWORD_KV_COLLECTION, FORGOT_PASSWORD_KV_NAME, $tokens);
        $hasSmtpCfg = ($smtpCfg = forgot_password_smtp_config()) && $smtpCfg['user'] !== '' && $smtpCfg['pass'] !== '';
        openserver_json([
            'ok' => FALSE,
            'error' => $hasSmtpCfg
                ? 'Could not send reset email via SMTP. Check SMTP credentials/port on the backend server.'
                : 'Email service is not configured on the backend server (.env.smtp missing next to forgot_password_proxy.php).',
        ], 500);
        exit;
    }

    openserver_json($successPayload);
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

