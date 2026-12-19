/** Owner/Admin post + comment edit & delete helpers via JSON:API with PHP proxy fallback. */

import { getApiUrl } from './config';
import { isAdminPortalRole } from './authRole';
import { ensurePostVideoField, isVideoFile, uploadPostBinary } from './postMedia';

/**
 * Resolve JSON:API bundle path segment from a post type string.
 * @param {string} type e.g. post--photo | post--post | photo | post
 */
export function postBundleFromType(type) {
  const t = String(type || '');
  if (t.includes('photo') || t === 'post--photo') return 'photo';
  return 'post';
}

/**
 * Whether the signed-in user owns this post (or is an admin when allowAdmin is true).
 * Prefer UUID, then Drupal uid, then display-name fallback.
 */
export function isPostOwner(post, currentUser, { allowAdmin = false } = {}) {
  if (!post || !currentUser) return false;
  if (allowAdmin && isAdminPortalRole(currentUser.role, currentUser.name)) return true;

  const postUuid = String(
    post.authorUuid || post.userId || post.user_id || post.relationships?.user_id?.data?.id || ''
  ).toLowerCase();
  const meUuid = String(currentUser.uuid || currentUser.drupalId || '').toLowerCase();
  if (postUuid && meUuid && postUuid === meUuid) return true;

  const postUid = String(
    post.authorDrupalUid ?? post.authorUid ?? post.drupalUid ?? post.uid ?? ''
  ).trim();
  const meUid = String(currentUser.uid ?? '').trim();
  if (postUid && meUid && postUid === meUid) return true;

  const authorName = String(post.author || post.authorName || '').trim().toLowerCase();
  const meName = String(currentUser.name || currentUser.username || '').trim().toLowerCase();
  if (authorName && meName && authorName === meName) return true;

  return false;
}

/**
 * Whether the signed-in user owns this comment (or is an admin when allowAdmin is true).
 */
export function isCommentOwner(comment, currentUser, { allowAdmin = false } = {}) {
  if (!comment || !currentUser) return false;
  if (allowAdmin && isAdminPortalRole(currentUser.role, currentUser.name)) return true;

  const cUuid = String(
    comment.authorUuid || comment.relationships?.uid?.data?.id || ''
  ).toLowerCase();
  const meUuid = String(currentUser.uuid || currentUser.drupalId || '').toLowerCase();
  if (cUuid && meUuid && cUuid === meUuid) return true;

  const cUid = String(
    comment.authorDrupalUid ?? comment.relationships?.uid?.data?.meta?.drupal_internal__target_id ?? ''
  ).trim();
  const meUid = String(currentUser.uid ?? '').trim();
  if (cUid && meUid && cUid === meUid) return true;

  const cAuthor = String(comment.author || comment.authorName || '').trim().toLowerCase();
  const meNames = [currentUser.name, currentUser.username]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  if (cAuthor && meNames.includes(cAuthor)) return true;

  return false;
}

/** Remove a comment and any nested replies from a flat comment array. */
export function removeCommentTreeFromList(comments = [], targetId) {
  if (!targetId) return comments;
  const toRemove = new Set([targetId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of comments) {
      if (!c?.id || toRemove.has(c.id)) continue;
      const pid = c.parentId || c.relationships?.pid?.data?.id || null;
      if (pid && toRemove.has(pid)) {
        toRemove.add(c.id);
        added = true;
      }
    }
  }
  return comments.filter((c) => !toRemove.has(c.id));
}

async function getCsrfToken(apiBase) {
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const res = await fetch(`${base}/session/token`, { credentials: 'include' });
  return res.text();
}

async function deleteViaContentProxy({ apiBase, entityType, id, bundle }) {
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  return fetch(`${base}/content_delete_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ entity_type: entityType, id, bundle }),
  });
}

async function editViaContentProxy({ apiBase, entityType, id, bundle, text }) {
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  return fetch(`${base}/content_edit_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ entity_type: entityType, id, bundle, text: String(text || '') }),
  });
}

/**
 * PATCH field_post text on a post entity (falls back to content_edit_proxy.php if JSON:API denies or fails).
 * @returns {Promise<Response>}
 */
