import { getApiUrl } from './config';

const FOLLOWER_NOTIFY_CAP = 50;

function normalizeRecipientUid(recipientUid) {
  if (recipientUid == null || recipientUid === '') return null;
  const asString = String(recipientUid).trim();
  if (!asString || asString === '0' || asString === 'null' || asString === 'undefined') {
    return null;
  }
  const asNumber = Number(asString);
  if (Number.isFinite(asNumber) && asNumber > 0) return asNumber;
  return asString;
}

/**
 * Create one in-app notification for a recipient via notification_proxy.
 */
export async function sendNotification(messageType, messageText, recipientUid) {
  const uid = normalizeRecipientUid(recipientUid);
  if (!uid) {
    console.warn('[notifications] sendNotification skipped: missing recipient_uid', {
      messageType,
    });
    return false;
  }
  const payload =
    typeof uid === 'number'
      ? {
          action: 'create',
          recipient_uid: uid,
          text: messageText,
          type: messageType,
        }
      : {
          action: 'create',
          recipient: uid,
          recipient_uid: 0,
          text: messageText,
          type: messageType,
        };
  try {
    const res = await fetch(`${getApiUrl()}/notification_proxy.php`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.warn('[notifications] create failed', res.status, messageType, uid);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[notifications] create error', err?.message || err);
    return false;
  }
}

/**
 * Check if a resolved recipient refers to the currently logged-in user.
 */
export function isSameNotificationUser(recipient, currentUser) {
  if (!recipient || !currentUser) return false;
  const rUid = recipient.uid != null ? String(recipient.uid).trim() : '';
  const cUid = currentUser.uid != null ? String(currentUser.uid).trim() : '';
  if (rUid && cUid && rUid === cUid) return true;

  const rUuid = String(recipient.uuid || '').trim().toLowerCase();
  const cUuid = String(currentUser.uuid || '').trim().toLowerCase();
  if (rUuid && cUuid && rUuid === cUuid) return true;

  const rNames = [recipient.username, recipient.name]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  const cNames = [currentUser.username, currentUser.name]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  return rNames.some((n) => cNames.includes(n));
}

/**
 * Resolve the community creator's notification recipient ({ uid, uuid, username, name }).
 * Falls back to users_proxy lookup by ownerUuid/ownerName when numeric ownerUid isn't on the group object.
 */
export async function resolveGroupOwnerRecipient(group, extra = null) {
  const directUid =
    extra?.owner_uid ??
    group?.ownerUid ??
    group?.owner_uid ??
    group?.attributes?.ownerUid ??
    group?.relationships?.uid?.data?.meta?.drupal_internal__target_id ??
    null;

  const ownerUuid = String(
    extra?.owner_uuid ||
      group?.ownerUuid ||
      group?.attributes?.ownerUuid ||
      group?.relationships?.uid?.data?.id ||
      ''
  ).trim();

  const ownerUsername = String(
    extra?.owner_username ||
      group?.ownerAccountName ||
      group?.ownerUsername ||
      group?.attributes?.ownerAccountName ||
      group?.attributes?.uid?.name ||
      ''
  ).trim();

  const ownerName = String(
    extra?.owner_name ||
      group?.ownerName ||
      group?.creatorName ||
      group?.attributes?.ownerName ||
      group?.attributes?.creatorName ||
      ''
  ).trim();

  const parsedDirectUid = Number(directUid);
  if (Number.isFinite(parsedDirectUid) && parsedDirectUid > 0) {
    return {
      uid: parsedDirectUid,
      uuid: ownerUuid,
      username: ownerUsername,
      name: ownerName || ownerUsername,
    };
  }

  if (ownerUuid || ownerUsername || ownerName) {
    try {
      const res = await fetch(`${getApiUrl()}/users_proxy.php`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        const match = rows.find((u) => {
          const uUuid = String(u?.id || '').trim().toLowerCase();
          if (ownerUuid && uUuid && uUuid === ownerUuid.toLowerCase()) return true;
          const a = u?.attributes || {};
          const candidates = [a.name, a.username, a.display_name]
            .filter(Boolean)
            .map((v) => String(v).trim().toLowerCase());
          return [ownerUsername, ownerName]
            .filter(Boolean)
            .some((target) => candidates.includes(target.toLowerCase()));
        });
        if (match) {
          const uidVal = Number(match?.attributes?.drupal_internal__uid ?? match?.attributes?.drupal_internal_uid);
          if (Number.isFinite(uidVal) && uidVal > 0) {
            return {
              uid: uidVal,
              uuid: String(match.id || ownerUuid || ''),
              username: String(match?.attributes?.name || ownerUsername || ''),
              name: String(match?.attributes?.display_name || ownerName || match?.attributes?.name || ''),
            };
          }
        }
      }
    } catch (_) {
      // ignore lookup error and fall back below
    }
  }

  if (ownerUsername || ownerName) {
    return {
      uid: null,
      uuid: ownerUuid,
      username: ownerUsername || ownerName,
      name: ownerName || ownerUsername,
    };
  }

  return null;
}

/**
 * Notify followers of the current user (same follow graph as the home feed).
 * Caps at FOLLOWER_NOTIFY_CAP recipients.
 */
export async function notifyFollowers(messageType, messageText) {
  try {
    const res = await fetch(`${getApiUrl()}/follow_proxy.php`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      console.warn('[notifications] follow_proxy GET failed', res.status);
      return 0;
    }
    const json = await res.json();
    const meUid = String(json?.current_user?.uid || '');
    const meUuid = String(json?.current_user?.uuid || '').toLowerCase();
    const meName = String(json?.current_user?.name || '').toLowerCase();
    const rows = Array.isArray(json?.data) ? json.data : [];

    const followerUids = [];
    const seen = new Set();
    for (const row of rows) {
      const targetUid = String(row.target_uid || '');
      const targetUuid = String(row.target_uuid || '').toLowerCase();
      const targetName = String(row.target_name || '').toLowerCase();
      const isTargetMe =
        (meUid && targetUid === meUid) ||
        (meUuid && targetUuid === meUuid) ||
        (meName && targetName === meName);
      if (!isTargetMe) continue;

      const followerUid = normalizeRecipientUid(row.follower_uid);
      if (!followerUid) continue;
      const key = String(followerUid);
      if ((meUid && key === meUid) || seen.has(key)) continue;
      seen.add(key);
      followerUids.push(followerUid);
      if (followerUids.length >= FOLLOWER_NOTIFY_CAP) break;
    }

    if (followerUids.length === 0) {
      console.warn('[notifications] notifyFollowers: 0 followers matched', {
        messageType,
        meUid,
        followRows: rows.length,
      });
      return 0;
    }

    await Promise.all(
      followerUids.map((uid) => sendNotification(messageType, messageText, uid))
    );
    return followerUids.length;
  } catch (err) {
    console.warn('[notifications] notifyFollowers error', err?.message || err);
    return 0;
  }
}

/**
 * Resolve the target route to view when a user clicks a notification.
 */
export function resolveNotificationHref(n, followMeta = null) {
  const attrs = n?.attributes || n || {};
  const text = String(attrs.text || attrs.field_activity_message || n?.text || '').toLowerCase();
  const type = String(attrs.notification_type || attrs.type || n?.type || '').toLowerCase();
  const meta = followMeta || attrs.meta || n?.meta || null;

  if (type.includes('follow') || text.includes('follow request') || text.includes('following you')) {
    const targetName = meta?.follower_account_name || meta?.follower_name || meta?.target_name;
    return targetName ? `/profile?username=${encodeURIComponent(targetName)}` : '/users';
  }
  if (text.includes('event') || text.includes('enroll') || type.includes('event')) {
    return '/events';
  }
  if (text.includes('poll') || type.includes('poll')) {
    return '/polls';
  }
  if (text.includes('recogni') || text.includes('appreciat') || text.includes('award') || type.includes('recogni')) {
    return '/recognition';
  }
  if (text.includes('idea') || text.includes('proposal') || type.includes('idea')) {
    return '/innovation-ideas';
  }
  if (text.includes('group') || text.includes('join') || text.includes('community') || type.includes('group') || type.includes('community')) {
    return '/communities';
  }
  if (text.includes('private message') || text.includes('message')) {
    return '/messages';
  }
  if (text.includes('report')) {
    return '/admin';
  }
  return '/home';
}
