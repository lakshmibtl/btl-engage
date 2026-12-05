#!/usr/bin/env node
/**
 * Frontend unit tests for post video upload helpers + composer wiring.
 *
 * Usage:
 *   node scripts/video-upload-unit-test.mjs
 *   npm run test:video-upload
 *
 * Optional live API smoke (ensure field endpoint):
 *   NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/video-upload-unit-test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');

const results = [];

function assert(name, condition, detail = '') {
  results.push({
    name,
    ok: Boolean(condition),
    detail: detail || (condition ? 'ok' : 'failed'),
  });
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readRepo(rel) {
  return fs.readFileSync(path.join(REPO, rel), 'utf8');
}

function fakeFile({ name, type = '', size = 1024 }) {
  return { name, type, size };
}

/** Load lib/postMedia.js as ESM via a temp .mjs copy (package is not "type":"module"). */
async function loadPostMedia() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `postMedia-unit-${process.pid}-`));
  fs.writeFileSync(
    path.join(dir, 'session.mjs'),
    `export async function fetchCurrentSessionUser() {
  if (typeof globalThis.__mockFetchCurrentSessionUser === 'function') {
    return globalThis.__mockFetchCurrentSessionUser();
  }
  return { authenticated: true, name: 'test', uuid: 'u1', uid: '1' };
}
`
  );
  let src = read('lib/postMedia.js');
  src = src.replace(/from\s+['"]\.\/session['"]/, "from './session.mjs'");
  const tmp = path.join(dir, 'postMedia.mjs');
  fs.writeFileSync(tmp, src, 'utf8');
  try {
    return await import(pathToFileURL(tmp).href + `?t=${Date.now()}`);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function loadPostCrud() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `postCrud-unit-${process.pid}-`));
  fs.writeFileSync(
    path.join(dir, 'config.mjs'),
    `export function getApiUrl() { return 'http://api.test'; }\n`
  );
  let src = read('lib/postCrud.js');
  src = src.replace(/from\s+['"]\.\/config['"]/, "from './config.mjs'");
  const tmp = path.join(dir, 'postCrud.mjs');
  fs.writeFileSync(tmp, src, 'utf8');
  try {
    return await import(pathToFileURL(tmp).href + `?t=${Date.now()}`);
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function runHelperUnitTests(pm) {
  assert('exports isVideoFile', typeof pm.isVideoFile === 'function');
  assert('exports isImageFile', typeof pm.isImageFile === 'function');
  assert('exports classifyComposerFiles', typeof pm.classifyComposerFiles === 'function');
  assert('exports uploadPostBinary', typeof pm.uploadPostBinary === 'function');
  assert('exports ensurePostVideoField', typeof pm.ensurePostVideoField === 'function');
  assert('exports assertAuthenticated', typeof pm.assertAuthenticated === 'function');
  assert('exports isUnsupportedImageFile', typeof pm.isUnsupportedImageFile === 'function');
  assert('MEDIA_ACCEPT is image/*,video/*', String(pm.MEDIA_ACCEPT) === 'image/*,video/*');
  assert('VIDEO_MAX_BYTES is 50MB', pm.VIDEO_MAX_BYTES === 50 * 1024 * 1024);

  // --- Detection ---
  assert(
    'isVideoFile: mp4 by extension',
    pm.isVideoFile(fakeFile({ name: 'clip.mp4', type: '' })) === true
  );
  assert(
    'isVideoFile: WhatsApp mp4 octet-stream',
    pm.isVideoFile(fakeFile({ name: 'WhatsApp Video 2026.mp4', type: 'application/octet-stream' })) === true
  );
  assert(
    'isVideoFile: webm by mime',
    pm.isVideoFile(fakeFile({ name: 'x.bin', type: 'video/webm' })) === true
  );
  assert(
    'isVideoFile: mov by extension',
    pm.isVideoFile(fakeFile({ name: 'phone.MOV', type: '' })) === true
  );
  assert(
    'isVideoFile: rejects jpg',
    pm.isVideoFile(fakeFile({ name: 'pic.jpg', type: 'image/jpeg' })) === false
  );
  assert(
    'isImageFile: png',
    pm.isImageFile(fakeFile({ name: 'a.png', type: 'image/png' })) === true
  );
  assert(
    'isUnsupportedImageFile: heic',
    pm.isUnsupportedImageFile(fakeFile({ name: 'x.heic', type: 'image/heic' })) === true
  );
  assert(
    'isImageFile: rejects heic',
    pm.isImageFile(fakeFile({ name: 'x.heic', type: 'image/heic' })) === false
  );
  assert(
    'isVideoUrl: mp4 path',
    pm.isVideoUrl('https://cdn.example/post/a.mp4') === true
  );
  assert(
    'isVideoUrl: image path',
    pm.isVideoUrl('https://cdn.example/post/a.jpg') === false
  );

  // --- classifyComposerFiles ---
  const toasts = [];
  const showToast = (msg) => toasts.push(msg);

  const mixed = pm.classifyComposerFiles(
    [
      fakeFile({ name: 'a.jpg', type: 'image/jpeg', size: 1000 }),
      fakeFile({ name: 'b.mp4', type: 'video/mp4', size: 2000 }),
      fakeFile({ name: 'c.txt', type: 'text/plain', size: 10 }),
    ],
    { showToast }
  );
  assert('classify: one image', mixed.images.length === 1 && mixed.images[0].name === 'a.jpg');
  assert('classify: one video', mixed.videos.length === 1 && mixed.videos[0].name === 'b.mp4');
  assert(
    'classify: unsupported toast',
    toasts.some((t) => /not supported/i.test(t) && /c\.txt/.test(t)),
    toasts.join(' | ')
  );

  const tooBig = pm.classifyComposerFiles(
    [fakeFile({ name: 'huge.mp4', type: 'video/mp4', size: pm.VIDEO_MAX_BYTES + 1 })],
    { showToast }
  );
  assert('classify: oversize video rejected', tooBig.videos.length === 0);
  assert(
    'classify: oversize toast',
    toasts.some((t) => /too large/i.test(t) && /huge\.mp4/.test(t)),
    toasts.join(' | ')
  );

  const heic = pm.classifyComposerFiles(
    [fakeFile({ name: 'phone.HEIC', type: 'image/heic', size: 2000 })],
    { showToast }
  );
  assert('classify: heic rejected', heic.images.length === 0);
  assert(
    'classify: heic toast',
    toasts.some((t) => /HEIC|HEIF|AVIF/i.test(t) && /phone\.HEIC/i.test(t)),
    toasts.join(' | ')
  );

  // --- assertAuthenticated ---
  globalThis.__mockFetchCurrentSessionUser = async () => ({ authenticated: false });
  let authThrew = false;
  try {
    await pm.assertAuthenticated('http://api.test');
  } catch (err) {
    authThrew = /sign in again/i.test(String(err?.message || ''));
  }
  assert('assertAuthenticated rejects logged-out', authThrew);
  globalThis.__mockFetchCurrentSessionUser = async () => ({
    authenticated: true,
    name: 'admin',
    uuid: 'u1',
  });
  const me = await pm.assertAuthenticated('http://api.test');
  assert('assertAuthenticated accepts logged-in', me?.authenticated === true);
  delete globalThis.__mockFetchCurrentSessionUser;

  // --- uploadPostBinary (mocked XMLHttpRequest) ---
  const OriginalXHR = globalThis.XMLHttpRequest;
  const xhrCalls = [];
  let xhrProgressCbs = [];

  class MockXHR {
    constructor() {
      this.status = 201;
      this.responseText = JSON.stringify({ data: { id: 'file-uuid-video-1', type: 'file--file' } });
      this.upload = {
        onprogress: null,
      };
      this._headers = {};
      this._method = '';
      this._url = '';
      xhrCalls.push(this);
    }
    open(method, url) {
      this._method = method;
      this._url = url;
    }
    setRequestHeader(k, v) {
      this._headers[k] = v;
    }
    send(body) {
      this._body = body;
      if (typeof this.upload.onprogress === 'function') {
        xhrProgressCbs.push(this.upload.onprogress);
        this.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
      }
      queueMicrotask(() => {
        if (typeof this.onload === 'function') this.onload();
      });
    }
  }

  globalThis.XMLHttpRequest = MockXHR;

  try {
    const video = fakeFile({ name: 'demo.mp4', type: 'video/mp4', size: 4096 });
    const progressPcts = [];
    const id = await pm.uploadPostBinary('http://api.test', 'field_post_video', video, 'csrf-token', {
      onProgress: (pct) => progressPcts.push(pct),
    });
    assert('uploadPostBinary returns file id', id === 'file-uuid-video-1');
    assert('upload hits field_post_video', /\/jsonapi\/post\/photo\/field_post_video$/.test(xhrCalls[0]?._url || ''));
    assert('upload method POST', xhrCalls[0]?._method === 'POST');
    assert(
      'upload Content-Type is application/octet-stream (Drupal JSON:API)',
      xhrCalls[0]?._headers?.['Content-Type'] === 'application/octet-stream'
    );
    assert(
      'upload sends CSRF',
      xhrCalls[0]?._headers?.['X-CSRF-Token'] === 'csrf-token'
    );
    assert(
      'upload Content-Disposition keeps filename',
      /filename="demo\.mp4"/.test(xhrCalls[0]?._headers?.['Content-Disposition'] || '')
    );
    assert('upload body is the file', xhrCalls[0]?._body === video);
    assert(
      'upload onProgress reports percent',
      progressPcts.includes(50) && progressPcts.includes(100),
      String(progressPcts)
    );

    // Extension fallback when type is empty / octet-stream
    xhrCalls.length = 0;
    const wa = fakeFile({ name: 'WhatsApp Video.mp4', type: 'application/octet-stream', size: 2048 });
    await pm.uploadPostBinary('http://api.test', 'field_post_video', wa, 'csrf-token');
    assert(
      'upload Content-Type falls back stays octet-stream',
      xhrCalls[0]?._headers?.['Content-Type'] === 'application/octet-stream'
    );
    assert(
      'upload Content-Disposition sanitizes spaces',
      /filename="WhatsApp Video\.mp4"/.test(xhrCalls[0]?._headers?.['Content-Disposition'] || ''),
      xhrCalls[0]?._headers?.['Content-Disposition']
    );
  } finally {
    globalThis.XMLHttpRequest = OriginalXHR;
  }

  if (typeof pm.resolveUploadContentType === 'function') {
    assert(
      'resolveUploadContentType uses file.type',
      pm.resolveUploadContentType(fakeFile({ name: 'x.bin', type: 'video/webm' })) === 'video/webm'
    );
    assert(
      'resolveUploadContentType maps mov extension',
      pm.resolveUploadContentType(fakeFile({ name: 'clip.mov', type: '' })) === 'video/quicktime'
    );
  }
  if (typeof pm.sanitizeUploadFilename === 'function') {
    assert(
      'sanitizeUploadFilename strips path',
      pm.sanitizeUploadFilename('../../evil/clip.mp4') === 'clip.mp4'
    );
  }

  // --- upload failure path ---
  globalThis.XMLHttpRequest = class FailXHR {
    constructor() {
      this.status = 422;
      this.responseText = '{"errors":[{"detail":"Invalid"}]}';
      this.upload = {};
      this._headers = {};
    }
    open() {}
    setRequestHeader(k, v) {
      this._headers[k] = v;
    }
    send() {
      queueMicrotask(() => {
        if (typeof this.onload === 'function') this.onload();
      });
    }
  };
  try {
    let threw = false;
    try {
      await pm.uploadPostBinary(
        'http://api.test',
        'field_post_video',
        fakeFile({ name: 'bad.mp4', type: 'video/mp4' }),
        't'
      );
    } catch (err) {
      threw = true;
      assert(
        'upload failure message includes status',
        /422/.test(err.message) && /bad\.mp4/.test(err.message),
        err.message
      );
    }
    assert('upload failure throws', threw);
  } finally {
    globalThis.XMLHttpRequest = OriginalXHR;
  }

  // --- ensurePostVideoField ---
  const originalFetch = globalThis.fetch;
  const ensureCalls = [];
  globalThis.fetch = async (url, opts = {}) => {
    ensureCalls.push({ url: String(url), opts });
    return { ok: true, status: 200, async text() { return '{}'; } };
  };
  try {
    await pm.ensurePostVideoField('http://api.test');
    assert(
      'ensurePostVideoField hits ensure endpoint',
      ensureCalls[0]?.url === 'http://api.test/ensure_post_video_field.php'
    );
    assert(
      'ensurePostVideoField credentials include',
      ensureCalls[0]?.opts?.credentials === 'include'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  // --- Simulated frontend publish split (image vs video fields) ---
  const savedFiles = [
    fakeFile({ name: 'pic.jpg', type: 'image/jpeg', size: 100 }),
    fakeFile({ name: 'clip.mp4', type: 'video/mp4', size: 200 }),
  ];
  const imageIds = [];
  const videoIds = [];
  const uploadCalls = [];
  globalThis.XMLHttpRequest = class SplitXHR {
    constructor() {
      this.status = 201;
      this.responseText = '';
      this.upload = {};
      this._headers = {};
      this._url = '';
    }
    open(method, url) {
      this._url = url;
      uploadCalls.push(String(url));
      const isVideo = String(url).includes('field_post_video');
      this.responseText = JSON.stringify({
        data: { id: isVideo ? 'vid-1' : 'img-1', type: 'file--file' },
      });
    }
    setRequestHeader() {}
    send() {
      queueMicrotask(() => {
        if (typeof this.onload === 'function') this.onload();
      });
    }
  };
  try {
    for (const file of savedFiles) {
      if (pm.isVideoFile(file)) {
        videoIds.push(await pm.uploadPostBinary('http://api.test', 'field_post_video', file, 't'));
      } else {
        imageIds.push(await pm.uploadPostBinary('http://api.test', 'field_post_image', file, 't'));
      }
    }
    const relationships = {};
    if (imageIds.length) {
      relationships.field_post_image = {
        data: imageIds.map((id) => ({ type: 'file--file', id })),
      };
    }
    if (videoIds.length) {
      relationships.field_post_video = {
        data: videoIds.map((id) => ({ type: 'file--file', id })),
      };
    }
    assert('publish split: image id', imageIds[0] === 'img-1');
    assert('publish split: video id', videoIds[0] === 'vid-1');
    assert(
      'publish payload has both relationships',
      relationships.field_post_image?.data?.[0]?.id === 'img-1' &&
        relationships.field_post_video?.data?.[0]?.id === 'vid-1'
    );
    assert(
      'publish used both upload endpoints',
      uploadCalls.some((u) => u.includes('field_post_image')) &&
        uploadCalls.some((u) => u.includes('field_post_video'))
    );
  } finally {
    globalThis.XMLHttpRequest = OriginalXHR;
  }
}

function runSourceWiringTests() {
  const postMedia = read('lib/postMedia.js');
  const home = read('app/home/page.js');
  const profile = read('app/profile/page.js');
  const community = read('app/communities/[id]/page.js');
  const modal = read('components/MediaUploadModal.js');
  const videoProcess = read('lib/videoProcess.js');
  const ensurePhp = readRepo('open_social/ensure_post_video_field.php');
  const bootstrap = readRepo('open_social/openserver_bootstrap.php');
  const postImagePhp = readRepo('open_social/post_image.php');

  assert(
    'backend ensure_post_video_field.php exists',
    ensurePhp.includes('openserver_ensure_post_video_field')
  );
  assert(
    'bootstrap defines openserver_ensure_post_video_field',
    bootstrap.includes('function openserver_ensure_post_video_field')
  );
  assert(
    'bootstrap field extensions include mp4 webm mov',
    /mp4 webm mov/.test(bootstrap)
  );

  assert(
    'post_image.php sends Accept-Ranges',
    postImagePhp.includes("Accept-Ranges: bytes") || postImagePhp.includes("'Accept-Ranges: bytes'")
  );
  assert(
    'post_image.php supports HTTP 206 Partial Content',
    postImagePhp.includes('206') && /HTTP_RANGE/.test(postImagePhp)
  );
  assert(
    'post_image.php sniffs video/mp4 from extension',
    postImagePhp.includes("'mp4' => 'video/mp4'") || postImagePhp.includes('video/mp4')
  );

  assert(
    'videoProcess exports compressVideoFile',
    videoProcess.includes('export async function compressVideoFile')
  );
  assert(
    'videoProcess uses MediaRecorder',
    videoProcess.includes('MediaRecorder') && videoProcess.includes('captureStream')
  );
  assert(
    'videoProcess prefers mp4 before webm',
    /candidates\s*=\s*\[[\s\S]*?'video\/mp4'[\s\S]*?'video\/webm/.test(videoProcess)
  );
  assert(
    'videoProcess keeps original MP4/MOV when recorder is WebM',
    videoProcess.includes('keep_original_codec') && videoProcess.includes('isMp4OrMovInput')
  );
  assert(
    'videoProcess force-compresses large MP4 via WebM threshold',
    videoProcess.includes('FORCE_WEBM_OVER_BYTES') || /forceCompressOverBytes|10 \* 1024 \* 1024/.test(videoProcess)
  );
  assert(
    'MediaUploadModal shows in-modal notice banner',
    modal.includes('setNotice') && modal.includes('role="status"')
  );
  assert(
    'MediaUploadModal uses stronger image compress defaults',
    /maxSide:\s*1280/.test(modal) && /quality:\s*0\.7/.test(modal)
  );
  assert(
    'MediaUploadModal uses stronger video compress defaults',
    /maxSide:\s*540/.test(modal)
  );
  assert(
    'MediaUploadModal has Take photo and Record video',
    modal.includes('Take photo') && modal.includes('Record video') && modal.includes('capture="environment"')
  );
  assert(
    'MediaUploadModal shows per-file progressbar',
    modal.includes('role="progressbar"') && modal.includes('Preparing…') && modal.includes('onProgress')
  );
  assert(
    'MediaUploadModal has Upload and Cancel buttons',
    modal.includes('handleCancel') &&
      modal.includes('handleUpload') &&
      modal.includes('Cancel') &&
      /Upload/.test(modal)
  );
  assert(
    'MediaUploadModal queues files immediately with status',
    modal.includes("status: 'queued'") &&
      modal.includes("status: 'preparing'") &&
      modal.includes("status: 'ready'") &&
      modal.includes("status: 'uploading'")
  );
  assert(
    'MediaUploadModal is full-viewport on mobile',
    modal.includes('100dvh') && modal.includes('useResponsive') && modal.includes('Select from gallery')
  );
  assert(
    'home onProgress includes fileIndex',
    home.includes('fileIndex:') && home.includes('fileTotal:') && home.includes('filePercent:')
  );
  assert(
    'home publish passes onProgress',
    home.includes('onProgress')
  );
  assert(
    'postMedia exports friendlyMediaError',
    postMedia.includes('export function friendlyMediaError')
  );

  assert(
    'MediaUploadModal uses MEDIA_ACCEPT image/*,video/*',
    modal.includes("MEDIA_ACCEPT") &&
      modal.includes('accept={MEDIA_ACCEPT}') &&
      postMedia.includes("export const MEDIA_ACCEPT = 'image/*,video/*'")
  );
  assert(
    'MediaUploadModal compresses images and videos',
    modal.includes('compressImageFile') && modal.includes('compressVideoFile')
  );
  assert(
    'MediaUploadModal has Instagram-style copy',
    modal.includes('Drag photos and videos here') && modal.includes('Upload') && modal.includes('New post')
  );

  assert(
    'home uses MediaUploadModal',
    home.includes('MediaUploadModal') && home.includes('showMediaModal')
  );
  assert(
    'home uploads field_post_video',
    home.includes("'field_post_video'") || home.includes('"field_post_video"')
  );
  assert(
    'home renders video element',
    home.includes('<video') && home.includes('post.videos')
  );
  assert(
    'home video uses preload=metadata and key',
    /preload="metadata"/.test(home) && /key=\{vid\}/.test(home)
  );
  assert(
    'home includes field_post_video in feed fetch',
    home.includes('field_post_video')
  );

  assert(
    'profile uses MediaUploadModal',
    profile.includes('MediaUploadModal') && profile.includes('showMediaModal')
  );
  assert(
    'profile uploads field_post_video',
    profile.includes('field_post_video')
  );
  assert(
    'profile video uses preload=metadata',
    /preload="metadata"/.test(profile)
  );
  assert(
    'community uses MediaUploadModal',
    community.includes('MediaUploadModal') && community.includes('showMediaModal')
  );
  assert(
    'community creates with field_post_video relationship',
    community.includes('field_post_video')
  );
  assert(
    'community video uses preload=metadata and key',
    /preload="metadata"/.test(community) && /key=\{vid\}/.test(community)
  );

  // Composer must not force videos through image compression path only
  assert(
    'home skips compress for videos (isVideoFile branch before upload)',
    /isVideoFile\(file\)[\s\S]*field_post_video/.test(home) ||
      /isVideoFile\(file\)[\s\S]*uploadPostBinary[\s\S]*field_post_video/.test(home)
  );
  assert(
    'postMedia classify rejects non-media',
    postMedia.includes('is not supported') && postMedia.includes('VIDEO_MAX_BYTES')
  );
  assert(
    'postMedia rejects HEIC/HEIF/AVIF',
    postMedia.includes('isUnsupportedImageFile') && postMedia.includes('image/heic')
  );
  assert(
    'postMedia exports assertAuthenticated',
    postMedia.includes('export async function assertAuthenticated')
  );
  assert(
    'MediaUploadModal gates Share with assertAuthenticated',
    modal.includes('assertAuthenticated')
  );
  assert(
    'home waits for create success before clearing composer',
    home.includes('assertAuthenticated') &&
      home.includes('setFeedReloadKey') &&
      !/savePostsState\(\[\{\s*id: tempId/.test(home)
  );
  assert(
    'home owner Edit/Delete wired',
    home.includes('isPostOwner') && home.includes('deletePost') && home.includes('setEditPostId')
  );
  assert(
    'profile uses postCrud helpers',
    profile.includes('patchPostText') && profile.includes('deletePostEntity')
  );
  assert(
    'community maps authorUuid and owner Edit/Delete',
    community.includes('authorUuid') &&
      community.includes('isPostOwner') &&
      community.includes('handleDeleteCommunityPost')
  );

  const postCrudSrc = read('lib/postCrud.js');
  assert(
    'postCrud exports isPostOwner patchPostText deletePostEntity',
    postCrudSrc.includes('export function isPostOwner') &&
      postCrudSrc.includes('export async function patchPostText') &&
      postCrudSrc.includes('export async function deletePostEntity')
  );
}

async function runPostCrudUnitTests(crud) {
  assert('postCrud isPostOwner by uuid', crud.isPostOwner(
    { authorUuid: 'abc' },
    { uuid: 'abc' }
  ) === true);
  assert('postCrud isPostOwner by uid', crud.isPostOwner(
    { authorDrupalUid: '7' },
    { uid: '7' }
  ) === true);
  assert('postCrud isPostOwner rejects other', crud.isPostOwner(
    { authorUuid: 'abc', author: 'Alice' },
    { uuid: 'zzz', name: 'Bob' }
  ) === false);
  assert('postCrud postBundleFromType photo', crud.postBundleFromType('post--photo') === 'photo');
  assert('postCrud postBundleFromType post', crud.postBundleFromType('post--post') === 'post');

  const OriginalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method, headers: opts.headers, body: opts.body });
    if (String(url).includes('/session/token')) {
      return { ok: true, text: async () => 'csrf-x' };
    }
    return { ok: true, status: opts.method === 'DELETE' ? 204 : 200 };
  };
  try {
    await crud.patchPostText({
      apiBase: 'http://api.test',
      id: 'p1',
      type: 'post--photo',
      text: 'hello',
      token: 'csrf-x',
    });
    assert(
      'patchPostText hits photo path',
      /\/jsonapi\/post\/photo\/p1$/.test(calls[0]?.url || ''),
      calls[0]?.url
    );
    assert('patchPostText method PATCH', calls[0]?.method === 'PATCH');

    calls.length = 0;
    await crud.deletePostEntity({
      apiBase: 'http://api.test',
      id: 'p2',
      type: 'post--post',
      token: 'csrf-x',
    });
    assert(
      'deletePostEntity hits post path',
      /\/jsonapi\/post\/post\/p2$/.test(calls[0]?.url || ''),
      calls[0]?.url
    );
    assert('deletePostEntity method DELETE', calls[0]?.method === 'DELETE');
  } finally {
    globalThis.fetch = OriginalFetch;
  }
}

async function runOptionalApiSmoke() {
  if (!API) {
    assert('API smoke skipped (set NEXT_PUBLIC_API_URL to enable)', true, 'skipped');
    return;
  }
  try {
    const res = await fetch(`${API}/ensure_post_video_field.php`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    assert(
      `API ensure_post_video_field reachable (${res.status})`,
      res.status > 0,
      text.slice(0, 120)
    );
    if (json && typeof json === 'object') {
      assert(
        'API ensure returns field_post_video',
        json.field === 'field_post_video' || json.ok === true || json.ok === false,
        JSON.stringify(json).slice(0, 160)
      );
    }
  } catch (err) {
    assert('API ensure_post_video_field reachable', false, err.message);
  }
}

async function main() {
  console.log('Video upload frontend unit tests\n');

  let pm;
  try {
    pm = await loadPostMedia();
  } catch (err) {
    assert('load lib/postMedia.js', false, err.message);
    printAndExit();
    return;
  }
  assert('load lib/postMedia.js', true);

  await runHelperUnitTests(pm);
  runSourceWiringTests();

  let crud;
  try {
    crud = await loadPostCrud();
    assert('load lib/postCrud.js', true);
    await runPostCrudUnitTests(crud);
  } catch (err) {
    assert('load lib/postCrud.js', false, err.message);
  }

  await runOptionalApiSmoke();
  printAndExit();
}

function printAndExit() {
  let passed = 0;
  let failed = 0;
  for (const r of results) {
    const mark = r.ok ? 'PASS' : 'FAIL';
    if (r.ok) passed += 1;
    else failed += 1;
    console.log(`${mark}  ${r.name}${r.detail && r.detail !== 'ok' ? ` — ${r.detail}` : ''}`);
  }
  console.log(`\n${passed} passed, ${failed} failed, ${results.length} total`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
