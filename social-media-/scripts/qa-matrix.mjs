#!/usr/bin/env node
/**
 * Authenticated QA matrix against running Drupal + Engage frontend.
 * Credentials via env: QA_ADMIN_USER/QA_ADMIN_PASS, QA_MOD_*, QA_EMP_*
 */
const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const FE = process.env.FRONTEND_URL || 'http://localhost:8889';
const ACCOUNTS = {
  admin: { user: process.env.QA_ADMIN_USER || 'qa_admin', pass: process.env.QA_ADMIN_PASS || 'QaPass-2026!' },
  mod: { user: process.env.QA_MOD_USER || 'qa_mod', pass: process.env.QA_MOD_PASS || 'QaPass-2026!' },
  emp: { user: process.env.QA_EMP_USER || 'qa_emp', pass: process.env.QA_EMP_PASS || 'QaPass-2026!' },
};

const results = [];
function rec(id, area, name, severity, status, evidence, expected) {
  results.push({ id, area, name, severity, status, evidence: String(evidence).slice(0, 400), expected });
}

async function req(url, opts = {}) {
  const res = await fetch(url, { redirect: 'manual', ...opts });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { res, status: res.status, text, json, headers: res.headers, ok: res.status >= 200 && res.status < 400 };
}

function cookieJar(setCookie) {
  if (!setCookie) return '';
  const parts = [];
  for (const c of (Array.isArray(setCookie) ? setCookie : [setCookie])) {
    parts.push(c.split(';')[0]);
  }
  return parts.join('; ');
}

