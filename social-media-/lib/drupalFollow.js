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

/** Persist user follows via site proxy (Flag has no follow_user resource). */
export async function followUser({ targetUid, targetUuid, targetName, follow }) {
  return fetch(`${getApiUrl()}/follow_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      action: follow ? 'follow' : 'unfollow',
      target_uid: targetUid || null,
      target_uuid: targetUuid || null,
      target_name: targetName || null,
    }),
  });
}

/** Remove an existing follower from the current logged-in user's account. */
export async function removeFollower({ followerUid, followerUuid, followerName }) {
  return fetch(`${getApiUrl()}/follow_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      action: 'remove_follower',
      follower_uid: followerUid || null,
      follower_uuid: followerUuid || null,
      follower_name: followerName || null,
    }),
  });
}
