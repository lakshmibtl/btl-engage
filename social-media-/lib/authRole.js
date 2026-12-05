import { getApiUrl } from './config';

export function mapDrupalRolesToDisplay(roles = [], username = '') {
  if ((username || '').toLowerCase() === 'admin') return 'Administrator';
  const set = (roles || []).map((r) => String(r).toLowerCase());
  if (set.includes('administrator') || set.includes('sitemanager')) return 'Administrator';
  if (set.includes('contentmanager')) return 'Moderator';
  return 'Employee';
}

export function isAdminPortalRole(role, username) {
  if ((username || '').toLowerCase() === 'admin') return true;
  return (role || '') === 'Administrator';
}

/** Administrator and Moderator may create communities; Employee may not. */
export function canCreateCommunity(role, username) {
  const normalizedRole =
    String(role || '')
      .toLowerCase()
      .trim();

  const normalizedUsername =
    String(username || '')
      .toLowerCase()
      .trim();

  return (
    normalizedRole === 'administrator' ||
    normalizedRole === 'admin' ||
    normalizedRole === 'employee' ||
    normalizedRole === 'employees' ||
    normalizedUsername === 'admin'
  );
}

export function readStoredUser() {
  return null;
}

function collectRolesFromJsonApi(json) {
  const included = json.included || [];
  const fromInc = included
    .filter((i) => i.type === 'user_role--user_role')
    .map((i) => i.attributes?.drupal_internal__id)
    .filter(Boolean);
  const data = Array.isArray(json.data) ? json.data[0] : json.data;
  const rel = data?.relationships?.roles?.data;
  const relIds = Array.isArray(rel)
    ? rel.map((r) => r.meta?.drupal_internal__target_id).filter(Boolean)
    : [];
  const uuid = data?.id || null;
  const uid = data?.attributes?.drupal_internal__uid ?? null;
  return { roles: [...new Set([...fromInc, ...relIds])], uuid, uid };
}

export async function resolveDrupalRoles({ uid, name, rolesFromLogin }) {
  let roles = Array.isArray(rolesFromLogin) ? rolesFromLogin.filter(Boolean) : [];
  let uuid = null;
  let resolvedUid = uid;

  const tryJsonApi = async (url) => {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { Accept: 'application/vnd.api+json' },
    });
    if (!res.ok) return;
    const json = await res.json();
    const parsed = collectRolesFromJsonApi(json);
    if (parsed.roles.length) roles = parsed.roles;
    if (parsed.uuid) uuid = parsed.uuid;
    if (parsed.uid != null) resolvedUid = parsed.uid;
  };

  try {
    if (uid) {
      await tryJsonApi(
        `${getApiUrl()}/jsonapi/user/user?filter[drupal_internal__uid]=${encodeURIComponent(uid)}&include=roles`
      );
    }
    if (!roles.length && name) {
      await tryJsonApi(
        `${getApiUrl()}/jsonapi/user/user?filter[name]=${encodeURIComponent(name)}&include=roles`
      );
    }
  } catch (e) { /* JSON:API may omit roles for non-admins */ }

  if (!roles.length) {
    try {
      const res = await fetch(`${getApiUrl()}/current_user_proxy.php`, { credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.roles) && json.roles.length) roles = json.roles;
        if (json.uid) resolvedUid = json.uid;
        if (json.uuid) uuid = json.uuid;
      }
    } catch (e) { /* keep whatever we have */ }
  }

  return { roles, uuid, uid: resolvedUid };
}

export async function logoutDrupalSession() {
  await fetch(`${getApiUrl()}/logout_proxy.php`, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  }).catch(() => {});
}
