/** Shared helpers for post photo/video uploads and rendering. */

import { fetchCurrentSessionUser } from './session';

export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'];
/** Formats Drupal field_post_image rejects or browsers cannot reliably decode. */
export const UNSUPPORTED_IMAGE_EXTENSIONS = ['heic', 'heif', 'avif'];
export const UNSUPPORTED_IMAGE_TYPES = [
  'image/heic',
  'image/heif',
  'image/avif',
];

/** Browser-friendly accept — long mixed lists break Safari/macOS pickers. */
export const MEDIA_ACCEPT = 'image/*,video/*';

export function fileExtension(name = '') {
  const parts = String(name).split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

export function isUnsupportedImageFile(file) {
  if (!file) return false;
  const ext = fileExtension(file.name);
  const type = String(file.type || '').toLowerCase();
  return (
    UNSUPPORTED_IMAGE_EXTENSIONS.includes(ext) ||
    UNSUPPORTED_IMAGE_TYPES.includes(type)
  );
}

export function isVideoFile(file) {
  if (!file) return false;
  const ext = fileExtension(file.name);
  const type = String(file.type || '').toLowerCase();
  return (
    type.startsWith('video/') ||
    VIDEO_EXTENSIONS.includes(ext) ||
    // WhatsApp / iOS sometimes omit mime or use octet-stream with .mp4
    (type === 'application/octet-stream' && VIDEO_EXTENSIONS.includes(ext))
  );
}

export function isImageFile(file) {
  if (!file) return false;
  if (isUnsupportedImageFile(file)) return false;
  const ext = fileExtension(file.name);
  const type = String(file.type || '').toLowerCase();
  return (
    type.startsWith('image/') ||
    IMAGE_EXTENSIONS.includes(ext)
  );
}

/**
 * Confirm Drupal session is still valid before upload/publish.
 * Throws Error with message suitable for friendlyMediaError / modal.
 */
export async function assertAuthenticated(_apiBase) {
  try {
    const me = await fetchCurrentSessionUser({ force: true });
    if (!me?.authenticated) {
      throw new Error('Sign in again to upload');
    }
    return me;
  } catch (err) {
    if (/sign in again/i.test(String(err?.message || ''))) throw err;
    throw new Error('Sign in again to upload');
  }
}

export function isVideoUrl(url = '') {
  return /\.(mp4|webm|mov)(\?|$)/i.test(String(url)) ||
    /[?&](?:mime|type)=video\//i.test(String(url));
}

export function mediaFileUrl(fileId) {
  // Lazy import avoided — callers pass getApiUrl result via base if needed.
  return fileId;
}

/**
 * Ensure Drupal has field_post_video (idempotent). Safe to call before uploads.
 */
export async function ensurePostVideoField(apiBase) {
  try {
    await fetch(`${apiBase}/ensure_post_video_field.php`, {
      credentials: 'include',
      cache: 'no-store',
    });
  } catch (_) {
    // Upload will fail with a clear error if field is missing.
  }
}

export function classifyComposerFiles(files, { showToast } = {}) {
  const images = [];
  const videos = [];
  for (const file of files) {
    if (isUnsupportedImageFile(file)) {
      showToast?.(
        `"${file.name}" is HEIC/HEIF/AVIF and cannot be uploaded. Convert to JPG or PNG first.`
      );
      continue;
    }
    if (isVideoFile(file)) {
      if (file.size > VIDEO_MAX_BYTES) {
        showToast?.(
          `"${file.name}" is too large (max 50 MB). Pick a shorter clip or compress it first.`
        );
        continue;
      }
      videos.push(file);
    } else if (isImageFile(file)) {
      images.push(file);
    } else {
      showToast?.(
        `"${file.name}" is not supported. Use JPG, PNG, GIF, WebP, MP4, WebM, or MOV.`
      );
    }
  }
  return { images, videos };
}

/** Human-readable upload/share errors for the media modal. */
export function friendlyMediaError(err) {
  const raw = String(err?.message || err || '');
  const lower = raw.toLowerCase();
  if (/sign in again to upload/.test(lower)) {
    return 'Sign in again to upload';
  }
  if (/heic|heif|avif/.test(lower)) {
    return 'HEIC/HEIF/AVIF photos are not supported. Convert to JPG or PNG and try again.';
  }
  if (/415|unsupported media type|no route found that matches/.test(lower)) {
    return 'Upload format was rejected by the server. Please try again.';
  }
  if (/413|entity too large|request entity|too large for the server|post_max|upload_max/.test(lower)) {
    return 'File is too large for the server. Try a shorter video or a smaller photo.';
  }
  if (/422|not allowed|file.?extensions|unsupported media|invalid file|this value should be of the correct primitive type/.test(lower)) {
    return 'This file type is not allowed. Use JPG, PNG, GIF, WebP, MP4, WebM, or MOV.';
  }
  if (/add post entities/.test(lower) || /401|403|forbidden|unauthorized|access denied|csrf/.test(lower)) {
    return 'You need to sign in again to upload.';
  }
  if (/failed to fetch|networkerror|network error|load failed/.test(lower)) {
    return 'Network error — check your connection and try again.';
  }
  if (/could not load video|could not load image/.test(lower)) {
    return 'Could not read that file. Try another photo or video.';
  }
  // Prefer Drupal JSON:API detail when present in the message
  const detailMatch = raw.match(/"detail"\s*:\s*"([^"]+)"/i);
  if (detailMatch?.[1]) {
    const d = detailMatch[1].replace(/\\"/g, '"').trim();
    if (d) return d.length > 160 ? `${d.slice(0, 157)}…` : d;
  }
  // Strip trailing JSON API bodies
  const cleaned = raw.replace(/\s*\{[\s\S]*\}\s*$/, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length > 160) {
    return `${cleaned.slice(0, 157)}…`;
  }
  return cleaned || 'Something went wrong. Please try again.';
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

const EXT_MIME = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** Resolve a real Content-Type for JSON:API binary upload. */
export function resolveUploadContentType(file) {
  const type = String(file?.type || '').trim().toLowerCase();
  if (type && type !== 'application/octet-stream') {
    return type;
  }
  const ext = fileExtension(file?.name || '');
  return EXT_MIME[ext] || 'application/octet-stream';
}

/** Sanitize filename for Content-Disposition (keep extension, no path/encoding). */
export function sanitizeUploadFilename(name = '') {
  const base = String(name).split(/[/\\]/).pop() || 'upload';
  // Allow letters, digits, dot, dash, underscore, space; collapse others.
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim();
  return cleaned || 'upload';
}

/**
 * Upload a binary file to a post field via JSON:API.
 * Drupal requires Content-Type: application/octet-stream on binary uploads;
 * MIME is derived from the Content-Disposition filename extension.
 * @param {string} apiBase
 * @param {string} fieldPath e.g. field_post_image | field_post_video
 * @param {File} file
 * @param {string} token CSRF
 * @param {{ onProgress?: (pct: number) => void }} [opts]
 * @returns {Promise<string>} file UUID
 */
export async function uploadPostBinary(apiBase, fieldPath, file, token, opts = {}) {
  // Ensure filename has a real extension so Drupal stores the correct filemime.
  let filename = sanitizeUploadFilename(file?.name || 'upload');
  const ext = fileExtension(filename);
  if (!ext || !EXT_MIME[ext]) {
    const guessed = resolveUploadContentType(file);
    const map = {
      'video/mp4': 'mp4',
      'video/webm': 'webm',
      'video/quicktime': 'mov',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',
    };
    const add = map[guessed];
    if (add) filename = `${filename.replace(/\.[^.]+$/, '') || 'upload'}.${add}`;
  }

  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const url = `${apiBase}/jsonapi/post/photo/${fieldPath}`;

  // XHR so we can report upload byte progress (fetch has no upload progress).
  const responseText = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/vnd.api+json');
    // Required by Drupal JSON:API binary upload routes (other types → 415).
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('Content-Disposition', `file; filename="${filename}"`);
    xhr.setRequestHeader('X-CSRF-Token', token);

    if (onProgress && xhr.upload) {
      // Kick off so UI shows a bar immediately (small files finish before first event).
      onProgress(1);
      xhr.upload.onloadstart = () => onProgress(2);
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.max(1, Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
          onProgress(pct);
          return;
        }
        // Some proxies omit Content-Length — still nudge the bar from bytes sent.
        if (evt.loaded > 0) {
          const approxTotal = Math.max(Number(file?.size) || 0, evt.loaded);
          const pct = Math.max(1, Math.min(90, Math.round((evt.loaded / approxTotal) * 100)));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(xhr.responseText || '');
      } else {
        reject(
          new Error(
            `Upload failed for "${file.name}" (${xhr.status}): ${xhr.responseText || ''}`
          )
        );
      }
    };
    xhr.onerror = () => reject(new Error(`Network error uploading "${file.name}"`));
    xhr.onabort = () => reject(new Error(`Upload aborted for "${file.name}"`));
    xhr.send(file);
  });

  let fileData;
  try {
    fileData = JSON.parse(responseText);
  } catch (err) {
    throw new Error(`Invalid upload response for "${file.name}"`);
  }
  if (!fileData.data?.id) {
    throw new Error(`No file ID returned for "${file.name}"`);
  }
  return fileData.data.id;
}
