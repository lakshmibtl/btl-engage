/** Owner-only post text edit + delete via Drupal JSON:API. */

import { getApiUrl } from './config';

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
 * Whether the signed-in user owns this post.
 * Prefer UUID, then Drupal uid, then display-name fallback.
 */
export function isPostOwner(post, currentUser) {
  if (!post || !currentUser) return false;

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

async function getCsrfToken(apiBase) {
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const res = await fetch(`${base}/session/token`, { credentials: 'include' });
  return res.text();
}

/**
 * PATCH field_post text on a post entity.
 * @returns {Promise<Response>}
 */
export async function patchPostText({ apiBase, id, type, text, token } = {}) {
  if (!id) throw new Error('Missing post id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const csrf = token || (await getCsrfToken(base));
  const bundle = postBundleFromType(type);
  const apiType = String(type || '').includes('--')
    ? type
    : `post--${bundle}`;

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
  return res;
}

/**
 * DELETE a post entity.
 * @returns {Promise<Response>}
 */
export async function deletePostEntity({ apiBase, id, type, token } = {}) {
  if (!id) throw new Error('Missing post id');
  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  const csrf = token || (await getCsrfToken(base));
  const bundle = postBundleFromType(type);

  const res = await fetch(`${base}/jsonapi/post/${bundle}/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-CSRF-Token': csrf, Accept: 'application/vnd.api+json' },
  });
  return res;
}
