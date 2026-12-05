/**
 * Server-side Drupal session helpers for SSR / RSC data loading.
 * Forwards the browser Cookie header to Drupal proxies so identity
 * matches the authenticated user (no localStorage).
 */
import { cookies } from 'next/headers';
import { API_URL } from './config';
import { mapDrupalRolesToDisplay } from './authRole';

function cookieHeaderFromStore(cookieStore) {
  try {
    const all = cookieStore.getAll?.() || [];
    return all.map((c) => `${c.name}=${c.value}`).join('; ');
  } catch (e) {
    return '';
  }
}

function normalizeMe(me = {}) {
  const name = me.display_name || me.name || '';
  const roles = Array.isArray(me.roles) ? me.roles : [];
  return {
    authenticated: !!me.authenticated,
    uid: me.uid ?? null,
    uuid: me.uuid || null,
    name,
    username: me.name || name || '',
    roles,
    role: mapDrupalRolesToDisplay(roles, name),
    avatar: me.avatar || null,
    department: me.department || '',
    location: me.location || '',
    bio: me.bio || '',
  };
}

/**
 * Fetch the current Drupal session user on the server.
 * Returns a normalized me object, or anonymous stub.
 */
export async function getServerSessionUser() {
  const cookieStore = await cookies();
  const cookieHeader = cookieHeaderFromStore(cookieStore);
  try {
    const res = await fetch(`${API_URL}/current_user_proxy.php`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return { authenticated: false, name: '', roles: [], role: 'Employee', avatar: null };
    }
    return normalizeMe(await res.json());
  } catch (e) {
    return { authenticated: false, name: '', roles: [], role: 'Employee', avatar: null };
  }
}

/**
 * Cookie-aware fetch against the Drupal API from a Server Component.
 */
export async function serverDrupalFetch(path, init = {}) {
  const cookieStore = await cookies();
  const cookieHeader = cookieHeaderFromStore(cookieStore);
  const url = path.startsWith('http') ? path : `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
  const headers = {
    Accept: 'application/json',
    ...(init.headers || {}),
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
  };
  return fetch(url, {
    ...init,
    headers,
    cache: init.cache || 'no-store',
  });
}
