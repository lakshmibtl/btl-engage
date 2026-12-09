import { getApiUrl } from './config';
import { readStoredUser } from './authRole';
import { fetchCurrentSessionUser } from './session';

async function getCsrfToken() {
  const res = await fetch(`${getApiUrl()}/session/token`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not get CSRF token');
  return (await res.text()).trim();
}

/**
 * Flag JSON:API requires attributes.entity_id (string id) + entity_type.
 * follow_content only flags nodes — not users.
 */
export async function flagFollowContent({ entityId, entityType = 'node', currentUserUuid }) {
  const token = await getCsrfToken();
  const stored = readStoredUser();
  const me = currentUserUuid ? null : await fetchCurrentSessionUser().catch(() => null);
  const uidRel = currentUserUuid || me?.uuid || stored?.uuid;
  const body = {
    data: {
      type: 'flagging--follow_content',
      attributes: {
        entity_id: String(entityId),
        entity_type: entityType,
      },
    },
  };
  if (uidRel) {
    body.data.relationships = {
      uid: { data: { type: 'user--user', id: uidRel } },
    };
  }
  return fetch(`${getApiUrl()}/jsonapi/flagging/follow_content`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/vnd.api+json',
      Accept: 'application/vnd.api+json',
      'X-CSRF-Token': token,
    },
    body: JSON.stringify(body),
  });
}

export async function unflagFollowContent({ entityId }) {
  const token = await getCsrfToken();
  const flagRes = await fetch(
    `${getApiUrl()}/jsonapi/flagging/follow_content?filter[entity_id]=${encodeURIComponent(entityId)}`,
    { credentials: 'include', headers: { Accept: 'application/vnd.api+json' } }
  );
  if (!flagRes.ok) return flagRes;
  const flagJson = await flagRes.json();
  const flagId = flagJson.data?.[0]?.id;
  if (!flagId) return flagRes;
  return fetch(`${getApiUrl()}/jsonapi/flagging/follow_content/${flagId}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'X-CSRF-Token': token, Accept: 'application/vnd.api+json' },
  });
}

function postFollowProxy(payload) {
  return fetch(`${getApiUrl()}/follow_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Check whether a follow or request row matches a user on `follower` or `target`. */
export function matchesFollowRow(row, prefix, { uid, uuid, name, accountName } = {}) {
  if (!row) return false;
  const rUuid = String(row[`${prefix}_uuid`] || '').trim().toLowerCase();
  const rUid = String(row[`${prefix}_uid`] || '').trim();
  const rName = String(row[`${prefix}_name`] || '').trim().toLowerCase();
  const rAcct = String(row[`${prefix}_account_name`] || '').trim().toLowerCase();
  const uUuid = String(uuid || '').trim().toLowerCase();
  const uUid = String(uid || '').trim();
  if (uUuid && rUuid && uUuid === rUuid) return true;
  if (uUid && uUid !== '0' && rUid && uUid === rUid) return true;
  const names = [name, accountName]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  return names.some((n) => n === rName || (rAcct && n === rAcct));
}

/** Persist user follows/requests via site proxy (Follow creates a pending request until accepted). */
export async function followUser({ targetUid, targetUuid, targetName, follow, action }) {
  const resolvedAction = action || (follow ? 'follow' : 'unfollow');
  return postFollowProxy({
    action: resolvedAction,
    target_uid: targetUid || null,
    target_uuid: targetUuid || null,
    target_name: targetName || null,
  });
}

/** Accept or decline an incoming follow request and broadcast UI refresh events. */
export async function respondToFollowRequest({ requestId, followerUid, followerUuid, followerName, accept }) {
  const res = await postFollowProxy({
    action: accept ? 'accept_request' : 'decline_request',
    request_id: requestId || null,
    follower_uid: followerUid || null,
    follower_uuid: followerUuid || null,
    follower_name: followerName || null,
  });
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }
  if (res.ok && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
    window.dispatchEvent(new CustomEvent('btl:follow-updated'));
  }
  return { ok: res.ok, status: res.status, data: payload };
}

/** Extract follow-request metadata and pending/resolved status from a notification item. */
export function getFollowRequestInfo(notif) {
  if (!notif) return { isFollowRequest: false, isPending: false, resolved: null, reverseStatus: 'none', meta: null };
  const attrs = notif.attributes || notif;
  const rawType = String(attrs?.notification_type || notif.type || '').toLowerCase();
  const meta = attrs?.meta || notif.meta || null;
  const resolvedRaw = attrs?.resolved ?? notif.resolved ?? (meta?.status && meta.status !== 'pending' ? meta.status : null);
  const resolved = resolvedRaw ? String(resolvedRaw).toLowerCase() : null;
  const isFollowRequest =
    rawType === 'follow_request'
    || rawType === 'notification--follow_request'
    || (!!meta?.request_id && rawType !== 'follow_accepted');
  const isPending = isFollowRequest && (!resolved || resolved === 'pending');
  const reverseStatus = String(meta?.reverse_status || 'none').toLowerCase();
  return { isFollowRequest, isPending, resolved, reverseStatus, meta };
}

/** Toggle follow-back / cancel-request directly from an accepted follow notification. */
export async function toggleFollowBackFromNotification(meta, currentReverseStatus = 'none') {
  if (!meta) return { ok: false, reverseStatus: currentReverseStatus };
  const statusLower = String(currentReverseStatus || 'none').toLowerCase();
  const action = statusLower === 'following' ? 'unfollow' : statusLower === 'requested' ? 'cancel_request' : 'follow';
  const res = await followUser({
    targetUid: meta.follower_uid || null,
    targetUuid: meta.follower_uuid || null,
    targetName: meta.follower_account_name || meta.follower_name || null,
    action,
  });
  const payload = await res.json().catch(() => ({}));
  if (res.ok && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('btl:follow-updated'));
    window.dispatchEvent(new CustomEvent('btl:notifs-refresh'));
  }
  return {
    ok: res.ok,
    action,
    reverseStatus: payload?.follow_status || (action === 'follow' ? 'requested' : 'none'),
    data: payload,
  };
}

/** Remove an existing follower from the current logged-in user's account. */
export async function removeFollower({ followerUid, followerUuid, followerName }) {
  const res = await postFollowProxy({
    action: 'remove_follower',
    follower_uid: followerUid || null,
    follower_uuid: followerUuid || null,
    follower_name: followerName || null,
  });
  if (res.ok && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('btl:follow-updated'));
  }
  return res;
}