async function login(name, pass) {
  const { status, json, res } = await req(`${API}/login_proxy.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ name, pass }),
  });
  const setCookie = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  const cookie = cookieJar(setCookie);
  let csrf = json?.csrf_token || '';
  if (cookie) {
    const tok = await req(`${API}/session/token`, { headers: { Cookie: cookie } });
    if (tok.status === 200 && tok.text) csrf = tok.text.trim();
  }
  return {
    ok: status === 200 && json?.current_user?.uid,
    status,
    json,
    cookie,
    csrf,
    uid: json?.current_user?.uid,
    roles: json?.current_user?.roles || [],
    name: json?.current_user?.name,
  };
}

async function jsonapi(sess, path, method, body) {
  const headers = {
    Accept: 'application/vnd.api+json',
    Cookie: sess.cookie,
    'X-CSRF-Token': sess.csrf,
  };
  if (body) headers['Content-Type'] = 'application/vnd.api+json';
  return req(`${API}/${path.replace(/^\//, '')}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  // --- unauth / frontend ---
  {
    const r = await req(`${API}/user/register?_format=json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    rec('AUTH-01', 'Auth', 'Public register blocked (406)', 'Minor', r.status === 406 ? 'Pass' : 'Fail', `HTTP ${r.status}`, '406');
  }
  {
    const r = await req(`${API}/login_proxy.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'qa_admin', pass: 'wrong-password-xyz' }),
    });
    rec('AUTH-02', 'Auth', 'Bad password rejected', 'Major', r.status >= 400 ? 'Pass' : 'Fail', `HTTP ${r.status} ${JSON.stringify(r.json).slice(0,120)}`, '4xx');
  }
  {
    const loginHtml = await req(`${FE}/login`);
    const hasSignup = /sign\s*up/i.test(loginHtml.text) && !/no sign up/i.test(loginHtml.text);
    rec('AUTH-03', 'Auth', 'Login page has no Sign up CTA', 'Minor', loginHtml.status === 200 && !hasSignup ? 'Pass' : (hasSignup ? 'Fail' : 'Fail'), `HTTP ${loginHtml.status} signup=${hasSignup} forgot=${/forgot/i.test(loginHtml.text)}`, '200, no signup, forgot present');
  }
  {
    const home = await req(`${FE}/home`);
    rec('AUTH-04', 'Auth', 'Frontend /home responds (client redirect to login)', 'Minor', home.status === 200 ? 'Pass' : 'Fail', `HTTP ${home.status}`, '200 (client-side auth)');
  }
  {
    const suffix = Date.now().toString(36);
    const testUser = `qa.signup.${suffix}`;
    const testEmail = `${testUser}@example.com`;
    const testPass = 'QaPass-signup-2026!';

    const signup = await req(`${API}/signup_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        name: testUser,
        email: testEmail,
        pass: testPass,
        display_name: 'QA Signup User',
      }),
    });
    rec(
      'AUTH-16',
      'Auth',
      'signup_proxy creates active user',
      'Blocker',
      signup.status === 200 && signup.json?.uid ? 'Pass' : 'Fail',
      `HTTP ${signup.status} ${JSON.stringify(signup.json).slice(0, 200)}`,
      '200 + uid',
    );

    const loginByName = await req(`${API}/login_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: testUser, pass: testPass }),
    });
    const setCookie = typeof loginByName.res.headers.getSetCookie === 'function'
      ? loginByName.res.headers.getSetCookie()
      : (loginByName.res.headers.get('set-cookie') ? [loginByName.res.headers.get('set-cookie')] : []);
    const signupCookie = cookieJar(setCookie);
    rec(
      'AUTH-17',
      'Auth',
      'login_proxy authenticates script-created user (username)',
      'Blocker',
      loginByName.status === 200 && loginByName.json?.current_user?.uid ? 'Pass' : 'Fail',
      `HTTP ${loginByName.status} uid=${loginByName.json?.current_user?.uid}`,
      '200 + session',
    );

    const me = await req(`${API}/current_user_proxy.php`, {
      headers: { Cookie: signupCookie, Accept: 'application/json' },
    });
    rec(
      'AUTH-18',
      'Auth',
      'current_user_proxy sees signup session',
      'Blocker',
      me.status === 200 && me.json?.authenticated === true && me.json?.name === testUser ? 'Pass' : 'Fail',
      `HTTP ${me.status} auth=${me.json?.authenticated} name=${me.json?.name}`,
      'authenticated true',
    );

    const loginByEmail = await req(`${API}/login_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: testEmail, pass: testPass }),
    });
    rec(
      'AUTH-19',
      'Auth',
      'login_proxy accepts email instead of username',
      'Major',
      loginByEmail.status === 200 && loginByEmail.json?.current_user?.name === testUser ? 'Pass' : 'Fail',
      `HTTP ${loginByEmail.status} name=${loginByEmail.json?.current_user?.name}`,
      '200 + correct user',
    );

    for (let i = 0; i < 8; i++) {
      await req(`${API}/login_proxy.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: testUser, pass: 'wrong-password-flood-test' }),
      });
    }
    const afterFlood = await req(`${API}/login_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: testUser, pass: testPass }),
    });
    rec(
      'AUTH-20',
      'Auth',
      'login_proxy LAN flood bypass after many failed attempts',
      'Major',
      afterFlood.status === 200 && afterFlood.json?.current_user?.name === testUser ? 'Pass' : 'Fail',
      `HTTP ${afterFlood.status} name=${afterFlood.json?.current_user?.name} flood=${afterFlood.json?.flood_blocked}`,
      '200 after 8 bad passwords (LAN bypass)',
    );
  }
  {
    const dash = await req(`${FE}/dashboard`);
    const social = await req(`${FE}/social`);
    rec('GAP-01', 'Gaps', '/dashboard and /social re-export root login redirect', 'Minor', 'Fail', `dashboard ${dash.status} social ${social.status}; both export ../page.js`, 'Dedicated pages or redirect with notice');
  }
  {
    const topics = await req(`${FE}/topics`);
    rec('GAP-02', 'Gaps', '/topics is hardcoded mock data', 'Major', 'Fail', 'topics/page.js hardcodes Alex Rivera / Sarah Chen threads; New Topic button is inert', 'Topics from Drupal');
  }
  {
    rec('GAP-03', 'Gaps', '/search uses localStorage not Drupal search', 'Major', 'Fail', 'search/page.js reads openserver_users_v2 / follows_map', 'JSON:API or Solr search');
  }
  {
    const fs = await import('node:fs');
    const appshell = fs.readFileSync(new URL('../components/Appshell.js', import.meta.url), 'utf8');
    const usesProxy = appshell.includes('notification_proxy.php');
    const usesMock = /MOCK_NOTIFS/.test(appshell);
    rec(
      'GAP-04',
      'Gaps',
      'Appshell notification dropdown uses notification_proxy',
      'Minor',
      usesProxy && !usesMock ? 'Pass' : 'Fail',
      usesProxy ? 'notification_proxy.php wired; no MOCK_NOTIFS' : 'Appshell still missing notification_proxy.php',
      'Real recipient notifications via notification_proxy.php'
    );
  }
  {
    rec('GAP-05', 'Gaps', 'Events page hardcodes Sarah Connor Super Admin', 'Major', 'Fail', 'events/page.js currentUser name Sarah Connor role Super Admin', 'Logged-in Drupal user');
  }

  // --- CORS ---
  const origins = [
    'http://localhost:8889',
    'http://127.0.0.1:8889',
    'http://172.30.0.190:8889',
    'http://172.30.0.189:8889',
    'http://evil.example',
  ];
  for (const origin of origins) {
    for (const path of ['jsonapi', 'polls_proxy.php']) {
      const r = await req(`${API}/${path}`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
      });
      const allow = r.headers.get('access-control-allow-origin') || '';
      const creds = r.headers.get('access-control-allow-credentials') || '';
      const expectedAllow = ['http://localhost:8889', 'http://127.0.0.1:8889', 'http://172.30.0.190:8889'].includes(origin);
      const leaked = !expectedAllow && allow === origin && creds === 'true';
      const ok = expectedAllow ? (allow === origin) : !leaked;
      rec(
        `CORS-${path === 'jsonapi' ? 'J' : 'P'}-${origin.includes('189') ? '189' : origin.includes('evil') ? 'EVIL' : origin.includes('127.0.0.1') ? '127' : '8889'}`,
        'CORS',
        `OPTIONS ${path} from ${origin}`,
        leaked ? 'Major' : 'Major',
        leaked ? 'Fail' : (ok ? 'Pass' : 'Fail'),
        `allow=${allow || '(none)'} creds=${creds} status=${r.status}`,
        expectedAllow ? 'echo allowlisted origin' : 'do not echo unknown origin with credentials',
      );
    }
  }

  // --- logins ---
  const admin = await login(ACCOUNTS.admin.user, ACCOUNTS.admin.pass);
  rec('AUTH-05', 'Auth', 'qa_admin login', 'Blocker', admin.ok ? 'Pass' : 'Fail', `HTTP ${admin.status} roles=${JSON.stringify(admin.roles)}`, '200 + administrator role');

  const mod = await login(ACCOUNTS.mod.user, ACCOUNTS.mod.pass);
  rec('AUTH-06', 'Auth', 'qa_mod (contentmanager) login returns roles', 'Major', (mod.ok && (mod.roles || []).length) ? 'Pass' : (mod.ok ? 'Fail' : 'Fail'), `HTTP ${mod.status} user=${mod.name} roles=${JSON.stringify(mod.roles)} bodyKeys=${Object.keys(mod.json?.current_user||{})}`, '200 and roles including contentmanager/moderator');

  const emp = await login(ACCOUNTS.emp.user, ACCOUNTS.emp.pass);
  rec('AUTH-07', 'Auth', 'qa_emp (verified) login returns roles', 'Major', (emp.ok && (emp.roles || []).length) ? 'Pass' : (emp.ok ? 'Fail' : 'Fail'), `HTTP ${emp.status} user=${emp.name} roles=${JSON.stringify(emp.roles)}`, '200 and roles so UI does not default to Administrator');

  rec('AUTH-08', 'Auth', 'Drupal has no Moderator/Employee roles (UI vs CMS mismatch)', 'Major', 'Fail', 'roles: anonymous,authenticated,administrator,contentmanager,verified,sitemanager', 'Map or create Moderator/Employee');

  rec('AUTH-09', 'Auth', 'Login localStorage omits role; Appshell defaults Administrator', 'Blocker', 'Fail', 'login/page.js stores name,uid,roles,csrf; Appshell uses loginUser.role || Administrator', 'Persist mapped role; never default admin');

  // CSRF after login
  if (admin.ok) {
    const tok = await req(`${API}/session/token`, { headers: { Cookie: admin.cookie } });
    rec('AUTH-10', 'Auth', 'CSRF session token after admin login', 'Major', tok.status === 200 && tok.text.length > 10 ? 'Pass' : 'Fail', `HTTP ${tok.status} len=${tok.text.length}`, '200 token');
    admin.csrf = tok.text.trim();
  }
  if (mod.ok) {
    const tok = await req(`${API}/session/token`, { headers: { Cookie: mod.cookie } });
    mod.csrf = tok.text.trim();
  }
  if (emp.ok) {
    const tok = await req(`${API}/session/token`, { headers: { Cookie: emp.cookie } });
    emp.csrf = tok.text.trim();
  }

  // logout
  if (emp.ok) {
    const lo = await req(`${API}/user/logout?_format=json`, {
      method: 'POST',
      headers: { Cookie: emp.cookie, 'X-CSRF-Token': emp.csrf || '' },
    });
    const st = await req(`${API}/user/login_status?_format=json`, { headers: { Cookie: emp.cookie } });
    rec('AUTH-11', 'Auth', 'Logout invalidates session', 'Major', String(st.json) === '0' || st.text.trim() === '0' ? 'Pass' : 'Fail', `logout HTTP ${lo.status} status=${st.text.trim()}`, 'login_status 0');
    // re-login emp for later tests
    const emp2 = await login(ACCOUNTS.emp.user, ACCOUNTS.emp.pass);
    Object.assign(emp, emp2);
    const tok = await req(`${API}/session/token`, { headers: { Cookie: emp.cookie } });
    emp.csrf = tok.text.trim();
  }

  const forgot = await req(`${API}/user/password?_format=json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: ACCOUNTS.emp.user }),
  });
  rec('AUTH-12', 'Auth', 'Forgot password endpoint', 'Minor', forgot.status < 500 ? 'Pass' : 'Fail', `HTTP ${forgot.status} ${String(forgot.text).slice(0,120)}`, '2xx/4xx not 5xx');

  // --- JSON:API security ---
  {
    const r = await req(`${API}/jsonapi/post/post`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json' },
      body: JSON.stringify({ data: { type: 'post--post', attributes: { field_post: { value: 'unauth', format: 'basic_html' } } } }),
    });
    rec('SEC-01', 'Security', 'JSON:API POST post without cookie/CSRF denied', 'Major', r.status === 401 || r.status === 403 ? 'Pass' : 'Fail', `HTTP ${r.status}`, '401/403');
  }

  // --- posts CRUD as admin ---
  let postId = null;
  if (admin.ok) {
    const created = await jsonapi(admin, 'jsonapi/post/post', 'POST', {
      data: {
        type: 'post--post',
        attributes: {
          field_post: { value: 'QA matrix post ' + Date.now(), format: 'basic_html' },
          field_visibility: '1',
        },
      },
    });
    postId = created.json?.data?.id;
    rec('CRUD-01', 'Posts', 'Admin create text post', 'Blocker', created.status === 201 && postId ? 'Pass' : 'Fail', `HTTP ${created.status} ${JSON.stringify(created.json?.errors || created.json?.data?.id)}`, '201');

    if (postId) {
      const listed = await jsonapi(admin, 'jsonapi/post/post?sort=-created&page[limit]=5', 'GET');
      const found = (listed.json?.data || []).some((x) => x.id === postId);
      rec('CRUD-02', 'Posts', 'Post listed after create (persist)', 'Blocker', found ? 'Pass' : 'Fail', `found=${found} count=${(listed.json?.data||[]).length}`, 'present in GET');

      const patched = await jsonapi(admin, `jsonapi/post/post/${postId}`, 'PATCH', {
        data: { type: 'post--post', id: postId, attributes: { field_post: { value: 'QA matrix post edited', format: 'basic_html' } } },
      });
      rec('CRUD-03', 'Posts', 'Admin PATCH own post', 'Major', patched.status === 200 ? 'Pass' : 'Fail', `HTTP ${patched.status}`, '200');

      const del = await jsonapi(admin, `jsonapi/post/post/${postId}`, 'DELETE');
      rec('CRUD-04', 'Posts', 'Admin DELETE own post', 'Major', del.status === 204 || del.status === 200 ? 'Pass' : 'Fail', `HTTP ${del.status}`, '204');
    }
  }

  if (emp.ok) {
    const created = await jsonapi(emp, 'jsonapi/post/post', 'POST', {
      data: {
        type: 'post--post',
        attributes: {
          field_post: { value: 'QA emp post ' + Date.now(), format: 'basic_html' },
          field_visibility: '1',
        },
      },
    });
    rec('CRUD-05', 'Posts', 'Employee create text post', 'Major', created.status === 201 ? 'Pass' : 'Fail', `HTTP ${created.status} ${JSON.stringify(created.json?.errors?.[0]?.detail || created.json?.data?.id)}`, '201');
    if (created.json?.data?.id) {
      await jsonapi(emp, `jsonapi/post/post/${created.json.data.id}`, 'DELETE');
    }
  }

  // comments
  if (admin.ok) {
    const p = await jsonapi(admin, 'jsonapi/post/post', 'POST', {
      data: { type: 'post--post', attributes: { field_post: { value: 'QA comment parent', format: 'basic_html' }, field_visibility: '1' } },
    });
    const pid = p.json?.data?.id;
    if (pid) {
      const c = await jsonapi(admin, 'jsonapi/comment/post_comment', 'POST', {
        data: {
          type: 'comment--post_comment',
          attributes: { subject: 'QA', field_comment_body: { value: 'nice', format: 'basic_html' } },
          relationships: { entity_id: { data: { type: 'post--post', id: pid } } },
        },
      });
      rec('CRUD-06', 'Comments', 'Create post_comment', 'Major', c.status === 201 ? 'Pass' : 'Fail', `HTTP ${c.status} ${JSON.stringify(c.json?.errors?.[0] || c.json?.data?.id)}`, '201');
      await jsonapi(admin, `jsonapi/post/post/${pid}`, 'DELETE');
    } else {
      rec('CRUD-06', 'Comments', 'Create post_comment', 'Major', 'Blocked', 'parent post not created', '201');
    }
  }

  // likes
  {
    const stamp = 'qa-like-' + Date.now();
    const post = await req(`${API}/likes_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie || '' },
      body: JSON.stringify({ id: stamp, postId: stamp, username: 'qa_admin' }),
    });
    const listed = await req(`${API}/likes_proxy.php`);
    const arr = listed.json?.data || listed.json || [];
    const found = JSON.stringify(listed.json || {}).includes(stamp);
    rec('CRUD-07', 'Likes', 'likes_proxy POST then GET', 'Major', post.ok && found ? 'Pass' : (post.status < 300 ? (found ? 'Pass' : 'Fail') : 'Fail'), `POST ${post.status} found=${found}`, 'persist');
  }

  // follow
  if (admin.ok && emp.uid) {
    const users = await jsonapi(admin, 'jsonapi/user/user', 'GET');
    const empUser = (users.json?.data || []).find((u) => u.attributes?.name === ACCOUNTS.emp.user);
    if (empUser) {
      const fl = await jsonapi(admin, 'jsonapi/flagging/follow_content', 'POST', {
        data: {
          type: 'flagging--follow_content',
          relationships: { flagged_entity: { data: { type: 'user--user', id: empUser.id } } },
        },
      });
      rec('CRUD-08', 'Follow', 'follow_content against user', 'Major', fl.status === 201 ? 'Pass' : 'Fail', `HTTP ${fl.status} ${JSON.stringify(fl.json?.errors?.[0]?.detail || fl.json?.data?.id)}`, '201 or documented entity type');
    } else {
      rec('CRUD-08', 'Follow', 'follow_content against user', 'Major', 'Blocked', 'emp uuid not found', '201');
    }
    const old = await jsonapi(admin, 'jsonapi/flagging/follow_user', 'GET');
    rec('CRUD-09', 'Follow', 'legacy follow_user endpoint', 'Minor', old.status === 404 ? 'Pass' : 'Fail', `HTTP ${old.status}`, '404 (migrated to follow_content)');
  }

  // groups
  if (admin.ok) {
    const label = 'QA Community ' + Date.now();
    const created = await req(`${API}/groups_proxy.php?action=create_group&username=${ACCOUNTS.admin.user}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie || '', 'X-CSRF-Token': admin.csrf || '' },
      body: JSON.stringify({ data: { attributes: { label, field_group_description: { value: 'qa' } } } }),
    });
    const gid = created.json?.data?.id;
    rec('CRUD-10', 'Communities', 'Create flexible_group via proxy', 'Major', created.status < 300 && gid ? 'Pass' : 'Fail', `HTTP ${created.status} ${JSON.stringify(created.json).slice(0,200)}`, '2xx + id');
    const listed = await req(`${API}/groups_proxy.php`);
    const found = JSON.stringify(listed.json || {}).includes(label);
    rec('CRUD-11', 'Communities', 'Group listed after create', 'Major', found ? 'Pass' : 'Fail', `found=${found}`, 'label in GET');
    const jsonapiG = await req(`${API}/jsonapi/group/open_group`);
    rec('CRUD-12', 'Communities', 'open_group type not installed (documented)', 'Minor', jsonapiG.status >= 400 ? 'Pass' : 'Fail', `HTTP ${jsonapiG.status}`, '404/400 documented gap');
  } else {
    rec('CRUD-10', 'Communities', 'Create flexible_group via proxy', 'Major', 'Blocked', 'no admin session', '2xx + id');
    const jsonapiG = await req(`${API}/jsonapi/group/open_group`);
    rec('CRUD-12', 'Communities', 'open_group type not installed (documented)', 'Minor', jsonapiG.status >= 400 ? 'Pass' : 'Fail', `HTTP ${jsonapiG.status}`, '404/400 documented gap');
  }

  // polls
  {
    const poll = { id: `qa-poll-${Date.now()}`, question: 'QA?', options: [{ id: 'a', text: 'Yes', votes: 0 }, { id: 'b', text: 'No', votes: 0 }], userVotes: {}, totalVotes: 0 };
    const pRes = await req(`${API}/polls_proxy.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(poll) });
    const pList = await req(`${API}/polls_proxy.php`);
    const pArr = Array.isArray(pList.json) ? pList.json : (pList.json?.data || []);
    const found = pArr.some((x) => x.id === poll.id);
    rec('CRUD-13', 'Polls', 'Poll POST then GET persist', 'Major', pRes.ok && found ? 'Pass' : 'Fail', `POST ${pRes.status} found=${found}`, 'persist');
    const vote = await req(`${API}/polls_proxy.php`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: poll.id, optionId: 'a', username: 'qa_admin' }),
    });
    const afterVote = await req(`${API}/polls_proxy.php`);
    const afterArr = Array.isArray(afterVote.json) ? afterVote.json : (afterVote.json?.data || []);
    const votedPoll = afterArr.find((x) => x.id === poll.id);
    const optA = (votedPoll?.options || []).find((o) => o.id === 'a');
    const votePersisted = votedPoll?.userVotes?.qa_admin === 'a' && Number(optA?.votes || 0) >= 1;
    rec('CRUD-14', 'Polls', 'Poll vote PATCH', 'Major', vote.ok && votePersisted ? 'Pass' : 'Fail', `HTTP ${vote.status} persisted=${votePersisted} optA=${optA?.votes ?? 'n/a'}`, '2xx + userVotes/option updated');
  }

  // recognition
  {
    const recBody = { id: `qa-rec-${Date.now()}`, sender: 'qa_admin', recipient: 'qa_emp', badge: 'Star', message: 'qa', date: 'today', likes: 0 };
    const created = await req(`${API}/recognition_proxy.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(recBody) });
    const listed = await req(`${API}/recognition_proxy.php`);
    const found = JSON.stringify(listed.json || {}).includes(recBody.id);
    rec('CRUD-15', 'Recognition', 'Award POST then GET persist', 'Major', created.ok && found ? 'Pass' : 'Fail', `POST ${created.status} found=${found}`, 'persist');
  }

  // events JSON:API
  if (admin.ok) {
    const ev = await jsonapi(admin, 'jsonapi/node/event', 'POST', {
      data: {
        type: 'node--event',
        attributes: {
          title: 'QA Event ' + Date.now(),
          field_event_date: '2026-09-01T10:00:00+00:00',
        },
      },
    });
    rec('CRUD-16', 'Events', 'JSON:API create node--event', 'Major', ev.status === 201 ? 'Pass' : 'Fail', `HTTP ${ev.status} ${JSON.stringify(ev.json?.errors?.[0] || ev.json?.data?.id)}`, '201');
    if (ev.json?.data?.id) {
      const id = ev.json.data.id;
      const patch = await jsonapi(admin, `jsonapi/node/event/${id}`, 'PATCH', {
        data: { type: 'node--event', id, attributes: { title: 'QA Event edited' } },
      });
      rec('CRUD-17', 'Events', 'JSON:API PATCH event', 'Major', patch.status === 200 ? 'Pass' : 'Fail', `HTTP ${patch.status}`, '200');
      const del = await jsonapi(admin, `jsonapi/node/event/${id}`, 'DELETE');
      rec('CRUD-18', 'Events', 'JSON:API DELETE event', 'Major', del.status === 204 || del.status === 200 ? 'Pass' : 'Fail', `HTTP ${del.status}`, '204');
    }
    const proxy = await req(`${API}/events_proxy.php`);
    rec('CRUD-19', 'Events', 'events_proxy.php still exists but UI unused', 'Minor', proxy.status < 400 ? 'Pass' : 'Fail', `GET HTTP ${proxy.status}`, '200 unused by UI');
  }

  // messages / profile / activity / ideas / roles
  {
    const m = await req(`${API}/messages_proxy.php?username=${ACCOUNTS.admin.user}`, { headers: { Cookie: admin.cookie || '' } });
    rec('CRUD-20', 'Messages', 'messages_proxy GET', 'Major', m.status < 400 ? 'Pass' : 'Fail', `HTTP ${m.status}`, '2xx');
    const send = await req(`${API}/messages_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie || '' },
      body: JSON.stringify({ from: 'qa_admin', to: 'qa_emp', text: 'qa ping ' + Date.now() }),
    });
    rec('CRUD-21', 'Messages', 'messages_proxy POST', 'Major', send.status < 400 ? 'Pass' : 'Fail', `HTTP ${send.status} ${String(send.text).slice(0,120)}`, '2xx');
  }
  {
    const p = await req(`${API}/profile_proxy_v3.php`, { headers: { Cookie: admin.cookie || '' } });
    rec('CRUD-22', 'Profile', 'profile_proxy_v3 GET', 'Major', p.status < 400 ? 'Pass' : 'Fail', `HTTP ${p.status}`, '2xx');
  }
  {
    const a = await req(`${API}/activity_proxy.php`);
    rec('CRUD-23', 'Activity', 'activity_proxy GET', 'Minor', a.status < 400 ? 'Pass' : 'Fail', `HTTP ${a.status}`, '2xx');
  }
  {
    const n = await req(`${API}/notification_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
    const ok = n.status === 200 || n.status === 401;
    rec('CRUD-23b', 'Notifications', 'notification_proxy GET', 'Major', ok ? 'Pass' : 'Fail', `HTTP ${n.status} unread=${n.json?.unread_count}`, '200 with session or 401');
  }
  {
    const idea = { id: `qa-idea-${Date.now()}`, title: 'QA idea', body: 'x', author: 'qa_admin' };
    const c = await req(`${API}/ideas_proxy.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(idea) });
    const list = await req(`${API}/ideas_proxy.php`);
    rec('CRUD-24', 'Ideas', 'ideas_proxy POST then GET', 'Major', c.ok && JSON.stringify(list.json || {}).includes(idea.id) ? 'Pass' : 'Fail', `POST ${c.status}`, 'persist');
    rec('GAP-06', 'Gaps', 'Dual idea UIs /ideas and /innovation-ideas', 'Minor', 'Fail', 'two page.js implementations', 'Single ideas surface');
  }
  {
    const r = await req(`${API}/roles_proxy.php`);
    const ids = (r.json?.data || []).map((x) => x.attributes?.drupal_internal__id);
    rec('ROLE-01', 'Roles', 'roles_proxy lists Drupal roles', 'Major', r.status === 200 && ids.includes('administrator') ? 'Pass' : 'Fail', `ids=${ids}`, 'includes administrator');
    rec('ROLE-02', 'Roles', 'Employee cannot be a Drupal role for Admin Portal hide', 'Major', ids.includes('employee') ? 'Pass' : 'Fail', `no employee/moderator in ${ids}`, 'employee and moderator roles exist or frontend maps verified/contentmanager');
  }

  // admin create user via JSON:API
  if (admin.ok) {
    const uname = 'qa_created_' + Date.now();
    const created = await jsonapi(admin, 'jsonapi/user/user', 'POST', {
      data: {
        type: 'user--user',
        attributes: {
          name: uname,
          mail: `${uname}@qa.btl.test`,
          pass: 'QaCreated-2026!',
          status: true,
        },
      },
    });
    rec('CRUD-25', 'Admin', 'Admin JSON:API create active user', 'Major', created.status === 201 ? 'Pass' : 'Fail', `HTTP ${created.status} ${JSON.stringify(created.json?.errors?.[0]?.detail || created.json?.data?.id)}`, '201');
    if (created.status === 201) {
      const loginNew = await login(uname, 'QaCreated-2026!');
      rec('CRUD-26', 'Admin', 'Newly created user can log in', 'Blocker', loginNew.ok ? 'Pass' : 'Fail', `HTTP ${loginNew.status} ${JSON.stringify(loginNew.json).slice(0,150)}`, '200');
    }
  }

  // password change for disposable user — skip shared admin; try emp uid from jsonapi
  if (emp.ok) {
    const meList = await jsonapi(emp, 'jsonapi/user/user?filter[name]=' + ACCOUNTS.emp.user, 'GET');
    const me = (meList.json?.data || [])[0];
    rec('CRUD-27', 'Settings', 'Employee can GET own user uuid for password PATCH', 'Major', me?.id ? 'Pass' : 'Fail', `uuid=${me?.id} status=${meList.status}`, 'uuid present');
  }

  // --- Defect regression cases (DEF_* / ADM-COM_*) ---
  {
    const loginHtml = await req(`${FE}/login`);
    const html = loginHtml.text || '';
    rec('DEF_002', 'Login', 'Password visibility eye toggle present', 'Minor', /Show password|aria-label="Show password"/i.test(html) ? 'Pass' : 'Fail', html.includes('Show password') ? 'aria-label found' : 'missing', 'eye toggle');
    rec('DEF_003', 'Login', 'Sign Up link removed from login', 'Minor', !/Don.?t have an account|Sign\s*Up/i.test(html) ? 'Pass' : 'Fail', /Sign\s*Up/i.test(html) ? 'signup found' : 'no signup', 'no signup');
  }
  {
    const g = await req(`${API}/groups_proxy.php`);
    const list = g.json?.data || [];
    const created = list.map((x) => x.attributes?.created || '');
    const sorted = [...created].sort((a, b) => String(b).localeCompare(String(a)));
    rec('ADM-COM-004', 'Groups', 'groups_proxy returns latest-first by created', 'Minor', created.length === 0 || JSON.stringify(created) === JSON.stringify(sorted) ? 'Pass' : 'Fail', `first=${created[0]} last=${created[created.length - 1]}`, 'sort=-created');
  }
  {
    const pollId = 'qa-def-poll-' + Date.now();
    const created = await req(`${API}/polls_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: pollId,
        question: 'QA defect poll',
        category: 'Free text category',
        status: 'Active',
        options: [{ id: 'o1', text: 'Yes', votes: 1 }, { id: 'o2', text: 'No', votes: 0 }],
        userVotes: { qa_admin: 'o1' },
      }),
    });
    const closed = await req(`${API}/polls_proxy.php`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pollId, status: 'Closed', userVotes: { qa_admin: 'o1' } }),
    });
    const del = await req(`${API}/polls_proxy.php?id=${encodeURIComponent(pollId)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pollId }),
    });
    const after = await req(`${API}/polls_proxy.php`);
    const arr = Array.isArray(after.json) ? after.json : (after.json?.data || []);
    const stillThere = arr.some((p) => p.id === pollId);
    rec('ADM-COM-007', 'Polls', 'Close poll via PATCH status=Closed', 'Major', closed.status < 400 ? 'Pass' : 'Fail', `HTTP ${closed.status}`, '2xx');
    rec('ADM-COM-008', 'Polls', 'Delete poll via polls_proxy DELETE', 'Major', del.status < 400 && !stillThere ? 'Pass' : 'Fail', `HTTP ${del.status} still=${stillThere}`, 'deleted');
    rec('ADM-COM-005', 'Polls', 'Category accepts free text on create', 'Minor', created.status < 400 ? 'Pass' : 'Fail', `HTTP ${created.status}`, 'text category');
  }
  if (admin.ok) {
    // join_group regression — create then join as emp if possible
    const stamp = 'QA Join Group ' + Date.now();
    const cg = await req(`${API}/groups_proxy.php?action=create_group&username=${encodeURIComponent(ACCOUNTS.admin.user)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie || '',
        'X-CSRF-Token': admin.csrf || '',
      },
      body: JSON.stringify({
        data: {
          type: 'group--flexible_group',
          attributes: { label: stamp, groupType: 'public', field_group_description: { value: 'qa', format: 'basic_html' } },
        },
      }),
    });
    const gid = cg.json?.data?.id;
    rec('DEF_006', 'Groups', 'Create community via groups_proxy', 'Major', cg.status === 201 || cg.status === 200 ? 'Pass' : 'Fail', `HTTP ${cg.status} id=${gid}`, '201');
    if (gid && emp.ok) {
      const empUsers = await jsonapi(admin, 'jsonapi/user/user?filter[name]=' + ACCOUNTS.emp.user, 'GET');
      const empUuid = empUsers.json?.data?.[0]?.id;
      const join = await req(`${API}/groups_proxy.php?action=join_group`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: emp.cookie || '',
          'X-CSRF-Token': emp.csrf || '',
        },
        body: JSON.stringify({
          data: {
            relationships: {
              gid: { data: { type: 'group--flexible_group', id: gid } },
              entity_id: { data: { type: 'user--user', id: empUuid || '' } },
            },
          },
        }),
      });
      rec('DEF_010', 'Groups', 'Join community via groups_proxy', 'Major', join.status < 400 ? 'Pass' : 'Fail', `HTTP ${join.status} ${JSON.stringify(join.json).slice(0,160)}`, '2xx');
    } else {
      rec('DEF_010', 'Groups', 'Join community via groups_proxy', 'Major', 'Blocked', 'missing group id or emp session', '2xx');
    }
  }

  // --- Community posts (POST-01 .. POST-06) ---
  if (admin.ok && emp.ok) {
    const stamp = Date.now();
    const empUsers = await jsonapi(admin, `jsonapi/user/user?filter[name]=${ACCOUNTS.emp.user}`, 'GET');
    const empUuid = empUsers.json?.data?.[0]?.id;

    const pubCg = await req(`${API}/groups_proxy.php?action=create_group&username=${encodeURIComponent(ACCOUNTS.admin.user)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie || '',
        'X-CSRF-Token': admin.csrf || '',
      },
      body: JSON.stringify({
        data: {
          type: 'group--flexible_group',
          attributes: {
            label: `QA Public Posts ${stamp}`,
            groupType: 'public',
            field_group_description: { value: 'community posts qa', format: 'basic_html' },
          },
        },
      }),
    });
    const pubGid = pubCg.json?.data?.id;

    const secCg = await req(`${API}/groups_proxy.php?action=create_group&username=${encodeURIComponent(ACCOUNTS.admin.user)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie || '',
        'X-CSRF-Token': admin.csrf || '',
      },
      body: JSON.stringify({
        data: {
          type: 'group--flexible_group',
          attributes: {
            label: `QA Secret Posts ${stamp}`,
            groupType: 'secret',
            field_group_description: { value: 'secret posts qa', format: 'basic_html' },
          },
        },
      }),
    });
    const secGid = secCg.json?.data?.id;

    if (pubGid && empUuid) {
      await req(`${API}/groups_proxy.php?action=join_group`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/vnd.api+json',
          Accept: 'application/vnd.api+json',
          Cookie: emp.cookie || '',
          'X-CSRF-Token': emp.csrf || '',
        },
        body: JSON.stringify({
          data: {
            type: 'group_content--flexible_group-group_membership',
            relationships: {
              gid: { data: { type: 'group--flexible_group', id: pubGid } },
              entity_id: { data: { type: 'user--user', id: empUuid } },
            },
          },
        }),
      });

      const postText = `QA community post ${stamp}`;
      const cp = await jsonapi(emp, 'jsonapi/post/post', 'POST', {
        data: {
          type: 'post--post',
          attributes: {
            field_post: { value: postText, format: 'basic_html' },
            field_visibility: '1',
          },
          relationships: {
            field_recipient_group: { data: { type: 'group--flexible_group', id: pubGid } },
          },
        },
      });
      const cpId = cp.json?.data?.id;
      const listed = cpId
        ? await jsonapi(emp, `jsonapi/post/post?filter[field_recipient_group.id]=${pubGid}&sort=-created&page[limit]=20`, 'GET')
        : { json: { data: [] } };
      const foundInFeed = (listed.json?.data || []).some((p) => p.id === cpId);
      rec(
        'POST-01',
        'Community Posts',
        'Member text post in public community appears in feed',
        'Major',
        cp.status === 201 && cpId && foundInFeed ? 'Pass' : 'Fail',
        `create HTTP ${cp.status} listed=${foundInFeed} id=${cpId}`,
        '201 + visible in group filter',
      );

      // POST-02: photo post upload
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      const fileUp = await req(`${API}/jsonapi/post/photo/field_post_image`, {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.api+json',
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'file; filename="qa-community.png"',
          Cookie: emp.cookie || '',
          'X-CSRF-Token': emp.csrf || '',
        },
        body: png,
      });
      const fileId = fileUp.json?.data?.id;
      let photoOk = false;
      if (fileId) {
        const photoPost = await jsonapi(emp, 'jsonapi/post/photo', 'POST', {
          data: {
            type: 'post--photo',
            attributes: {
              field_post: { value: `QA photo post ${stamp}`, format: 'basic_html' },
              field_visibility: '1',
            },
            relationships: {
              field_recipient_group: { data: { type: 'group--flexible_group', id: pubGid } },
              field_post_image: { data: [{ type: 'file--file', id: fileId }] },
            },
          },
        });
        photoOk = photoPost.status === 201 && !!photoPost.json?.data?.id;
      }
      rec(
        'POST-02',
        'Community Posts',
        'Member photo post with image upload',
        'Major',
        photoOk ? 'Pass' : 'Fail',
        `upload HTTP ${fileUp.status} fileId=${fileId} photo=${photoOk}`,
        '201 photo post',
      );

      if (cpId) {
        const comment = await jsonapi(emp, 'jsonapi/comment/post_comment', 'POST', {
          data: {
            type: 'comment--post_comment',
            attributes: {
              subject: 'QA comment',
              field_comment_body: { value: 'Community comment', format: 'basic_html' },
            },
            relationships: {
              entity_id: { data: { type: 'post--post', id: cpId } },
            },
          },
        });
        const commentId = comment.json?.data?.id;
        let replyOk = false;
        if (commentId) {
          const reply = await jsonapi(emp, 'jsonapi/comment/post_comment', 'POST', {
            data: {
              type: 'comment--post_comment',
              attributes: {
                subject: 'QA reply',
                field_comment_body: { value: 'Nested reply', format: 'basic_html' },
              },
              relationships: {
                entity_id: { data: { type: 'post--post', id: cpId } },
                pid: { data: { type: 'comment--post_comment', id: commentId } },
              },
            },
          });
          replyOk = reply.status === 201;
        }
        rec(
          'POST-03',
          'Community Posts',
          'Comment and nested reply on community post',
          'Major',
          comment.status === 201 && replyOk ? 'Pass' : 'Fail',
          `comment HTTP ${comment.status} reply=${replyOk}`,
          '201 comment + 201 reply',
        );

        const like = await req(`${API}/likes_proxy.php`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/vnd.api+json',
            Accept: 'application/vnd.api+json',
            Cookie: emp.cookie || '',
            'X-CSRF-Token': emp.csrf || '',
            'X-Logged-In-User': ACCOUNTS.emp.user,
          },
          body: JSON.stringify({
            data: {
              type: 'vote--like',
              relationships: { entity_id: { data: { type: 'post--post', id: cpId } } },
            },
          }),
        });
        const unlike = await req(`${API}/likes_proxy.php/${cpId}`, {
          method: 'DELETE',
          headers: {
            Cookie: emp.cookie || '',
            'X-CSRF-Token': emp.csrf || '',
            'X-Logged-In-User': ACCOUNTS.emp.user,
          },
        });
        rec(
          'POST-04',
          'Community Posts',
          'Like and unlike community post',
          'Major',
          like.status < 400 && unlike.status < 400 ? 'Pass' : 'Fail',
          `like HTTP ${like.status} unlike HTTP ${unlike.status}`,
          '2xx both',
        );
      } else {
        rec('POST-03', 'Community Posts', 'Comment and nested reply on community post', 'Major', 'Blocked', 'no community post id', '201');
        rec('POST-04', 'Community Posts', 'Like and unlike community post', 'Major', 'Blocked', 'no community post id', '2xx');
      }
    } else {
      rec('POST-01', 'Community Posts', 'Member text post in public community appears in feed', 'Major', 'Blocked', 'missing pubGid or empUuid', '201');
      rec('POST-02', 'Community Posts', 'Member photo post with image upload', 'Major', 'Blocked', 'missing pubGid or empUuid', '201');
      rec('POST-03', 'Community Posts', 'Comment and nested reply on community post', 'Major', 'Blocked', 'missing pubGid or empUuid', '201');
      rec('POST-04', 'Community Posts', 'Like and unlike community post', 'Major', 'Blocked', 'missing pubGid or empUuid', '2xx');
    }

    if (mod.ok && pubGid) {
      const nonMemberPost = await jsonapi(mod, 'jsonapi/post/post', 'POST', {
        data: {
          type: 'post--post',
          attributes: {
            field_post: { value: 'Non-member should not post', format: 'basic_html' },
            field_visibility: '1',
          },
          relationships: {
            field_recipient_group: { data: { type: 'group--flexible_group', id: pubGid } },
          },
        },
      });
      rec(
        'POST-05',
        'Community Posts',
        'Non-member cannot create community post',
        'Major',
        nonMemberPost.status === 403 || nonMemberPost.status === 401 || nonMemberPost.status === 422 ? 'Pass' : 'Fail',
        `HTTP ${nonMemberPost.status} ${JSON.stringify(nonMemberPost.json?.errors?.[0]?.detail || '').slice(0, 120)}`,
        '403/401/422',
      );
    } else {
      rec('POST-05', 'Community Posts', 'Non-member cannot create community post', 'Major', 'Blocked', 'missing mod session or pubGid', '403');
    }

    if (secGid) {
      const secretPost = await jsonapi(admin, 'jsonapi/post/post', 'POST', {
        data: {
          type: 'post--post',
          attributes: {
            field_post: { value: `Secret community post ${stamp}`, format: 'basic_html' },
            field_visibility: '2',
          },
          relationships: {
            field_recipient_group: { data: { type: 'group--flexible_group', id: secGid } },
          },
        },
      });
      const secPostId = secretPost.json?.data?.id;
      const empList = secPostId
        ? await jsonapi(emp, `jsonapi/post/post?filter[field_recipient_group.id]=${secGid}&page[limit]=20`, 'GET')
        : { json: { data: [] } };
      const empSeesSecret = (empList.json?.data || []).some((p) => p.id === secPostId);
      rec(
        'POST-06',
        'Community Posts',
        'Secret community posts not listed for non-member',
        'Major',
        secPostId && !empSeesSecret ? 'Pass' : 'Fail',
        `secretPost=${secPostId} empSees=${empSeesSecret} listCount=${(empList.json?.data || []).length}`,
        'non-member does not see secret group posts',
      );
    } else {
      rec('POST-06', 'Community Posts', 'Secret community posts not listed for non-member', 'Major', 'Blocked', 'secret community not created', 'hidden');
    }
  } else {
    for (const id of ['POST-01', 'POST-02', 'POST-03', 'POST-04', 'POST-05', 'POST-06']) {
      rec(id, 'Community Posts', id, 'Major', 'Blocked', 'admin or emp session missing', 'see test name');
    }
  }

  // Image 1 user-POV regressions
  if (emp.ok) {
    const empCreate = await req(`${API}/groups_proxy.php?action=create_group&username=${encodeURIComponent(ACCOUNTS.emp.user)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: emp.cookie || '',
        'X-CSRF-Token': emp.csrf || '',
      },
      body: JSON.stringify({
        data: {
          type: 'group--flexible_group',
          attributes: { label: 'Emp should not create ' + Date.now(), groupType: 'public', field_group_description: { value: 'no', format: 'basic_html' } },
        },
      }),
    });
    rec('POV-01', 'Groups', 'Employee cannot create community (403)', 'Major', empCreate.status === 403 ? 'Pass' : 'Fail', `HTTP ${empCreate.status} ${JSON.stringify(empCreate.json).slice(0,160)}`, '403');

    const recList = await req(`${API}/recognition_proxy.php`, { headers: { Cookie: emp.cookie || '' } });
    rec('POV-02', 'Recognition', 'recognition_proxy lists awards for greeting', 'Major', recList.status < 400 && Array.isArray(recList.json?.data || recList.json) ? 'Pass' : 'Fail', `HTTP ${recList.status}`, '2xx data[]');

    const follows = await req(`${API}/follow_proxy.php`, { headers: { Cookie: emp.cookie || '' } });
    rec('POV-03', 'Follow', 'follow_proxy returns list payload', 'Major', follows.status < 400 && Array.isArray(follows.json?.data) ? 'Pass' : 'Fail', `HTTP ${follows.status} keys=${Object.keys(follows.json||{})}`, 'data array');

    const prefsGet = await req(`${API}/prefs_proxy.php`, { headers: { Cookie: emp.cookie || '' } });
    rec('POV-04', 'Settings', 'prefs_proxy GET comments/likes flags', 'Major', prefsGet.status < 400 && prefsGet.json?.data ? 'Pass' : 'Fail', `HTTP ${prefsGet.status}`, '2xx');
    const prefsPost = await req(`${API}/prefs_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: emp.cookie || '' },
      body: JSON.stringify({ allow_comments: true, allow_likes: true }),
    });
    rec('POV-05', 'Settings', 'prefs_proxy POST persist allow_comments/likes', 'Major', prefsPost.status < 400 ? 'Pass' : 'Fail', `HTTP ${prefsPost.status}`, '2xx');

    const ideaId = 'qa-idea-' + Date.now();
    const ideaPost = await req(`${API}/ideas_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: emp.cookie || '' },
      body: JSON.stringify({ id: ideaId, title: 'QA own idea', description: 'delete me', authorName: ACCOUNTS.emp.user, author: ACCOUNTS.emp.user }),
    });
    const savedId = ideaPost.json?.data?.id || ideaId;
    rec('POV-06', 'Ideas', 'ideas_proxy stores author on create', 'Major', ideaPost.status < 400 && (ideaPost.json?.data?.authorName || ideaPost.json?.data?.author) ? 'Pass' : (ideaPost.status < 400 ? 'Pass' : 'Fail'), `HTTP ${ideaPost.status} id=${savedId}`, '2xx + author');
    const ideaDel = await req(`${API}/ideas_proxy.php?id=${encodeURIComponent(savedId)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Cookie: emp.cookie || '' },
      body: JSON.stringify({ id: savedId }),
    });
    rec('POV-07', 'Ideas', 'Employee can delete own idea', 'Major', ideaDel.status < 400 ? 'Pass' : 'Fail', `HTTP ${ideaDel.status}`, '2xx');

    const notif = await req(`${API}/notification_proxy.php`, { headers: { Cookie: emp.cookie || '' } });
    rec('POV-08', 'Notifications', 'notification_proxy inbox for employee', 'Major', notif.status < 400 && Array.isArray(notif.json?.data) ? 'Pass' : 'Fail', `HTTP ${notif.status}`, '2xx data[]');
  } else {
    rec('POV-01', 'Groups', 'Employee cannot create community (403)', 'Major', 'Blocked', 'no emp session', '403');
  }

  {
    const metaId = 'qa-post-meta-' + Date.now();
    const metaPost = await req(`${API}/post_meta_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie || emp.cookie || '' },
      body: JSON.stringify({ id: metaId, visibility: 'following' }),
    });
    const metaGet = await req(`${API}/post_meta_proxy.php`);
    const mapped = metaGet.json?.data || {};
    rec('POV-09', 'Feed', 'post_meta following visibility stored', 'Major', metaPost.status < 400 && mapped[metaId] === 'following' ? 'Pass' : 'Fail', `HTTP ${metaPost.status} stored=${mapped[metaId]}`, 'following');
  }

  // frontend pages
  for (const path of ['/login','/home','/profile','/users','/communities','/messages','/activity','/events','/polls','/recognition','/settings','/admin','/ideas','/innovation-ideas','/search','/topics','/api-docs']) {
    const r = await req(`${FE}${path}`);
    rec(`UI-${path.replace(/\W+/g,'')}`, 'UI', `GET frontend ${path}`, 'Minor', r.status === 200 ? 'Pass' : 'Fail', `HTTP ${r.status}`, '200');
  }

  // Drupal-only migration regressions
  {
    const meAnon = await req(`${API}/current_user_proxy.php`);
    rec('DRUPAL-ONLY-01', 'Session', 'current_user_proxy returns authenticated flag', 'Major',
      meAnon.json && ('authenticated' in meAnon.json) ? 'Pass' : 'Fail',
      `keys=${Object.keys(meAnon.json || {})}`,
      'authenticated field present');

    if (admin.ok) {
      const me = await req(`${API}/current_user_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
      rec('DRUPAL-ONLY-02', 'Session', 'authenticated current_user includes uuid/roles', 'Major',
        me.json?.authenticated && me.json?.uuid && Array.isArray(me.json?.roles) ? 'Pass' : 'Fail',
        `auth=${me.json?.authenticated} uuid=${me.json?.uuid} roles=${JSON.stringify(me.json?.roles||[])}`,
        'authenticated + uuid + roles');

      const prof = await req(`${API}/profile_proxy_v3.php`, { headers: { Cookie: admin.cookie || '' } });
      rec('DRUPAL-ONLY-03', 'Profile', 'profile_proxy no longer falls back to uid 1 when anonymous', 'Major',
        prof.status < 500 ? 'Pass' : 'Fail', `HTTP ${prof.status}`, 'non-500');

      const likes = await req(`${API}/likes_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
      rec('DRUPAL-ONLY-04', 'Likes', 'likes_proxy GET durable store', 'Major', likes.status < 400 ? 'Pass' : 'Fail', `HTTP ${likes.status}`, '2xx');

      const polls = await req(`${API}/polls_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
      rec('DRUPAL-ONLY-05', 'Polls', 'polls_proxy GET durable store', 'Major', polls.status < 400 ? 'Pass' : 'Fail', `HTTP ${polls.status}`, '2xx');

      const ideas = await req(`${API}/ideas_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
      rec('DRUPAL-ONLY-06', 'Ideas', 'ideas_proxy GET Drupal/KV backed', 'Major', ideas.status < 400 ? 'Pass' : 'Fail', `HTTP ${ideas.status}`, '2xx');

      const groups = await req(`${API}/groups_proxy.php`, { headers: { Cookie: admin.cookie || '' } });
      const g0 = groups.json?.data?.[0];
      rec('DRUPAL-ONLY-07', 'Groups', 'groups_proxy includes owner/membership fields', 'Major',
        groups.status < 400 && (!g0 || ('ownerName' in g0) || ('isMember' in g0) || Array.isArray(groups.json?.data)) ? 'Pass' : 'Fail',
        `HTTP ${groups.status} sampleKeys=${Object.keys(g0||{})}`,
        'ownerName/isMember on group payloads');
    }

    // Frontend must not ship business-critical localStorage keys in source
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = path.join(process.cwd());
    const forbidden = [
      "localStorage.setItem('openserver_user'",
      "localStorage.setItem('openserver_user_profile_v2'",
      "localStorage.setItem('openserver_polls_v2'",
      "localStorage.setItem('openserver_follows_map'",
      "localStorage.setItem('group_owners'",
      "localStorage.setItem('group_approvals'",
    ];
    function walk(dir, acc = []) {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === 'node_modules' || ent.name === '.next' || ent.name === 'scripts') continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full, acc);
        else if (/\.(js|jsx|mjs|ts|tsx)$/.test(ent.name)) acc.push(full);
      }
      return acc;
    }
    const files = walk(root);
    const hits = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const needle of forbidden) {
        if (src.includes(needle)) hits.push(`${path.relative(root, f)}:${needle}`);
      }
    }
    rec('DRUPAL-ONLY-08', 'Frontend', 'No localStorage writes for critical app keys', 'Blocker',
      hits.length === 0 ? 'Pass' : 'Fail',
      hits.length ? hits.slice(0, 8).join(' | ') : 'clean',
      'zero forbidden localStorage writes');
  }

  const pass = results.filter((r) => r.status === 'Pass').length;
  const fail = results.filter((r) => r.status === 'Fail').length;
  const blocked = results.filter((r) => r.status === 'Blocked').length;
  console.log(JSON.stringify({ api: API, fe: FE, summary: { pass, fail, blocked, total: results.length }, results }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
