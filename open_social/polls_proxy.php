<?php
require_once __DIR__ . '/openserver_bootstrap.php';
openserver_cors();
openserver_boot();

/**
 * Apply a user vote to a poll (toggle off, switch, or first vote).
 * Returns null on success, or an error message string.
 */
function openserver_poll_apply_vote(array &$poll, string $optionId, string $username): ?string {
  $status = $poll['status'] ?? 'Active';
  if ($status === 'Closed' || $status === 'Inactive') {
    return 'Poll is closed and no longer accepts votes';
  }

  if (!isset($poll['options']) || !is_array($poll['options'])) {
    return 'Poll has no options';
  }

  $optionFound = FALSE;
  foreach ($poll['options'] as $opt) {
    if (($opt['id'] ?? '') === $optionId) {
      $optionFound = TRUE;
      break;
    }
  }
  if (!$optionFound) {
    return 'Invalid option id';
  }

  if (!isset($poll['userVotes']) || !is_array($poll['userVotes'])) {
    $poll['userVotes'] = [];
  }

  $previousVotedId = $poll['userVotes'][$username] ?? NULL;
  $isToggleOff = $previousVotedId === $optionId;

  foreach ($poll['options'] as &$opt) {
    $optId = $opt['id'] ?? '';
    if ($optId === $optionId) {
      $opt['votes'] = max(0, (int) ($opt['votes'] ?? 0) + ($isToggleOff ? -1 : 1));
    }
    elseif ($previousVotedId && $optId === $previousVotedId && !$isToggleOff) {
      $opt['votes'] = max(0, (int) ($opt['votes'] ?? 0) - 1);
    }
  }
  unset($opt);

  if ($isToggleOff) {
    unset($poll['userVotes'][$username]);
  }
  else {
    $poll['userVotes'][$username] = $optionId;
  }

  $poll['totalVotes'] = array_reduce($poll['options'], function ($sum, $opt) {
    return $sum + (int) ($opt['votes'] ?? 0);
  }, 0);

  return NULL;
}

$COLLECTION = 'polls';
$STATE_KEY = 'openserver_polls_data_v1';
$polls = openserver_kv_get($COLLECTION, $STATE_KEY, []);
if (!is_array($polls)) {
  $polls = [];
}
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$id = openserver_path_id('polls_proxy.php') ?: ($_GET['id'] ?? NULL);

try {
  if ($method === 'GET') {
    openserver_json(array_values($polls));
  }

  $input = openserver_json_input();

  if ($method === 'POST') {
    $newPoll = !empty($input['id']) ? $input : ($input['data'] ?? []);
    if (empty($newPoll['id'])) {
      $newPoll['id'] = 'poll-' . time();
    }
    if (empty($newPoll['created'])) {
      $newPoll['created'] = date(DATE_ATOM);
    }
    if (empty($newPoll['status'])) {
      $newPoll['status'] = 'Active';
    }
    if (!isset($newPoll['userVotes']) || !is_array($newPoll['userVotes'])) {
      $newPoll['userVotes'] = [];
    }
    array_unshift($polls, $newPoll);
    openserver_kv_set($COLLECTION, $STATE_KEY, array_values($polls));
    openserver_json(['status' => 'success', 'data' => $newPoll], 201);
  }

  if ($method === 'PATCH') {
    $patchData = !empty($input['id']) ? $input : ($input['data'] ?? []);
    if (empty($patchData['id'])) {
      openserver_json(['error' => 'Missing poll id'], 400);
    }

    $isVoteRequest = !empty($patchData['optionId']) && !empty($patchData['username']);
    $updated = FALSE;

    if ($isVoteRequest) {
      $optionId = (string) $patchData['optionId'];
      $username = (string) $patchData['username'];
      foreach ($polls as &$p) {
        if (($p['id'] ?? '') === $patchData['id']) {
          $voteError = openserver_poll_apply_vote($p, $optionId, $username);
          if ($voteError !== NULL) {
            unset($p);
            openserver_json(['error' => $voteError], 400);
          }
          // Merge other whitelisted fields after vote math.
          $allowed = ['question', 'category', 'status', 'author', 'authorUid', 'authorUsername', 'role', 'avatar'];
          foreach ($allowed as $key) {
            if (array_key_exists($key, $patchData)) {
              $p[$key] = $patchData[$key];
            }
          }
          $updated = TRUE;
          $patchData = $p;
          break;
        }
      }
      unset($p);
    }
    else {
      foreach ($polls as &$p) {
        if (($p['id'] ?? '') === $patchData['id']) {
          // Whitelist merge — never drop userVotes unless explicitly provided.
          $allowed = ['question', 'category', 'options', 'status', 'totalVotes', 'author', 'authorUid', 'authorUsername', 'role', 'avatar', 'userVotes'];
          foreach ($allowed as $key) {
            if (array_key_exists($key, $patchData)) {
              $p[$key] = $patchData[$key];
            }
          }
          if (!isset($p['userVotes']) || !is_array($p['userVotes'])) {
            $p['userVotes'] = [];
          }
          if (!empty($p['status']) && !in_array($p['status'], ['Active', 'Closed', 'Inactive'], TRUE)) {
            $p['status'] = 'Active';
          }
          $updated = TRUE;
          $patchData = $p;
          break;
        }
      }
      unset($p);
    }

    if (!$updated) {
      if ($isVoteRequest) {
        openserver_json(['error' => 'Poll not found'], 404);
      }
      if (!isset($patchData['userVotes']) || !is_array($patchData['userVotes'])) {
        $patchData['userVotes'] = [];
      }
      $polls[] = $patchData;
    }
    openserver_kv_set($COLLECTION, $STATE_KEY, array_values($polls));
    openserver_json(['status' => 'success', 'data' => $patchData]);
  }

  if ($method === 'DELETE') {
    $deleteId = $id ?: ($input['id'] ?? NULL);
    if (!$deleteId) {
      openserver_json(['error' => 'Missing poll id'], 400);
    }
    $filtered = array_values(array_filter($polls, function ($p) use ($deleteId) {
      return ($p['id'] ?? '') !== $deleteId;
    }));
    openserver_kv_set($COLLECTION, $STATE_KEY, $filtered);
    openserver_json(['status' => 'success']);
  }

  openserver_json(['error' => 'Invalid request'], 400);
} catch (\Throwable $e) {
  openserver_json(['error' => $e->getMessage()], 500);
}
