<?php
/**
 * signup_proxy.php
 *
 * Public self-service signup for the Engage portal.
 *
 * This script creates a new Drupal user WITHOUT requiring the
 * 'administer users' permission. Because it runs inside the Drupal bootstrap,
 * it uses the entity API (user_save) directly rather than going through the
 * JSON:API permission layer. This is what makes public registration work.
 *
 * POST JSON: {
 *   name:  "john.doe",   // username
 *   email: "john@example.com",
 *   pass:  "secret123",
 *   display_name: "John Doe",
 *   role:  "verified"    // optional; UI alias "employee" maps to verified
 * }
 *
 * Response: { success: true, uid, uuid, name, email, role }
 */

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method === 'GET') {
    $checkEmail = strtolower(trim((string) ($_GET['email'] ?? $_GET['check_email'] ?? '')));
    if ($checkEmail === '' || !filter_var($checkEmail, FILTER_VALIDATE_EMAIL)) {
        openserver_json(['error' => 'A valid email query parameter is required.'], 400);
        exit;
    }
    $excludeUid = isset($_GET['exclude_uid']) ? (int) $_GET['exclude_uid'] : 0;
    if ($excludeUid <= 0 && !empty($_GET['exclude_id'])) {
        $excludeUuid = trim((string) $_GET['exclude_id']);
        $matches = \Drupal::entityTypeManager()->getStorage('user')->loadByProperties(['uuid' => $excludeUuid]);
        if (!empty($matches)) {
            $matchedUser = reset($matches);
            if ($matchedUser) {
                $excludeUid = (int) $matchedUser->id();
            }
        }
    }
    $conflict = openserver_find_user_conflict('mail', $checkEmail, $excludeUid);
    openserver_json([
        'email' => $checkEmail,
        'available' => $conflict === NULL,
        'exists' => $conflict !== NULL,
    ]);
    exit;
}

if ($method !== 'POST') {
    openserver_json(['error' => 'Only GET or POST is supported'], 405);
    exit;
}

/**
 * Resolve assignable Drupal role machine name (NULL = rely on social_user hook).
 */
function _signup_role_name($role) {
    $role = strtolower(trim((string) $role));
    if ($role === '' || $role === 'employee') {
        $role = 'verified';
    }
    $role_storage = \Drupal::entityTypeManager()->getStorage('user_role');
    return $role_storage->load($role) ? $role : NULL;
}

try {
    $input = json_decode(file_get_contents('php://input'), TRUE);
    if (!is_array($input)) {
        $input = [];
    }

    $name         = trim((string) ($input['name'] ?? ''));
    $email        = strtolower(trim((string) ($input['email'] ?? '')));
    $pass         = (string) ($input['pass'] ?? '');
    $displayName  = trim((string) ($input['display_name'] ?? ''));
    $role         = _signup_role_name($input['role'] ?? 'employee');

    if ($name === '') {
        openserver_json(['error' => 'Username (name) is required.'], 400);
        exit;
    }
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        openserver_json(['error' => 'A valid email address is required.'], 400);
        exit;
    }
    // Drupal requires usernames to be 3-60 chars, lowercase letters/numbers/_/./-/space.
    if (mb_strlen($name) < 3 || mb_strlen($name) > 60 || !preg_match('/^[a-z0-9_. -]+$/i', $name)) {
        openserver_json([
            'error' => 'Username must be 3-60 characters and contain only letters, numbers, dots, dashes, underscores or spaces.',
        ], 400);
        exit;
    }
    [$pwValid, $pwError] = openserver_validate_password_strength($pass);
    if (!$pwValid) {
        openserver_json(['error' => $pwError], 400);
        exit;
    }

    $storage = \Drupal::entityTypeManager()->getStorage('user');

    // Enforce unique username & email case-insensitively across all existing accounts.
    if (openserver_find_user_conflict('name', $name) !== NULL) {
        openserver_json(['error' => "The username '$name' is already taken."], 409);
        exit;
    }
    if (openserver_find_user_conflict('mail', $email) !== NULL) {
        openserver_json(['error' => "An account with the email '$email' already exists."], 409);
        exit;
    }

    // Build the user entity; assign role only when it exists on this site.
    $values = [
        'name'   => $name,
        'mail'   => $email,
        'pass'   => $pass,
        'status' => 1,
    ];
    if ($role !== NULL) {
        $values['roles'] = [$role];
    }
    $account = $storage->create($values);

    if ($displayName !== '' && $account->hasField('field_full_name')) {
        $account->set('field_full_name', $displayName);
    }
    if ($displayName !== '' && $account->hasField('field_first_name')) {
        $account->set('field_first_name', $displayName);
    }

    // ->save() runs User::preSave() which handles password hashing + validation.
    $account->save();

    $uid   = $account->id();
    $uuid  = $account->uuid();

    openserver_json([
        'success' => TRUE,
        'uid'     => (string) $uid,
        'uuid'    => $uuid,
        'name'    => $name,
        'email'   => $email,
        'role'    => $role ?? 'verified',
        'message' => 'Account created successfully.',
    ]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_signup_proxy')
        ->error('Signup error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage()], 500);
}
