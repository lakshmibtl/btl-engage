#!/usr/bin/env node
/**
 * Smoke-test Drupal APIs used by the social-media frontend.
 * Usage: node scripts/api-test.mjs
 */
const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const ORIGINS = ['http://localhost:8889', 'http://127.0.0.1:8889'];

async function probe(path, opts = {}) {
  const url = path.startsWith('http') ? path : `${API}/${path.replace(/^\//, '')}`;
  try {
    const res = await fetch(url, { ...opts, redirect: 'manual' });
    return { url, status: res.status, ok: res.status >= 200 && res.status < 400 };
  } catch (err) {
    return { url, status: 0, ok: false, error: err.message };
  }
}

async function cors(path, origin) {
  const url = `${API}/${path.replace(/^\//, '')}`;
  try {
    const res = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
      },
    });
    const allow = res.headers.get('access-control-allow-origin') || '';
    return { origin, status: res.status, allow, ok: allow === origin || allow === '*' };
  } catch (err) {
    return { origin, status: 0, ok: false, error: err.message };
  }
}

const endpoints = [
  'jsonapi',
  'session/token',
  'user/login_status?_format=json',
  'jsonapi/user/user',
  'jsonapi/post/photo',
  'jsonapi/post/post',
  'jsonapi/profile/profile',
  'jsonapi/node/event',
  'jsonapi/group/flexible_group',
  'jsonapi/flagging/follow_content',
  'likes_proxy.php',
  'messages_proxy.php?username=admin',
  'polls_proxy.php',
  'activity_proxy.php',
  'notification_proxy.php',
  'roles_proxy.php',
  'groups_proxy.php',
  'profile_proxy_v3.php',
  'recognition_proxy.php',
  'ideas_proxy.php',
  'events_proxy.php',
  'prefs_proxy.php',
  'post_meta_proxy.php',
];

async function main() {
  const rows = [];
  for (const ep of endpoints) {
    rows.push({ kind: 'GET', ...(await probe(ep)) });
  }
  const corsRows = [];
  for (const origin of ORIGINS) {
    corsRows.push(await cors('jsonapi', origin));
    corsRows.push(await cors('polls_proxy.php', origin));
  }

  const crud = [];
  const rec = { id: `rec-test-${Date.now()}`, sender: 'api-test', recipient: 'qa', badge: 'Star', message: 'persist check', date: 'today', likes: 1 };
  const created = await fetch(`${API}/recognition_proxy.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rec),
  });
  const createdJson = await created.json().catch(() => ({}));
  crud.push({ op: 'recognition POST', status: created.status, ok: created.ok });
  const listed = await fetch(`${API}/recognition_proxy.php`);
  const listedJson = await listed.json().catch(() => ({ data: [] }));
  const found = (listedJson.data || []).some((x) => x.id === rec.id || x.id === createdJson.data?.id);
  crud.push({ op: 'recognition GET after POST', status: listed.status, ok: found });

  const poll = { id: `poll-test-${Date.now()}`, question: 'API test?', options: [{ id: 'a', text: 'Yes', votes: 0 }], userVotes: {}, totalVotes: 0 };
  const pRes = await fetch(`${API}/polls_proxy.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(poll) });
  crud.push({ op: 'poll POST', status: pRes.status, ok: pRes.ok });
  const pList = await fetch(`${API}/polls_proxy.php`);
  const pJson = await pList.json().catch(() => []);
  const pArr = Array.isArray(pJson) ? pJson : (pJson.data || []);
  crud.push({ op: 'poll GET after POST', status: pList.status, ok: pArr.some((x) => x.id === poll.id) });

  console.log(JSON.stringify({ api: API, rows, corsRows, crud }, null, 2));
  const failed = [...rows, ...corsRows, ...crud].filter((r) => !r.ok);
  if (failed.length) {
    console.error(`\nFAILED ${failed.length} check(s)`);
    process.exitCode = 1;
  } else {
    console.error('\nAll checks passed');
  }
}

main();
