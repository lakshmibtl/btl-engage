import { getApiUrl } from './config';
import { mapDrupalRolesToDisplay } from './authRole';

let currentUserPromise = null;

function getInitials(name = '') {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '??';
  const parts = trimmed.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : trimmed.slice(0, 2)).toUpperCase();
}

export function resetCurrentSessionUserCache() {
  currentUserPromise = null;
}

/** Seed cached session user immediately from login_proxy response to avoid an extra /current_user_proxy.php round-trip. */
export function seedCurrentSessionUser(payload) {
  if (!payload || !payload.uid) return null;
  const normalized = normalizeMePayload({ authenticated: true, ...payload });
  currentUserPromise = Promise.resolve(normalized);
  return normalized;
}

/** Rewrite Drupal media/avatar URLs so browsers use same-origin /drupal. */
export function rewriteMediaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  try {
    const apiBase = getApiUrl().replace(/\/$/, '');
    const api = new URL(apiBase);
    const u = new URL(url, apiBase);
    const path = u.pathname || '';
    // Avatar proxy → always same-origin /drupal/avatar_proxy.php?...
    if (/avatar_proxy\.php$/i.test(path)) {
      return `${apiBase}/avatar_proxy.php${u.search || ''}`;
    }
    // Public files under Drupal
    if (/\/sites\/.*\/files\//i.test(path)) {
      const filePath = path.includes('/drupal/')
        ? path.slice(path.indexOf('/drupal/') + '/drupal'.length)
        : path;
      return `${apiBase}${filePath}${u.search || ''}`;
    }
    if (/^(127\.0\.0\.1|localhost)$/i.test(u.hostname) || String(u.port) === '8890') {
      const rest = path.startsWith('/drupal') ? path.slice('/drupal'.length) || '/' : path;
      return `${apiBase}${rest}${u.search || ''}`;
    }
    return u.toString();
  } catch {
    if (url.startsWith('/')) return `${getApiUrl().replace(/\/$/, '')}${url}`;
    return url;
  }
}

/** Build a CORS-safe avatar proxy URL when a uid (or username) is known. */
export function avatarProxyUrl({ uid, username, v } = {}) {
  const base = `${getApiUrl().replace(/\/$/, '')}/avatar_proxy.php`;
  const params = new URLSearchParams();
  if (uid != null && uid !== '') params.set('uid', String(uid));
  else if (username) params.set('username', String(username));
  else return null;
  if (v != null && v !== '') params.set('v', String(v));
  return `${base}?${params.toString()}`;
}

function normalizeMePayload(me = {}) {
  const name = me.display_name || me.name || '';
  const roles = Array.isArray(me.roles) ? me.roles : [];
  const role = me.role || mapDrupalRolesToDisplay(roles, name);
  const uid = me.uid ?? null;
  // Trust Drupal: null means no avatar. Do not invent a proxy URL that 404s.
  const avatar = rewriteMediaUrl(me.avatar || null);

  return {
    authenticated: !!me.authenticated,
    uid,
    uuid: me.uuid || null,
    drupalId: me.uuid || null,
    name,
    username: me.username || me.name || name || '',
    roles,
    role,
    avatar,
    department: me.department || '',
    location: me.location || '',
    bio: me.bio || '',
    initials: getInitials(name),
  };
}

export async function fetchCurrentSessionUser({ force = false } = {}) {
  if (!force && currentUserPromise) return currentUserPromise;

  currentUserPromise = (async () => {
    // Prefer Drupal proxy with credentials:include so the browser sends the
    // Drupal session cookie (host :8890). Same-origin /api/me cannot see that
    // cookie because it belongs to a different origin.
    const endpoints = [`${getApiUrl()}/current_user_proxy.php`];

    let lastError = null;
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          lastError = new Error(`Current user lookup failed (${res.status})`);
          continue;
        }
        return normalizeMePayload(await res.json());
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('Current user lookup failed');
  })();

  try {
    return await currentUserPromise;
  } catch (error) {
    currentUserPromise = null;
    throw error;
  }
}

export async function requireCurrentSessionUser() {
  const me = await fetchCurrentSessionUser();
  if (!me.authenticated || !me.name) {
    throw new Error('AUTH_REQUIRED');
  }
  return me;
}
