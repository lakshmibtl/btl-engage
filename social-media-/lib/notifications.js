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
