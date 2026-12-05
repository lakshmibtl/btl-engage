<?php
/**
 * Robust Backend Polls Proxy
 * Persists polls in the core Drupal MySQL database using the State API!
 */
header('Access-Control-Allow-Origin: http://172.30.0.190:3002');
header('Access-Control-Allow-Credentials: true');
header('Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

use Drupal\Core\DrupalKernel;
use Symfony\Component\HttpFoundation\Request;

// Bootstrap Drupal
$autoloader = require 'autoload.php';
$request = Request::createFromGlobals();
$kernel = DrupalKernel::createFromRequest($request, $autoloader, 'prod');
$kernel->boot();
$kernel->preHandle($request);

$state = \Drupal::state();
$STATE_KEY = 'openserver_polls_data_v1';

// Migration: Check if we need to migrate the old polls_data.json into MySQL
$file = __DIR__ . '/polls_data.json';
if (file_exists($file)) {
    $fileData = file_get_contents($file);
    if ($fileData) {
        $parsed = json_decode($fileData, true);
        if (is_array($parsed) && count($parsed) > 0) {
            $existing = $state->get($STATE_KEY, []);
            // If MySQL is empty but flat file has data, migrate it!
            if (empty($existing)) {
                $state->set($STATE_KEY, $parsed);
            }
        }
    }
}
try {
    // Fetch all polls from the MySQL database (key_value table)
    $polls = $state->get($STATE_KEY, []);

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        header('Content-Type: application/json');
        echo json_encode($polls);
        exit;
    }

    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $input = file_get_contents('php://input');
        $newPoll = json_decode($input, true);
        
        if ($newPoll && isset($newPoll['id'])) {
            // Prepend the new poll
            array_unshift($polls, $newPoll);
            $state->set($STATE_KEY, $polls);
            
            // Create an activity stream message entity programmatically
            try {
                $msg_storage = \Drupal::entityTypeManager()->getStorage('message');
                $msg = $msg_storage->create([
                    'template' => 'create_poll',
                    'uid' => 1, // System / Admin
                ]);
                if ($msg->hasField('field_activity_message')) {
                    $msg->set('field_activity_message', '📊 A new poll was created: ' . ($newPoll['question'] ?? 'Untitled Poll'));
                }
                $msg->save();
            } catch (\Throwable $e) { }
            
            header('Content-Type: application/json');
            echo json_encode(['status' => 'success']);
            exit;
        }
    }

    if ($_SERVER['REQUEST_METHOD'] === 'PATCH') {
        $input = file_get_contents('php://input');
        $patchData = json_decode($input, true);
        
        if ($patchData && isset($patchData['id'])) {
            $updated = false;
            foreach ($polls as &$p) {
                if ($p['id'] === $patchData['id']) {
                    if (isset($patchData['userVotes'])) $p['userVotes'] = $patchData['userVotes'];
                    if (isset($patchData['totalVotes'])) $p['totalVotes'] = $patchData['totalVotes'];
                    if (isset($patchData['options'])) $p['options'] = $patchData['options'];
                    if (isset($patchData['question'])) $p['question'] = $patchData['question'];
                    if (isset($patchData['category'])) $p['category'] = $patchData['category'];
                    if (isset($patchData['author'])) $p['author'] = $patchData['author'];
                    if (isset($patchData['role'])) $p['role'] = $patchData['role'];
                    if (isset($patchData['avatar'])) $p['avatar'] = $patchData['avatar'];
                    if (isset($patchData['status'])) $p['status'] = $patchData['status'];
                    $updated = true;
                    break;
                }
            }
            if (!$updated) {
                // If it is a default/local poll not yet in the DB, store it!
                $polls[] = $patchData;
                $updated = true;
            }
            if ($updated) {
                // Save updated array back to Database!
                $state->set($STATE_KEY, $polls);
                header('Content-Type: application/json');
                echo json_encode(['status' => 'success']);
                exit;
            }
        }
    }

    http_response_code(400);
    header('Content-Type: application/json');
    echo json_encode(['error' => 'Invalid request']);
    exit;

} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['error' => $e->getMessage()]);
    exit;
}
