<?php
/**
 * likes_proxy.php
 *
 * Returns all like (vote) entities as JSON:API-compatible structure.
 * GET /likes_proxy.php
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
        openserver_json(['error' => 'User is not logged in', 'data' => []], 401);
        exit;
    }

    $data = [];

    $storage = \Drupal::entityTypeManager()->getStorage('vote');

    if ($storage) {
        $query = $storage->getQuery()
            ->accessCheck(FALSE)
            ->condition('bundle', 'like')
            ->sort('created', 'DESC')
            ->range(0, 500);

        $ids = $query->execute();

        if (!empty($ids)) {
            $votes = $storage->loadMultiple($ids);
            $userStorage = \Drupal::entityTypeManager()->getStorage('user');

            foreach ($votes as $vote) {
                $entityId = '';
                if ($vote->hasField('entity_id') && !$vote->get('entity_id')->isEmpty()) {
                    $entityId = (string) $vote->get('entity_id')->target_id;
                }

                $voteUid = (int) $vote->get('uid')->target_id;
                $voteUser = $userStorage->load($voteUid);
                $username = $voteUser ? ($voteUser->get('name')->value ?? 'anonymous') : 'anonymous';

                $created = 0;
                if ($vote->hasField('created')) {
                    $created = (int) $vote->get('created')->value;
                }

                $data[] = [
                    'id' => (string) $vote->uuid(),
                    'type' => 'vote--like',
                    'attributes' => [
                        'username' => $username,
                        'created' => date('c', $created),
                    ],
                    'relationships' => [
                        'entity_id' => [
                            'data' => [
                                'type' => 'post--post',
                                'id' => $entityId,
                            ],
                        ],
                    ],
                ];
            }
        }
    }

    openserver_json(['data' => $data]);
}
catch (\Throwable $e) {
    \Drupal::logger('openserver_likes_proxy')
        ->error('Likes error: @message', ['@message' => $e->getMessage()]);

    openserver_json(['error' => $e->getMessage(), 'data' => []], 500);
}
