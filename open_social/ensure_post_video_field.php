<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, POST, OPTIONS');
openserver_boot();

$ok = openserver_ensure_post_video_field();

// Rebuild router/caches so JSON:API exposes the new field upload route.
if ($ok) {
  try {
    \Drupal::service('router.builder')->rebuild();
    if (\Drupal::moduleHandler()->moduleExists('jsonapi')) {
      \Drupal::service('cache_tags.invalidator')->invalidateTags([
        'jsonapi_resource_types',
        'entity_field_info',
        'config:field.storage.post.field_post_video',
        'config:field.field.post.photo.field_post_video',
      ]);
    }
  }
  catch (\Throwable $e) {
    // Field may still work after a later cache clear.
  }
}

openserver_json([
  'ok' => (bool) $ok,
  'field' => 'field_post_video',
  'bundle' => 'photo',
  'extensions' => 'mp4 webm mov',
  'max_filesize' => '50 MB',
]);
