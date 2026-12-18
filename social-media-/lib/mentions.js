import React from 'react';
import { getApiUrl } from './config';
import { sendNotification } from './notifications';
import { avatarProxyUrl } from './session';
import { C } from './theme';

let cachedUsers = null;
let cachedAt = 0;
let inflightFetch = null;
const CACHE_TTL_MS = 60_000;

/**
 * Fetch and cache active Drupal users for @mention autocomplete & notifications.
 */
export async function fetchMentionUsers({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedUsers && now - cachedAt < CACHE_TTL_MS) {
    return cachedUsers;
  }
  if (!force && inflightFetch) {
    return inflightFetch;
  }
  inflightFetch = (async () => {
    try {
      const res = await fetch(`${getApiUrl()}/users_proxy.php`, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return cachedUsers || [];
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      const mapped = rows
        .map((u) => {
          const a = u?.attributes || {};
          const uid = a.drupal_internal__uid ?? a.drupal_internal_uid ?? null;
          const username = String(a.name || a.username || '').trim();
          const displayName = String(a.display_name || username || '').trim();
          const roles = Array.isArray(a.roles) ? a.roles : [];
          return {
            uid: uid != null ? Number(uid) : null,
            uuid: String(u?.id || ''),
            username,
            displayName,
            role: roles.includes('administrator') || roles.includes('sitemanager') ? 'Administrator' : 'Employee',
            active: a.status !== false,
            avatar: uid ? avatarProxyUrl({ uid }) : null,
          };
        })
        .filter((u) => u.uid && u.uid > 0 && u.username && u.active);
      cachedUsers = mapped;
      cachedAt = Date.now();
      return mapped;
    } catch (_) {
      return cachedUsers || [];
    } finally {
      inflightFetch = null;
    }
  })();
  return inflightFetch;
}

/**
 * Extract unique lowercase @mention handles from text.
 */
export function extractMentionUsernames(text = '') {
  const seen = new Set();
  const re = /(?:^|[\s(>])@([a-zA-Z0-9_.-]{1,50})/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const clean = m[1].replace(/[.,!?;:]+$/, '').toLowerCase();
    if (clean) seen.add(clean);
  }
  return Array.from(seen);
}

/**
 * Send in-app 'mention' notifications to every valid @mentioned user found in text.
 */
export async function notifyMentionedUsers({
  text,
  actorName,
  actorUid = null,
  contextLabel = 'a post',
  allowedUsers = null,
} = {}) {
  const handles = extractMentionUsernames(text);
  if (handles.length === 0) return 0;

  const users = Array.isArray(allowedUsers) ? allowedUsers : await fetchMentionUsers();
  if (!users.length) return 0;

  const actorLower = String(actorName || '').trim().toLowerCase();
  const matched = [];
  const seenUids = new Set();

  for (const handle of handles) {
    const user = users.find((u) => {
      const uName = u.username.toLowerCase();
      const dName = u.displayName.toLowerCase();
      return uName === handle || dName === handle;
    });
    if (!user || !user.uid) continue;
    if (actorUid != null && String(user.uid) === String(actorUid)) continue;
    if (actorLower && (user.username.toLowerCase() === actorLower || user.displayName.toLowerCase() === actorLower)) continue;
    if (seenUids.has(user.uid)) continue;
    seenUids.add(user.uid);
    matched.push(user);
  }

  if (matched.length === 0) return 0;
  const trimmed = String(text || '').trim().replace(/\s+/g, ' ');
  const preview = trimmed.length > 60 ? `${trimmed.slice(0, 60)}...` : trimmed;
  const sender = actorName || 'Someone';

  await Promise.allSettled(
    matched.map((u) =>
      sendNotification('mention', `${sender} mentioned you in ${contextLabel}: "${preview}"`, u.uid)
    )
  );
  return matched.length;
}

/**
 * Render plain text with highlighted clickable @mention profile links.
 */
export function renderMentionText(content, { color = C.primary, onMentionClick } = {}) {
  if (content == null || content === '') return '';
  const text = String(content);
  const parts = text.split(/(@[a-zA-Z0-9_.-]+)/g);
  return parts.map((part, idx) => {
    if (/^@[a-zA-Z0-9_.-]+$/.test(part)) {
      const clean = part.slice(1).replace(/[.,!?;:]+$/, '');
      const suffix = part.slice(1 + clean.length);
      if (!clean) return part;
      return (
        <React.Fragment key={idx}>
          <a
            href={`/profile?username=${encodeURIComponent(clean)}`}
            onClick={(e) => {
              e.stopPropagation();
              onMentionClick?.(clean, e);
            }}
            style={{ color, fontWeight: 700, textDecoration: 'none', cursor: 'pointer' }}
          >
            @{clean}
          </a>
          {suffix}
        </React.Fragment>
      );
    }
    return part;
  });
}

