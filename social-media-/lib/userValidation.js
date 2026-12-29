import { getApiUrl } from './config';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trim and lowercase an email address consistently. */
export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/** Validate standard email syntax. */
export function isValidEmail(email) {
  return EMAIL_RE.test(normalizeEmail(email));
}

/**
 * Check whether an email address is unique (case-insensitive) across local state
 * and the Drupal backend (`signup_proxy.php?email=...`, falling back to `users_proxy.php`).
 * Pass `excludeUserId` (UUID) or `excludeUid` (numeric UID) when editing an existing user.
 */
export async function checkEmailUnique(
  rawEmail,
  { apiBase, localUsers = [], excludeUserId = null, excludeUid = null } = {}
) {
  const email = normalizeEmail(rawEmail);
  if (!email || !EMAIL_RE.test(email)) {
    return { validFormat: false, unique: false, email, error: 'Please enter a valid email address.' };
  }

  const exId = excludeUserId ? String(excludeUserId).trim().toLowerCase() : '';
  const exUid = excludeUid != null && excludeUid !== '' ? String(excludeUid).trim() : '';
  const isSameUser = (u) => {
    const uidVal = u?.uid ?? u?.attributes?.drupal_internal__uid ?? u?.attributes?.drupal_internal_uid;
    const idVal = u?.id ? String(u.id).trim().toLowerCase() : '';
    if (exId && idVal && idVal === exId) return true;
    if (exUid && uidVal != null && String(uidVal).trim() === exUid) return true;
    return false;
  };

  const localDup = (localUsers || []).some((u) => {
    if (isSameUser(u)) return false;
    const mail = normalizeEmail(u?.email || u?.mail || u?.attributes?.mail || '');
    return mail !== '' && mail === email;
  });
  if (localDup) {
    return {
      validFormat: true,
      unique: false,
      email,
      error: `An account with the email "${email}" already exists.`,
    };
  }

  const base = (apiBase || getApiUrl()).replace(/\/$/, '');
  try {
    const params = new URLSearchParams({ email });
    if (exUid) params.set('exclude_uid', exUid);
    if (exId) params.set('exclude_id', exId);
    const res = await fetch(`${base}/signup_proxy.php?${params.toString()}`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      if (json && typeof json.available === 'boolean') {
        return {
          validFormat: true,
          unique: json.available,
          email,
          error: json.available ? null : `An account with the email "${email}" already exists.`,
        };
      }
    }
  } catch {
    // Fall back to users_proxy.php if signup_proxy GET is unavailable.
  }

  try {
    const res = await fetch(`${base}/users_proxy.php`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      const list = Array.isArray(json?.data) ? json.data : [];
      const dup = list.some((u) => !isSameUser(u) && normalizeEmail(u?.attributes?.mail) === email);
      return {
        validFormat: true,
        unique: !dup,
        email,
        error: dup ? `An account with the email "${email}" already exists.` : null,
      };
    }
  } catch {
    // Ignore network probe failure and let submit validate server-side.
  }

  return { validFormat: true, unique: true, email, error: null };
}