export async function patchPostText({ apiBase, id, type, text, token } = {}) {
  if (!id) throw new Error('Missing post id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const bundle = postBundleFromType(type);
  const apiType = String(type || '').includes('--')
    ? type
    : `post--${bundle}`;

  try {
    const csrf = token || (await getCsrfToken(base));
    const res = await fetch(`${base}/jsonapi/post/${bundle}/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/vnd.api+json',
        Accept: 'application/vnd.api+json',
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({
        data: {
          type: apiType,
          id,
          attributes: {
            field_post: { value: String(text || ''), format: 'basic_html' },
          },
        },
      }),
    });
    if (res.ok) {
      return res;
    }
  } catch (_) {
    // Fall through to content_edit_proxy.php.
  }

  return editViaContentProxy({ apiBase: base, entityType: 'post', id, bundle, text });
}

/**
 * Update post text plus optional image/video attachments (uploads new files, preserves kept IDs,
 * and falls back/uses content_edit_proxy.php so media edits & bundle promotion work cleanly).
 */
export async function updatePostContent({
  apiBase,
  id,
  type = 'post--post',
  text = '',
  imageIds = null,
  videoIds = null,
  newFiles = [],
  onProgress,
} = {}) {
  if (!id) throw new Error('Missing post id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const files = Array.isArray(newFiles) ? newFiles.filter(Boolean) : [];
  const keptImgIds = Array.isArray(imageIds) ? imageIds.filter(Boolean) : [];
  const keptVidIds = Array.isArray(videoIds) ? videoIds.filter(Boolean) : [];

  if (imageIds === null && videoIds === null && files.length === 0) {
    const res = await patchPostText({ apiBase: base, id, type, text });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `Could not update post (${res.status})`);
    }
    return {
      ok: true,
      id,
      replacedId: id,
      type,
      text: String(text || '').trim(),
      imageIds: null,
      videoIds: null,
      imageUrls: null,
      videoUrls: null,
    };
  }

  const uploadedImgIds = [];
  const uploadedVidIds = [];
  if (files.length > 0) {
    const csrf = await getCsrfToken(base);
    if (files.some((f) => isVideoFile(f))) {
      await ensurePostVideoField(base);
    }
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const video = isVideoFile(f);
      const fid = await uploadPostBinary(base, video ? 'field_post_video' : 'field_post_image', f, csrf, {
        onProgress: (pct) => {
          const overall = Math.round(((i + pct / 100) / files.length) * 90);
          onProgress?.({ label: `Uploading ${video ? 'video' : 'photo'} ${i + 1}/${files.length}…`, percent: overall });
        },
      });
      if (video) uploadedVidIds.push(fid);
      else uploadedImgIds.push(fid);
    }
  }

  onProgress?.({ label: 'Saving changes…', percent: 95 });
  const finalImageIds = [...keptImgIds, ...uploadedImgIds];
  const finalVideoIds = [...keptVidIds, ...uploadedVidIds];

  const res = await fetch(`${base}/content_edit_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      entity_type: 'post',
      id,
      bundle: postBundleFromType(type),
      text: String(text || ''),
      image_ids: finalImageIds,
      video_ids: finalVideoIds,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `Could not update post (${res.status})`);
  }

  const resolvedImgIds = Array.isArray(json?.image_ids) ? json.image_ids : finalImageIds;
  const resolvedVidIds = Array.isArray(json?.video_ids) ? json.video_ids : finalVideoIds;
  const toFileUrl = (fid) => `${base}/post_image.php?file_id=${encodeURIComponent(fid)}`;

  return {
    ok: true,
    id: json?.id || id,
    replacedId: json?.replaced_id || id,
    type: json?.type || (resolvedImgIds.length || resolvedVidIds.length ? 'post--photo' : type),
    text: json?.text ?? String(text || '').trim(),
    imageIds: resolvedImgIds,
    videoIds: resolvedVidIds,
    imageUrls: resolvedImgIds.map(toFileUrl),
    videoUrls: resolvedVidIds.map(toFileUrl),
  };
}

/**
 * DELETE a post entity (falls back to content_delete_proxy.php if JSON:API denies or fails).
 * @returns {Promise<Response>}
 */
export async function deletePostEntity({ apiBase, id, type, token } = {}) {
  if (!id) throw new Error('Missing post id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const bundle = postBundleFromType(type);

  try {
    const csrf = token || (await getCsrfToken(base));
    const res = await fetch(`${base}/jsonapi/post/${bundle}/${id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrf, Accept: 'application/vnd.api+json' },
    });
    if (res.ok || res.status === 204) {
      return res;
    }
  } catch (_) {
    // Fall through to content_delete_proxy.php.
  }

  return deleteViaContentProxy({ apiBase: base, entityType: 'post', id, bundle });
}

/**
 * DELETE a comment entity (falls back to content_delete_proxy.php if JSON:API denies or fails).
 * @returns {Promise<Response>}
 */
export async function deleteCommentEntity({ apiBase, id, bundle = 'post_comment', token } = {}) {
  if (!id) throw new Error('Missing comment id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const commentBundle = String(bundle || 'post_comment').replace(/^comment--/, '') || 'post_comment';

  try {
    const csrf = token || (await getCsrfToken(base));
    const res = await fetch(`${base}/jsonapi/comment/${commentBundle}/${id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'X-CSRF-Token': csrf, Accept: 'application/vnd.api+json' },
    });
    if (res.ok || res.status === 204) {
      return res;
    }
  } catch (_) {
    // Fall through to content_delete_proxy.php.
  }

  return deleteViaContentProxy({ apiBase: base, entityType: 'comment', id, bundle: commentBundle });
}
