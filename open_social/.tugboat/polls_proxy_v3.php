<?php
header('Access-Control-Allow-Origin: http://172.30.0.190:3002');
ini_set('display_errors', 1);
ini_set('display_startup_errors', 1);
error_reporting(E_ALL);
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token');
header('Access-Control-Allow-Credentials: true');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

// Bootstrap Drupal
use Drupal\Core\DrupalKernel;
use Symfony\Component\HttpFoundation\Request;

$autoloader = require_once 'autoload.php';
$request = Request::createFromGlobals();
$kernel = DrupalKernel::createFromRequest($request, $autoloader, 'prod');
$kernel->boot();
$kernel->preHandle($request);

$input = [];
$attributes = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true) ?? [];
    $attributes = $input['data']['attributes'] ?? [];
}

// Get current user ID dynamically or from username query parameter
$userId = null;
$username = $_GET['username'] ?? null;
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
    $userId = \Drupal::currentUser()->id() ?: 1;
} 

try {
    $profile_storage = \Drupal::entityTypeManager()->getStorage('profile');
    
    // Find existing profile for this user
    $query = $profile_storage->getQuery()
        ->condition('uid', $userId)
        ->condition('type', 'profile')
        ->accessCheck(FALSE);
    $pids = $query->execute();

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (!empty($pids)) {
            $profile = $profile_storage->load(reset($pids));
            $data = ['id' => $profile->uuid(), 'attributes' => []];
            foreach ($profile->getFields() as $name => $field) {
                if ($name === 'field_profile_image' || $name === 'field_user_avatar') {
                    $url = null;
                    if (!$field->isEmpty()) {
                        $entity = $field->entity;
                        if ($entity) {
                            $file = null;
                            if ($entity->hasField('field_media_image')) {
                                $file = $entity->field_media_image->entity;
                            } elseif ($entity instanceof \Drupal\file\FileInterface) {
                                $file = $entity;
                            }
                            if ($file) {
                                if (\Drupal::service('container')->has('file_url_generator')) {
                                    $url = \Drupal::service('file_url_generator')->generateAbsoluteString($file->getFileUri());
                                } else {
                                    $url = file_create_url($file->getFileUri());
                                }
                            }
                        }
                    }
                    $data['attributes'][$name] = $url;
                } else {
                    $data['attributes'][$name] = $field->getString();
                }
            }
            echo json_encode(['data' => [$data]]);
        } else {
            echo json_encode(['data' => []]);
        }
        exit(0);
    }

    if (!empty($pids)) {
        $profile = $profile_storage->load(reset($pids));
        foreach ($attributes as $key => $value) {
            if ($profile->hasField($key)) {
                $profile->set($key, $value);
            }
        }
        $profile->save();
        echo json_encode(['status' => 'success', 'id' => $profile->uuid()]);
    } else {
        $profile_data = [
            'type' => 'profile',
            'uid' => $userId,
        ];
        $profile = $profile_storage->create($profile_data);
        foreach ($attributes as $key => $value) {
            if ($profile->hasField($key)) {
                $profile->set($key, $value);
            }
        }
        $profile->save();
        echo json_encode(['status' => 'success', 'id' => $profile->uuid()]);
    }
} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode(['status' => 'error', 'message' => $e->getMessage(), 'line' => $e->getLine()]);
}
