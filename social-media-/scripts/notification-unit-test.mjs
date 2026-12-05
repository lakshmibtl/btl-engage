#!/usr/bin/env node
/**
 * Unit + API smoke tests for system notifications fix.
 *
 * Usage:
 *   node scripts/notification-unit-test.mjs
 *   NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/notification-unit-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');

const results = [];

function assert(name, condition, detail = '') {
  results.push({
    name,
    ok: Boolean(condition),
    detail: detail || (condition ? 'ok' : 'failed'),
  });
}

/** Mirrors Appshell unread derivation */
function deriveUnreadCount(json) {
  const items = Array.isArray(json?.data) ? json.data : [];
  if (typeof json?.unread_count === 'number') return json.unread_count;
  return items.filter((n) => n.attributes?.unread).length;
}

/** Expected create payload from home sendNotification */
function buildCreatePayload(messageType, messageText, recipientUid) {
  if (!recipientUid) return null;
  return {
    action: 'create',
    recipient_uid: recipientUid,
    text: messageText,
    type: messageType,
  };
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readRepo(rel) {
  return fs.readFileSync(path.join(REPO, rel), 'utf8');
}

async function apiJson(pathname, opts = {}) {
  const url = `${API}/${pathname.replace(/^\//, '')}`;
  try {
    const res = await fetch(url, {
      ...opts,
      headers: {
        Accept: 'application/json',
        ...(opts.headers || {}),
      },
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { _raw: text.slice(0, 200) };
    }
    return { url, status: res.status, json, ok: res.status >= 200 && res.status < 300 };
  } catch (err) {
    return { url, status: 0, json: null, ok: false, error: err.message };
  }
}

function runUnitTests() {
  const home = read('app/home/page.js');
  const appshell = read('components/Appshell.js');
  const polls = read('app/polls/page.js');
  const events = read('app/events/page.js');
  const notifLib = read('lib/notifications.js');
  const proxy = readRepo('open_social/notification_proxy.php');
  const bootstrap = readRepo('open_social/openserver_bootstrap.php');
  const messages = readRepo('open_social/messages_proxy.php');

  // --- Source wiring ---
  assert(
    'home does not call notification_create_proxy.php',
    !home.includes('notification_create_proxy.php')
  );
  assert(
    'lib/notifications.js posts to notification_proxy.php',
    notifLib.includes('/notification_proxy.php') &&
      notifLib.includes("action: 'create'") &&
      notifLib.includes('recipient_uid:')
  );
  assert(
    'lib/notifications.js exports notifyFollowers',
    notifLib.includes('export async function notifyFollowers') &&
      notifLib.includes('follow_proxy.php')
  );
  assert(
    'home imports sendNotification + notifyFollowers',
    home.includes("from '../../lib/notifications'") &&
      home.includes('notifyFollowers') &&
      home.includes('sendNotification')
  );
  assert(
    'home post create uses notifyFollowers',
    home.includes("notifyFollowers(\n        'create_post_profile'") ||
      /notifyFollowers\(\s*'create_post_profile'/.test(home)
  );
  assert(
    'polls create uses notifyFollowers',
    polls.includes("from '../../lib/notifications'") &&
      /notifyFollowers\(\s*'create_poll'/.test(polls)
  );
  assert(
    'events create uses notifyFollowers',
    events.includes("from '../../lib/notifications'") &&
      /notifyFollowers\(\s*'create_event_community'/.test(events)
  );
  assert(
    'Appshell polls notification_proxy.php',
    appshell.includes('/notification_proxy.php')
  );
  assert(
    'Appshell uses unread_count',
    appshell.includes('unread_count')
  );
  assert(
    'Appshell POSTs mark_seen',
    appshell.includes("action: 'mark_seen'")
  );
  assert(
    'Appshell awaits mark_seen before navigate',
    appshell.includes('await markNotificationsSeen()') &&
      appshell.includes('markingSeenRef')
  );
  assert(
    'Appshell skips GET while mark_seen in flight',
    appshell.includes('markingSeenRef.current') &&
      appshell.includes('if (!force && markingSeenRef.current) return')
  );
  assert(
    'Appshell routes poll notifications to /polls',
    appshell.includes("router.push('/polls')")
  );
  assert(
    'proxy create uses notification_save',
    /\$action === 'create'[\s\S]*notification_save\(/m.test(proxy)
  );

  const createStart = proxy.indexOf("if ($action === 'create'");
  const createEnd = proxy.indexOf("if ($action === 'mark_seen'");
  const createSection = createStart >= 0 && createEnd > createStart
    ? proxy.slice(createStart, createEnd)
    : '';
  assert(
    'proxy create does not double-write via openserver_notify_user()',
    createSection.length > 0 && !createSection.includes('openserver_notify_user(')
  );
  assert(
    'messages_proxy still notifies once via openserver_notify_user',
    messages.includes('openserver_notify_user(')
  );
  assert(
    'proxy documents mark_seen action',
    proxy.includes("if ($action === 'mark_seen'")
  );
  assert(
    'inbox KV writes use openserver_inbox lock',
    bootstrap.includes('openserver_inbox_lock_acquire') &&
      proxy.includes('openserver_inbox_lock_acquire') &&
      bootstrap.includes("acquire('openserver_inbox_v1'")
  );
  assert(
    'lib/notifications normalizes recipient uid',
    notifLib.includes('normalizeRecipientUid') &&
      notifLib.includes('console.warn')
  );
  assert(
    'home resolves author uid from relationship meta',
    home.includes('drupal_internal__target_id')
  );
  assert(
    'home notifies followers after successful post create',
    /if \(res\.ok\)[\s\S]*notifyFollowers\(\s*'create_post_profile'/m.test(home)
  );

  const messagesPage = read('app/messages/page.js');
  assert(
    'messages page reads ?chat= search param',
    messagesPage.includes('useSearchParams') &&
      messagesPage.includes("get('chat')")
  );
  assert(
    'messages page auto-selects / opens conversation for entry box',
    messagesPage.includes('autoSelectedRef') &&
      messagesPage.includes('deepLinkHandledRef') &&
      messagesPage.includes('openConversation')
  );
  assert(
    'messages composer uses flexShrink 0',
    messagesPage.includes("flexShrink: 0") &&
      messagesPage.includes('Form Input Footer')
  );

  // --- Pure logic unit tests ---
  assert(
    'deriveUnreadCount prefers unread_count field',
    deriveUnreadCount({
      unread_count: 2,
      data: [
        { attributes: { unread: true } },
        { attributes: { unread: true } },
        { attributes: { unread: true } },
      ],
    }) === 2
  );
  assert(
    'deriveUnreadCount falls back to attributes.unread filter',
    deriveUnreadCount({
      data: [
        { attributes: { unread: true } },
        { attributes: { unread: false } },
        { attributes: { unread: true } },
      ],
    }) === 2
  );
  assert(
    'deriveUnreadCount returns 0 for empty inbox',
    deriveUnreadCount({ unread_count: 0, data: [] }) === 0
  );
  assert(
    'buildCreatePayload returns null without recipient',
    buildCreatePayload('create_like_node_or_post', 'liked', null) === null
  );
  assert(
    'buildCreatePayload shape matches live proxy contract',
    JSON.stringify(
      buildCreatePayload('create_like_node_or_post', 'Alice liked a post', 7)
    ) ===
      JSON.stringify({
        action: 'create',
        recipient_uid: 7,
        text: 'Alice liked a post',
        type: 'create_like_node_or_post',
      })
  );
}

async function runApiTests() {
  const missing = await apiJson('notification_create_proxy.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create' }),
  });
  assert(
    'live notification_create_proxy.php is not deployed (404)',
    missing.status === 404,
    `HTTP ${missing.status}${missing.error ? ` ${missing.error}` : ''}`
  );

  const unauthGet = await apiJson('notification_proxy.php');
  assert(
    'GET notification_proxy without session returns 401 + unread_count',
    unauthGet.status === 401 &&
      unauthGet.json?.ok === false &&
      typeof unauthGet.json?.unread_count === 'number',
    `HTTP ${unauthGet.status} ${JSON.stringify(unauthGet.json).slice(0, 120)}`
  );

  const marker = `unit-test-notif-${Date.now()}`;
  const create = await apiJson('notification_proxy.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'create',
      recipient_uid: 2,
      text: marker,
      type: 'create_like_node_or_post',
    }),
  });
  const created = create.json?.data;
  const singleObject = created && !Array.isArray(created) && typeof created === 'object';
  assert(
    'POST create returns single notification object (no double-write)',
    (create.status === 201 || create.status === 200) &&
      create.json?.ok === true &&
      singleObject &&
      created.text === marker &&
      typeof created.id === 'string',
    `HTTP ${create.status} ${JSON.stringify(create.json).slice(0, 200)}${create.error ? ` ${create.error}` : ''}`
  );

  const markSeen = await apiJson('notification_proxy.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mark_seen' }),
  });
  assert(
    'POST mark_seen without session returns 401',
    markSeen.status === 401 && markSeen.json?.ok === false,
    `HTTP ${markSeen.status} ${JSON.stringify(markSeen.json).slice(0, 120)}`
  );
}

async function main() {
  console.log(`Notification unit tests (API=${API})\n`);
  runUnitTests();
  await runApiTests();

  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail && r.detail !== 'ok' ? ` — ${r.detail}` : ''}`);
  }
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.error(`FAILED ${failed.length} test(s)`);
    process.exitCode = 1;
  } else {
    console.log('All notification tests passed');
  }
}

main();
