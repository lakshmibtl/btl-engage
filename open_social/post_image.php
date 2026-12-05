<?php

require_once __DIR__ . '/openserver_bootstrap.php';

openserver_cors('GET, HEAD, OPTIONS');
openserver_boot();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($method !== 'GET' && $method !== 'HEAD') {
    http_response_code(405);
    exit;
}

$fileId = trim($_GET['file_id'] ?? '');

if ($fileId === '') {
    http_response_code(400);
    exit('Missing file_id');
}

/**
 * Map a filename extension to a media MIME type.
 */
function post_image_mime_from_extension(string $path): ?string {
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $map = [
        'mp4' => 'video/mp4',
        'webm' => 'video/webm',
        'mov' => 'video/quicktime',
        'm4v' => 'video/mp4',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'gif' => 'image/gif',
        'webp' => 'image/webp',
    ];
    return $map[$ext] ?? NULL;
}

/**
 * Resolve a usable Content-Type for images/videos.
 * Prefer Drupal video/image MIME; otherwise sniff from extension / file.
 */
function post_image_resolve_mime($file, string $realPath): string {
    $mime = (string) ($file->getMimeType() ?: '');
    if ($mime !== '' && (str_starts_with($mime, 'video/') || str_starts_with($mime, 'image/'))) {
        return $mime;
    }

    $fromExt = post_image_mime_from_extension($file->getFilename() ?: $realPath);
    if ($fromExt) {
        return $fromExt;
    }

    $fromExt = post_image_mime_from_extension($realPath);
    if ($fromExt) {
        return $fromExt;
    }

    if (function_exists('mime_content_type')) {
        $detected = @mime_content_type($realPath);
        if (is_string($detected) && $detected !== '' && $detected !== 'application/octet-stream') {
            return $detected;
        }
    }

    return $mime !== '' ? $mime : 'application/octet-stream';
}

/**
 * Stream a byte range (or full file) with Accept-Ranges support.
 */
function post_image_serve_file(string $realPath, string $mime): void {
    $size = filesize($realPath);
    if ($size === FALSE) {
        http_response_code(404);
        exit('Physical file not found');
    }

    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, HEAD, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Range');
    header('Cross-Origin-Resource-Policy: cross-origin');
    header('Content-Type: ' . $mime);
    header('Accept-Ranges: bytes');
    header('Cache-Control: public, max-age=31536000');

    $isHead = (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD');

    $rangeHeader = $_SERVER['HTTP_RANGE'] ?? '';
    if ($rangeHeader === '' || !preg_match('/^bytes=/i', $rangeHeader)) {
        header('Content-Length: ' . $size);
        if (!$isHead) {
            readfile($realPath);
        }
        exit;
    }

    // Support a single range: bytes=START-END
    if (!preg_match('/^bytes=(\d*)-(\d*)$/i', trim($rangeHeader), $m)) {
        http_response_code(416);
        header("Content-Range: bytes */{$size}");
        exit;
    }

    $start = $m[1] === '' ? NULL : (int) $m[1];
    $end = $m[2] === '' ? NULL : (int) $m[2];

    if ($start === NULL && $end === NULL) {
        http_response_code(416);
        header("Content-Range: bytes */{$size}");
        exit;
    }

    // Suffix range: bytes=-N (last N bytes)
    if ($start === NULL) {
        $length = min($end, $size);
        $start = $size - $length;
        $end = $size - 1;
    }
    else {
        if ($end === NULL || $end >= $size) {
            $end = $size - 1;
        }
    }

    if ($start < 0 || $start >= $size || $end < $start) {
        http_response_code(416);
        header("Content-Range: bytes */{$size}");
        exit;
    }

    $length = $end - $start + 1;

    http_response_code(206);
    header("Content-Range: bytes {$start}-{$end}/{$size}");
    header('Content-Length: ' . $length);

    if ($isHead) {
        exit;
    }

    $fp = fopen($realPath, 'rb');
    if ($fp === FALSE) {
        http_response_code(500);
        exit('Image error');
    }

    fseek($fp, $start);
    $remaining = $length;
    $chunk = 8192;
    while ($remaining > 0 && !feof($fp)) {
        $read = ($remaining > $chunk) ? $chunk : $remaining;
        $data = fread($fp, $read);
        if ($data === FALSE) {
            break;
        }
        echo $data;
        $remaining -= strlen($data);
        if (connection_aborted()) {
            break;
        }
    }
    fclose($fp);
    exit;
}

try {

    $fileStorage = \Drupal::entityTypeManager()
        ->getStorage('file');

    /*
     * The frontend sends the FILE UUID.
     * First try numeric fid, otherwise find the file by UUID.
     */
    if (ctype_digit($fileId)) {

        $file = $fileStorage->load((int) $fileId);

    } else {

        $files = $fileStorage->loadByProperties([
            'uuid' => $fileId,
        ]);

        $file = reset($files);
    }

    if (!$file) {
        http_response_code(404);
        exit('File not found');
    }

    $uri = $file->getFileUri();

    if (!$uri) {
        http_response_code(404);
        exit('File URI not found');
    }

    $fileSystem = \Drupal::service('file_system');

    $realPath = $fileSystem->realpath($uri);

    if (!$realPath || !is_file($realPath)) {
        http_response_code(404);
        exit('Physical file not found');
    }

    $mime = post_image_resolve_mime($file, $realPath);
    post_image_serve_file($realPath, $mime);

} catch (\Throwable $e) {

    \Drupal::logger('post_image')->error(
        'Image error: @message',
        [
            '@message' => $e->getMessage(),
        ]
    );

    http_response_code(500);
    exit('Image error');
}
