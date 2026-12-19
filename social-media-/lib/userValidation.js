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
 */
export async function checkEmailUnique(rawEmail, { apiBase, localUsers = [] } = {}) {
  const email = normalizeEmail(rawEmail);
  if (!email || !EMAIL_RE.test(email)) {
    return { validFormat: false, unique: false, email, error: 'Please enter a valid email address.' };
  }

  const localDup = (localUsers || []).some((u) => {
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
    const res = await fetch(`${base}/signup_proxy.php?email=${encodeURIComponent(email)}`, {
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
      const dup = list.some((u) => normalizeEmail(u?.attributes?.mail) === email);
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
