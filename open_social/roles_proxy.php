<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors();
openserver_boot();

$state = \Drupal::state();
$STATE_KEY = 'openserver_role_permissions_v1';

$extra = $state->get($STATE_KEY, []);

if (!is_array($extra)) {
    $extra = [];
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

$uuid = $_GET['uuid'] ?? '';

if (!$uuid) {
    $uuid = openserver_path_id('roles_proxy.php');
}

$input = [];

if ($method === 'PATCH') {
    $input = openserver_json_input();

    if (!is_array($input)) {
        $input = [];
    }

    // UUID can come from URL or JSON body
    if (!$uuid) {
        $uuid = $input['data']['id'] ?? '';
    }
}

try {

    $storage = \Drupal::entityTypeManager()
        ->getStorage('user_role');

    $roles = $storage->loadMultiple();

    $data = [];

    foreach ($roles as $role) {

        $roleUuid = $role->uuid();
        $roleId = $role->id();

        $permissions = method_exists($role, 'getPermissions')
            ? $role->getPermissions()
            : [];

        // Use saved OpenSocial permissions when available
        if (
            isset($extra[$roleUuid]) &&
            is_array($extra[$roleUuid])
        ) {
            $permissions = $extra[$roleUuid];
        }

        $data[] = [
            'id' => $roleUuid,
            'type' => 'user_role--user_role',
            'attributes' => [
                'drupal_internal__id' => $roleId,
                'label' => $role->label(),
                'permissions' => array_values($permissions),
            ],
        ];
    }


    /*
     * GET
     */
    if ($method === 'GET') {

        openserver_json([
            'data' => $data,
        ]);

        exit;
    }


    /*
     * PATCH
     */
    if ($method === 'PATCH') {

        if (!$uuid) {
            openserver_json([
                'error' => 'Role UUID is required',
            ], 400);

            exit;
        }

        $perms = [];

        if (
            isset($input['data']) &&
            is_array($input['data']) &&
            isset($input['data']['attributes']) &&
            is_array($input['data']['attributes']) &&
            isset($input['data']['attributes']['permissions']) &&
            is_array($input['data']['attributes']['permissions'])
        ) {
            $perms = $input['data']['attributes']['permissions'];
        }

        // Remove duplicates and empty values
        $perms = array_values(
            array_unique(
                array_filter(
                    $perms,
                    static function ($permission) {
                        return is_string($permission)
                            && trim($permission) !== '';
                    }
                )
            )
        );

        /*
         * IMPORTANT:
         * Empty permissions are valid.
         *
         * This allows:
         * Employee = 0 permissions
         * Administrator = 0 permissions
         */
        $extra[$uuid] = $perms;

        $state->set($STATE_KEY, $extra);

        $updated = NULL;

        foreach ($data as $row) {

            if ($row['id'] === $uuid) {

                $row['attributes']['permissions'] = $perms;

                $updated = $row;

                break;
            }
        }

        if (!$updated) {

            $updated = [
                'id' => $uuid,
                'type' => 'user_role--user_role',
                'attributes' => [
                    'permissions' => $perms,
                ],
            ];
        }

        openserver_json([
            'status' => 'success',
            'data' => $updated,
        ]);

        exit;
    }


    /*
     * Anything else
     */
    openserver_json([
        'error' => 'Invalid request',
        'method' => $method,
    ], 400);

    exit;

} catch (\Throwable $e) {

    openserver_json([
        'error' => $e->getMessage(),
    ], 500);

    exit;
}