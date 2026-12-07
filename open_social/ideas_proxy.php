<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

$COLLECTION = 'ideas';
$STATE_KEY = 'openserver_ideas_v1';
$items = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($items)) {
  $items = [];
}
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$id = $_GET['id'] ?? openserver_path_id('ideas_proxy.php');

try {
  if ($method === 'GET') {
    // Prefer Drupal topic nodes when available; fall back to KV store.
    try {
      $storage = \Drupal::entityTypeManager()->getStorage('node');
      $nids = $storage->getQuery()
        ->condition('type', 'topic')
        ->accessCheck(FALSE)
        ->sort('created', 'DESC')
        ->range(0, 100)
        ->execute();
      if (!empty($nids)) {
        $nodes = $storage->loadMultiple($nids);
        $fromNodes = [];
        foreach ($nodes as $node) {
          $body = '';
          if ($node->hasField('body') && !$node->get('body')->isEmpty()) {
            $body = (string) $node->get('body')->value;
          }
          $status = 'New';
          if ($node->hasField('field_idea_status') && !$node->get('field_idea_status')->isEmpty()) {
            $status = (string) $node->get('field_idea_status')->value;
          }
          $owner = method_exists($node, 'getOwner') ? $node->getOwner() : NULL;
          // Merge status/like overlays from KV by node uuid.
          $overlay = NULL;
          foreach ($items as $item) {
            if (($item['id'] ?? '') === $node->uuid() || ($item['nid'] ?? NULL) == $node->id()) {
              $overlay = $item;
              break;
            }
          }
          $fromNodes[] = [
            'id' => $node->uuid(),
            'nid' => (int) $node->id(),
            'title' => $overlay['title'] ?? $node->label(),
            'description' => $overlay['description'] ?? $body,
            'body' => ['value' => $overlay['description'] ?? $body],
            'status' => $overlay['status'] ?? $status,
            'likeCount' => $overlay['likeCount'] ?? 0,
            'imageUrl' => $overlay['imageUrl'] ?? NULL,
            'authorName' => $overlay['authorName'] ?? ($owner ? $owner->getAccountName() : ''),
            'authorUid' => $overlay['authorUid'] ?? ($owner ? (int) $owner->id() : 0),
            'author' => $overlay['author'] ?? ($owner ? $owner->getAccountName() : ''),
            'attributes' => [
              'title' => $overlay['title'] ?? $node->label(),
              'body' => ['value' => $overlay['description'] ?? $body],
              'authorName' => $overlay['authorName'] ?? ($owner ? $owner->getAccountName() : ''),
            ],
          ];
        }
        openserver_json(['data' => $fromNodes]);
      }
    } catch (\Throwable $e) {
      // Fall through to KV.
    }
    openserver_json(['data' => array_values($items)]);
  }

  $input = openserver_json_input();
  $idea = $input['data'] ?? $input;

  if ($method === 'POST') {
    if (empty($idea['id'])) {
      $idea['id'] = 'idea-' . time();
    }
    if (empty($idea['status'])) {
      $idea['status'] = 'New';
    }
    $current = \Drupal::currentUser();
    if (empty($idea['authorName']) && empty($idea['author'])) {
      $idea['authorName'] = $current->isAuthenticated() ? $current->getAccountName() : '';
      $idea['author'] = $idea['authorName'];
      $idea['authorUid'] = (int) $current->id();
    }
    // Mirror into Drupal topic node when possible.
    try {
      $title = $idea['title'] ?? ($idea['attributes']['title'] ?? 'Untitled idea');
      $body = $idea['description'] ?? ($idea['attributes']['body']['value'] ?? ($idea['body']['value'] ?? ''));
      $node = \Drupal\node\Entity\Node::create([
        'type' => 'topic',
        'title' => $title,
        'uid' => \Drupal::currentUser()->id() ?: 1,
        'status' => 1,
        'body' => ['value' => $body, 'format' => 'basic_html'],
      ]);
      $node->save();
      $idea['id'] = $node->uuid();
      $idea['nid'] = (int) $node->id();
      $idea['attributes'] = [
        'title' => $title,
        'body' => ['value' => $body],
      ];
    } catch (\Throwable $e) {
      // Keep KV-only record if node create fails.
    }
    array_unshift($items, $idea);
    openserver_kv_set($COLLECTION, $STATE_KEY, array_values($items));
    openserver_json(['status' => 'success', 'data' => $idea], 201);
  }

  if ($method === 'PATCH') {
    $iid = $id ?: ($idea['id'] ?? NULL);
    if (!$iid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $current = \Drupal::currentUser();
    $roles = $current->getRoles();
    $is_admin = in_array('administrator', $roles, TRUE)
      || in_array('sitemanager', $roles, TRUE)
      || strtolower((string) $current->getAccountName()) === 'admin';

    $match = NULL;
    foreach ($items as $item) {
      if (($item['id'] ?? '') === $iid) {
        $match = $item;
        break;
      }
    }

    // Update mirrored Drupal node if present and check ownership for content edits.
    try {
      $node = \Drupal::service('entity.repository')->loadEntityByUuid('node', $iid);
      if ($node) {
        $ownerId = method_exists($node, 'getOwnerId') ? (int) $node->getOwnerId() : 0;
        $isStatusOnly = isset($idea['status']) && count($idea) === 1;
        if (!$is_admin && !$isStatusOnly && $ownerId && $ownerId !== (int) $current->id()) {
          openserver_json(['error' => 'You can only edit your own idea'], 403);
        }
        $newTitle = $idea['title'] ?? ($idea['attributes']['title'] ?? NULL);
        $newBody = $idea['description'] ?? ($idea['attributes']['body']['value'] ?? ($idea['body']['value'] ?? NULL));
        if ($newTitle !== NULL && $newTitle !== '') {
          $node->setTitle($newTitle);
        }
        if ($newBody !== NULL && $node->hasField('body')) {
          $node->set('body', ['value' => $newBody, 'format' => 'basic_html']);
        }
        $node->save();
      }
    } catch (\Throwable $e) {
    }

    if ($match && !$is_admin) {
      $author = strtolower((string) ($match['authorName'] ?? $match['author'] ?? ''));
      $me = strtolower((string) $current->getAccountName());
      $authorUid = (int) ($match['authorUid'] ?? 0);
      if ($author && $me && $author !== $me && $authorUid && $authorUid !== (int) $current->id()) {
        openserver_json(['error' => 'You can only edit your own idea'], 403);
      }
    }

    $found = FALSE;
    foreach ($items as &$item) {
      if (($item['id'] ?? '') === $iid) {
        $item = array_merge($item, $idea, ['id' => $iid]);
        $found = TRUE;
        $idea = $item;
        break;
      }
    }
    unset($item);
    if (!$found) {
      $idea['id'] = $iid;
      $items[] = $idea;
    }
    openserver_kv_set($COLLECTION, $STATE_KEY, array_values($items));
    openserver_json(['status' => 'success', 'data' => $idea]);
  }

  if ($method === 'DELETE') {
    $iid = $id ?: ($idea['id'] ?? NULL);
    if (!$iid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $current = \Drupal::currentUser();
    $roles = $current->getRoles();
    $is_admin = in_array('administrator', $roles, TRUE)
      || in_array('sitemanager', $roles, TRUE)
      || strtolower((string) $current->getAccountName()) === 'admin';
    // Delete Drupal node when uuid maps to one.
    try {
      $node = \Drupal::service('entity.repository')->loadEntityByUuid('node', $iid);
      if ($node) {
        $ownerId = method_exists($node, 'getOwnerId') ? (int) $node->getOwnerId() : 0;
        if (!$is_admin && $ownerId && $ownerId !== (int) $current->id()) {
          openserver_json(['error' => 'You can only delete your own idea'], 403);
        }
        $node->delete();
      }
    } catch (\Throwable $e) {
    }
    $match = NULL;
    foreach ($items as $item) {
      if (($item['id'] ?? '') === $iid) {
        $match = $item;
        break;
      }
    }
    if ($match && !$is_admin) {
      $author = strtolower((string) ($match['authorName'] ?? $match['author'] ?? ''));
      $me = strtolower((string) $current->getAccountName());
      $authorUid = (int) ($match['authorUid'] ?? 0);
      if ($author && $me && $author !== $me && $authorUid && $authorUid !== (int) $current->id()) {
        openserver_json(['error' => 'You can only delete your own idea'], 403);
      }
    }
    $items = array_values(array_filter($items, function ($item) use ($iid) {
      return ($item['id'] ?? '') !== $iid;
    }));
    openserver_kv_set($COLLECTION, $STATE_KEY, $items);
    openserver_json(['status' => 'success']);
  }

  openserver_json(['error' => 'Invalid request'], 400);
} catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage()], 500);
}
