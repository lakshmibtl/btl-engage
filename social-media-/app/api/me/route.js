import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { mapDrupalRolesToDisplay } from '../../../lib/authRole';

export const dynamic = 'force-dynamic';

const DRUPAL_INTERNAL = (process.env.DRUPAL_INTERNAL_URL || 'http://127.0.0.1:8890').replace(/\/+$/, '');

/**
 * Same-origin BFF for the current Drupal session user.
 * Forwards browser cookies to current_user_proxy.php so client pages
 * do not need localStorage for identity.
 */
export async function GET() {
  try {
    const cookieStore = cookies();
    const cookieHeader = cookieStore.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
    const res = await fetch(`${DRUPAL_INTERNAL}/current_user_proxy.php`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      cache: 'no-store',
    });
    const me = await res.json().catch(() => ({}));
    const name = me.display_name || me.name || '';
    const roles = Array.isArray(me.roles) ? me.roles : [];
    return NextResponse.json({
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
    }, { status: res.ok ? 200 : res.status });
  } catch (e) {
    return NextResponse.json({
      authenticated: false,
      uid: 0,
      name: null,
      roles: [],
      role: 'Employee',
      avatar: null,
      error: String(e?.message || e),
    }, { status: 200 });
  }
}
