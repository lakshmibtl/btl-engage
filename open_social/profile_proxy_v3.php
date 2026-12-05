<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

try {
  $input = [];
  $attributes = [];
  if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST' || ($_SERVER['REQUEST_METHOD'] ?? '') === 'PATCH') {
    $input = openserver_json_input();
    $attributes = $input['data']['attributes'] ?? $input;
  }

  $userId = NULL;
  $username = $_GET['username'] ?? NULL;
  if ($username) {
    $user_storage = \Drupal::entityTypeManager()->getStorage('user');
    $uids = $user_storage->getQuery()
      ->condition('name', $username)
      ->accessCheck(FALSE)
      ->execute();
    if (!empty($uids)) {
      $userId = reset($uids);
    }
  }
  if (!$userId) {
    $current_user = \Drupal::currentUser();
    $userId = $current_user->isAuthenticated() ? $current_user->id() : NULL;
  }
  if (!$userId) {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
      openserver_json(['data' => []], 200);
    }
    openserver_json(['status' => 'error', 'message' => 'Authentication required'], 401);
  }

  $profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
  $query = $profile_storage->getQuery()
    ->condition('uid', $userId)
    ->condition('type', 'profile')
    ->accessCheck(FALSE);
  $pids = $query->execute();

  if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    if (!empty($pids)) {
      $profile = $profile_storage->load(reset($pids));
      $data = ['id' => $profile->uuid(), 'attributes' => []];
      foreach ($profile->getFields() as $name => $field) {
        if ($name === 'field_profile_image' || $name === 'field_user_avatar') {
          $url = NULL;
          if (!$field->isEmpty()) {
            $entity = $field->entity;
            if ($entity) {
              $file = NULL;
              if ($entity->hasField('field_media_image')) {
                $file = $entity->field_media_image->entity;
              } elseif ($entity instanceof \Drupal\file\FileInterface) {
                $file = $entity;
              }
              if ($file) {
                $url = openserver_public_file_url(
                  \Drupal::service('file_url_generator')->generateAbsoluteString($file->getFileUri())
                );
              }
            }
          }
          $data['attributes'][$name] = $url;
        } else {
          $data['attributes'][$name] = $field->getString();
        }
      }
      $account = \Drupal\user\Entity\User::load($userId);
      $data['attributes']['uid'] = $account ? $account->uuid() : $userId;
      $data['attributes']['name'] = $account ? $account->getAccountName() : $username;
      // Stable avatar URL for the SPA (works across LAN hosts).
      $data['attributes']['avatar_proxy'] = openserver_avatar_proxy_url((int) $userId);
      if (empty($data['attributes']['field_user_avatar']) && empty($data['attributes']['field_profile_image']) && !empty($data['attributes']['avatar_proxy'])) {
        $data['attributes']['field_profile_image'] = $data['attributes']['avatar_proxy'];
      } elseif (!empty($data['attributes']['avatar_proxy'])) {
        // Prefer proxy URL so img tags never point at 127.0.0.1.
        $data['attributes']['field_profile_image'] = $data['attributes']['avatar_proxy'];
        if (!empty($data['attributes']['field_user_avatar'])) {
          $data['attributes']['field_user_avatar'] = $data['attributes']['avatar_proxy'];
        }
      }
      openserver_json(['data' => [$data]]);
    }
    openserver_json(['data' => []]);
  }

  if (!empty($pids)) {
    $profile = $profile_storage->load(reset($pids));
  } else {
    $profile = $profile_storage->create(['type' => 'profile', 'uid' => $userId]);
  }
  foreach ($attributes as $key => $value) {
    if ($profile->hasField($key)) {
      $profile->set($key, $value);
    }
  }
  $profile->save();
  openserver_json(['status' => 'success', 'id' => $profile->uuid(), 'data' => ['id' => $profile->uuid()]]);
} catch (\Throwable $e) {
  openserver_json(['status' => 'error', 'message' => $e->getMessage(), 'error' => $e->getMessage()], 500);
}
