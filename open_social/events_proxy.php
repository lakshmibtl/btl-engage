<?php
/**
 * Real Drupal event node CRUD (bypasses JSON:API ACL).
 * GET/POST/PATCH/DELETE — authenticated users can manage events.
 */
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

$COLLECTION = 'events';
$OVERLAY_KEY = 'openserver_events_overlay_v1';
$overlay = openserver_kv_get($COLLECTION, $OVERLAY_KEY, []);
if (!is_array($overlay)) {
  $overlay = [];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$id = $_GET['id'] ?? openserver_path_id('events_proxy.php');

/**
 * Parse UI extras from overlay or request payload.
 */
function events_proxy_overlay_get($overlay, $uuid) {
  return is_array($overlay[$uuid] ?? NULL) ? $overlay[$uuid] : [];
}

function events_proxy_map_node(\Drupal\node\NodeInterface $node, array $overlayRow = []) {
  $body = '';
  if ($node->hasField('body') && !$node->get('body')->isEmpty()) {
    $body = (string) $node->get('body')->value;
  }
  $location = '';
  if ($node->hasField('field_event_location') && !$node->get('field_event_location')->isEmpty()) {
    $location = (string) $node->get('field_event_location')->value;
  }
  $start = '';
  $end = '';
  if ($node->hasField('field_event_date') && !$node->get('field_event_date')->isEmpty()) {
    $start = (string) $node->get('field_event_date')->value;
  }
  if ($node->hasField('field_event_date_end') && !$node->get('field_event_date_end')->isEmpty()) {
    $end = (string) $node->get('field_event_date_end')->value;
  }

  $owner = method_exists($node, 'getOwner') ? $node->getOwner() : NULL;
  $uuid = $node->uuid();
  $attendees = isset($overlayRow['attendees']) && is_array($overlayRow['attendees'])
    ? array_values($overlayRow['attendees'])
    : [];
  return [
    'id' => $uuid,
    'uuid' => $uuid,
    'nid' => (int) $node->id(),
    'type' => 'node--event',
    'ownerUid' => (int) $node->getOwnerId(),
    'ownerUuid' => $owner ? $owner->uuid() : NULL,
    'ownerName' => $owner ? $owner->getAccountName() : '',
    'title' => $node->label(),
    'description' => $body,
    'location' => $location ?: ($overlayRow['location'] ?? 'Virtual Room'),
    'time' => $overlayRow['time'] ?? NULL,
    'duration' => $overlayRow['duration'] ?? NULL,
    'organizer' => $overlayRow['organizer'] ?? NULL,
    'tag' => $overlayRow['tag'] ?? NULL,
    'imageUrl' => $overlayRow['imageUrl'] ?? NULL,
    'attendees' => $attendees,
    'attendeeCount' => count($attendees),
    'attributes' => [
      'title' => $node->label(),
      'body' => ['value' => $body],
      'field_event_location' => $location,
      'field_event_date' => $start ? ['value' => $start] : NULL,
      'field_event_date_end' => $end ? ['value' => $end] : NULL,
      'field_content_visibility' => $node->hasField('field_content_visibility') && !$node->get('field_content_visibility')->isEmpty()
        ? (string) $node->get('field_content_visibility')->value
        : 'public',
      'created' => date('c', (int) $node->getCreatedTime()),
      // UI extras mirrored for convenience
      'field_time' => $overlayRow['time'] ?? NULL,
      'field_duration' => $overlayRow['duration'] ?? NULL,
      'field_organizer' => $overlayRow['organizer'] ?? NULL,
      'field_tag' => $overlayRow['tag'] ?? NULL,
      'field_event_image' => $overlayRow['imageUrl'] ?? NULL,
    ],
  ];
}

function events_proxy_extract_attrs($payload) {
  $attrs = $payload['attributes'] ?? $payload;
  if (!is_array($attrs)) {
    $attrs = [];
  }
  // Flatten nested JSON:API-style values.
  $out = [];
  $out['title'] = trim((string) ($attrs['title'] ?? $payload['title'] ?? 'Untitled event'));
  $body = $attrs['body'] ?? $payload['description'] ?? $payload['body'] ?? '';
  if (is_array($body)) {
    $body = $body['value'] ?? '';
  }
  $out['body'] = (string) $body;
  $out['location'] = (string) ($attrs['field_event_location'] ?? $attrs['field_location'] ?? $payload['location'] ?? '');
  $start = $attrs['field_event_date'] ?? $payload['field_event_date'] ?? NULL;
  $end = $attrs['field_event_date_end'] ?? $payload['field_event_date_end'] ?? NULL;
  if (is_array($start)) {
    $start = $start['value'] ?? '';
  }
  if (is_array($end)) {
    $end = $end['value'] ?? '';
  }
  $out['start'] = (string) $start;
  $out['end'] = (string) $end;
  $out['visibility'] = (string) ($attrs['field_content_visibility'] ?? 'public');
  $out['time'] = $attrs['field_time'] ?? $payload['time'] ?? NULL;
  $out['duration'] = $attrs['field_duration'] ?? $payload['duration'] ?? NULL;
  $out['organizer'] = $attrs['field_organizer'] ?? $payload['organizer'] ?? NULL;
  $out['tag'] = $attrs['field_tag'] ?? $payload['tag'] ?? NULL;
  $out['imageUrl'] = $attrs['field_event_image'] ?? $payload['imageUrl'] ?? $payload['image'] ?? NULL;
  return $out;
}

function events_proxy_apply_node(\Drupal\node\NodeInterface $node, array $attrs) {
  if (!empty($attrs['title'])) {
    $node->setTitle($attrs['title']);
  }
  if ($node->hasField('body')) {
    $node->set('body', ['value' => $attrs['body'] ?? '', 'format' => 'basic_html']);
  }
  if ($node->hasField('field_event_location') && isset($attrs['location'])) {
    $node->set('field_event_location', $attrs['location']);
  }
  if ($node->hasField('field_event_date') && !empty($attrs['start'])) {
    $node->set('field_event_date', ['value' => $attrs['start']]);
  }
  if ($node->hasField('field_event_date_end') && !empty($attrs['end'])) {
    $node->set('field_event_date_end', ['value' => $attrs['end']]);
  }
  if ($node->hasField('field_content_visibility')) {
    $node->set('field_content_visibility', $attrs['visibility'] ?: 'public');
  }
}

try {
  $account = \Drupal::currentUser();

  if ($method === 'GET') {
    $storage = \Drupal::entityTypeManager()->getStorage('node');
    $nids = $storage->getQuery()
      ->condition('type', 'event')
      ->accessCheck(FALSE)
      ->sort('created', 'DESC')
      ->range(0, 100)
      ->execute();
    $data = [];
    if (!empty($nids)) {
      foreach ($storage->loadMultiple($nids) as $node) {
        $uuid = $node->uuid();
        $data[] = events_proxy_map_node($node, events_proxy_overlay_get($overlay, $uuid));
      }
    }
    openserver_json(['data' => $data]);
  }

  if (!$account->isAuthenticated()) {
    openserver_json(['error' => 'Authentication required', 'message' => 'Authentication required'], 401);
  }

  $input = openserver_json_input();
  $payload = $input['data'] ?? $input;
  if (!is_array($payload)) {
    $payload = [];
  }

  if ($method === 'POST') {
    $rsvpAction = strtolower(trim((string) ($_GET['action'] ?? $payload['action'] ?? '')));
    if ($rsvpAction === 'rsvp') {
      $eid = $id ?: ($payload['id'] ?? $payload['uuid'] ?? NULL);
      if (!$eid) {
        openserver_json(['error' => 'Missing event id'], 400);
      }
      $storage = \Drupal::entityTypeManager()->getStorage('node');
      $nodes = $storage->loadByProperties(['uuid' => $eid, 'type' => 'event']);
      $node = $nodes ? reset($nodes) : NULL;
      if (!$node && ctype_digit((string) $eid)) {
        $node = $storage->load((int) $eid);
      }
      if (!$node || $node->bundle() !== 'event') {
        openserver_json(['error' => 'Event not found'], 404);
      }
      $uuid = $node->uuid();
      $row = events_proxy_overlay_get($overlay, $uuid);
      $list = isset($row['attendees']) && is_array($row['attendees']) ? array_values($row['attendees']) : [];

      $meUid = (int) $account->id();
      $meUsername = (string) $account->getAccountName();
      $meName = (string) $account->getDisplayName();
      $foundIdx = -1;
      foreach ($list as $idx => $att) {
        if (!is_array($att)) {
          continue;
        }
        $aUid = (int) ($att['uid'] ?? 0);
        $aUser = (string) ($att['username'] ?? '');
        if (($meUid > 0 && $aUid === $meUid) || ($meUsername !== '' && strcasecmp($aUser, $meUsername) === 0)) {
          $foundIdx = $idx;
          break;
        }
      }

      $goingNow = FALSE;
      if ($foundIdx >= 0) {
        array_splice($list, $foundIdx, 1);
        $goingNow = FALSE;
      } else {
        $list[] = [
          'uid' => $meUid,
          'username' => $meUsername,
          'name' => $meName ?: $meUsername,
        ];
        $goingNow = TRUE;
      }

      $row['attendees'] = array_values($list);
      $overlay[$uuid] = $row;
      openserver_kv_set($COLLECTION, $OVERLAY_KEY, $overlay);

      openserver_json([
        'status' => 'success',
        'going' => $goingNow,
        'data' => events_proxy_map_node($node, $row),
      ]);
    }

    $attrs = events_proxy_extract_attrs($payload);
    if ($attrs['title'] === '') {
      openserver_json(['error' => 'Title is required'], 400);
    }
    if (empty($attrs['start'])) {
      $attrs['start'] = date('Y-m-d') . 'T00:00:00+00:00';
    }
    if (empty($attrs['end'])) {
      $attrs['end'] = date('Y-m-d') . 'T23:59:59+00:00';
    }
    $node = \Drupal\node\Entity\Node::create([
      'type' => 'event',
      'title' => $attrs['title'],
      'uid' => $account->id(),
      'status' => 1,
    ]);
    events_proxy_apply_node($node, $attrs);
    $node->save();
    $uuid = $node->uuid();
    $overlay[$uuid] = array_filter([
      'time' => $attrs['time'],
      'duration' => $attrs['duration'],
      'organizer' => $attrs['organizer'],
      'tag' => $attrs['tag'],
      'imageUrl' => $attrs['imageUrl'],
      'location' => $attrs['location'],
    ], static fn($v) => $v !== NULL && $v !== '');
    openserver_kv_set($COLLECTION, $OVERLAY_KEY, $overlay);
    openserver_json([
      'status' => 'success',
      'data' => events_proxy_map_node($node, $overlay[$uuid]),
    ], 201);
  }

  if ($method === 'PATCH') {
    $eid = $id ?: ($payload['id'] ?? $payload['uuid'] ?? NULL);
    if (!$eid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $storage = \Drupal::entityTypeManager()->getStorage('node');
    $nodes = $storage->loadByProperties(['uuid' => $eid, 'type' => 'event']);
    $node = $nodes ? reset($nodes) : NULL;
    if (!$node) {
      // Fallback: treat as nid.
      if (ctype_digit((string) $eid)) {
        $node = $storage->load((int) $eid);
      }
    }
    if (!$node || $node->bundle() !== 'event') {
      openserver_json(['error' => 'Event not found'], 404);
    }
    $attrs = events_proxy_extract_attrs($payload);
    events_proxy_apply_node($node, $attrs);
    $node->save();
    $uuid = $node->uuid();
    $prev = events_proxy_overlay_get($overlay, $uuid);
    $overlay[$uuid] = array_filter([
      'time' => $attrs['time'] ?? ($prev['time'] ?? NULL),
      'duration' => $attrs['duration'] ?? ($prev['duration'] ?? NULL),
      'organizer' => $attrs['organizer'] ?? ($prev['organizer'] ?? NULL),
      'tag' => $attrs['tag'] ?? ($prev['tag'] ?? NULL),
      'imageUrl' => $attrs['imageUrl'] ?? ($prev['imageUrl'] ?? NULL),
      'location' => $attrs['location'] !== '' ? $attrs['location'] : ($prev['location'] ?? NULL),
      'attendees' => $prev['attendees'] ?? NULL,
    ], static fn($v) => $v !== NULL && $v !== '');
    openserver_kv_set($COLLECTION, $OVERLAY_KEY, $overlay);
    openserver_json([
      'status' => 'success',
      'data' => events_proxy_map_node($node, $overlay[$uuid]),
    ]);
  }

  if ($method === 'DELETE') {
    $eid = $id ?: ($payload['id'] ?? $payload['uuid'] ?? NULL);
    if (!$eid) {
      openserver_json(['error' => 'Missing id'], 400);
    }
    $storage = \Drupal::entityTypeManager()->getStorage('node');
    $nodes = $storage->loadByProperties(['uuid' => $eid, 'type' => 'event']);
    $node = $nodes ? reset($nodes) : NULL;
    if (!$node && ctype_digit((string) $eid)) {
      $node = $storage->load((int) $eid);
    }
    if (!$node || $node->bundle() !== 'event') {
      openserver_json(['error' => 'Event not found'], 404);
    }
    $uuid = $node->uuid();
    $node->delete();
    unset($overlay[$uuid]);
    openserver_kv_set($COLLECTION, $OVERLAY_KEY, $overlay);
    openserver_json(['status' => 'success']);
  }

  openserver_json(['error' => 'Invalid request'], 400);
} catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage(), 'message' => $e->getMessage()], 500);
}
