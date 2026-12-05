#!/usr/bin/env node
/**
 * Seed communities via groups_proxy.php with optional user joins and sample posts.
 *
 * Usage:
 *   node scripts/bulk-create-communities.mjs
 *   BULK_COMMUNITY_COUNT=500 NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/bulk-create-communities.mjs
 *
 * Env:
 *   BULK_COMMUNITY_COUNT   (default 500)
 *   BULK_PUBLIC_RATIO      (default 0.65)
 *   BULK_CREATOR_USER      (default qa_admin)
 *   BULK_CREATOR_PASS      (default QaPass-2026!)
 *   BULK_JOIN_USERS        (default true — set 0/false to skip)
 *   BULK_JOIN_MIN          (default 5)
 *   BULK_JOIN_MAX          (default 15)
 *   BULK_USER_PREFIX       (default engage.user)
 *   BULK_USER_COUNT        (default 100)
 *   BULK_SAMPLE_POSTS      (default true — 1 post per community as creator)
 *   BULK_DELAY_MS          (default 50)
 *   BULK_MANIFEST          (default bulk-communities-manifest.json)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const COUNT = Number(process.env.BULK_COMMUNITY_COUNT || 500);
const PUBLIC_RATIO = Number(process.env.BULK_PUBLIC_RATIO || 0.65);
const CREATOR_USER = process.env.BULK_CREATOR_USER || process.env.QA_ADMIN_USER || 'qa_admin';
const CREATOR_PASS = process.env.BULK_CREATOR_PASS || process.env.QA_ADMIN_PASS || 'QaPass-2026!';
const JOIN_USERS = !['0', 'false', 'no'].includes(String(process.env.BULK_JOIN_USERS ?? 'true').toLowerCase());
const JOIN_MIN = Number(process.env.BULK_JOIN_MIN || 5);
const JOIN_MAX = Number(process.env.BULK_JOIN_MAX || 15);
const USER_PREFIX = process.env.BULK_USER_PREFIX || 'engage.user';
const USER_COUNT = Number(process.env.BULK_USER_COUNT || 100);
const SAMPLE_POSTS = !['0', 'false', 'no'].includes(String(process.env.BULK_SAMPLE_POSTS ?? 'true').toLowerCase());
const DELAY_MS = Number(process.env.BULK_DELAY_MS || 50);
const MANIFEST_PATH = path.resolve(
  __dirname,
  process.env.BULK_MANIFEST || 'bulk-communities-manifest.json'
);

const THEMES = [
  'Engineering', 'HR', 'Wellness', 'Design', 'Sales', 'Marketing', 'Finance',
  'Operations', 'Legal', 'Support', 'Product', 'Research', 'DevOps', 'QA',
  'Leadership', 'Onboarding', 'Remote Work', 'Innovation', 'Sustainability', 'DEI',
];

const DESCRIPTIONS = [
  'A space to share updates, ask questions, and connect with peers.',
  'Discuss best practices, resources, and team wins.',
  'Join conversations about projects, tools, and collaboration.',
  'Community for learning, mentoring, and professional growth.',
];

function pad(n, width = 3) {
  return String(n).padStart(width, '0');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function req(url, opts = {}) {
  const res = await fetch(url, { redirect: 'manual', ...opts });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { res, status: res.status, json, text, ok: res.status >= 200 && res.status < 400 };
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
    uuid: json?.current_user?.uid ? undefined : json?.current_user?.uid,
  };
}

async function getCsrf(cookie) {
  const r = await req(`${API}/session/token`, { headers: { Cookie: cookie } });
  return r.ok ? r.text.trim() : '';
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return { communities: [], joins: [], posts: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return { communities: [], joins: [], posts: [] };
  }
}

function saveManifest(manifest) {
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

function communitySpec(i) {
  const theme = THEMES[i % THEMES.length];
  const desc = DESCRIPTIONS[i % DESCRIPTIONS.length];
  const groupType = Math.random() < PUBLIC_RATIO ? 'public' : 'secret';
  return {
    index: i,
    label: `Community ${pad(i)} — ${theme}`,
    groupType,
    description: `${desc} (${theme} focus.)`,
  };
}

function pickRandom(arr, count) {
  const copy = [...arr];
  const picked = [];
  const n = Math.min(count, copy.length);
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    picked.push(copy.splice(idx, 1)[0]);
  }
  return picked;
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

async function createCommunity(admin, spec, manifest) {
  const existing = manifest.communities.find((c) => c.index === spec.index);
  if (existing?.id) {
    return { ...existing, skipped: true };
  }

  const csrf = admin.csrf || (await getCsrf(admin.cookie));
  const { status, json } = await req(
    `${API}/groups_proxy.php?action=create_group&username=${encodeURIComponent(CREATOR_USER)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Cookie: admin.cookie,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({
        data: {
          type: 'group--flexible_group',
          attributes: {
            label: spec.label,
            groupType: spec.groupType,
            field_group_description: { value: spec.description, format: 'basic_html' },
          },
        },
      }),
    }
  );

  const id = json?.data?.id;
  const entry = {
    index: spec.index,
    id,
    label: spec.label,
    groupType: spec.groupType,
    status,
    createdAt: new Date().toISOString(),
  };

  if (id && status < 300) {
    manifest.communities.push(entry);
    saveManifest(manifest);
    return entry;
  }

  entry.error = json?.errors?.[0]?.detail || json?.message || `HTTP ${status}`;
  return entry;
}

async function resolveUserUuid(admin, username) {
  const cached = admin._userUuidCache?.[username];
  if (cached) return cached;

  const r = await req(
    `${API}/jsonapi/user/user?filter[name]=${encodeURIComponent(username)}`,
    {
      headers: { Accept: 'application/vnd.api+json', Cookie: admin.cookie },
    }
  );
  const uuid = r.json?.data?.[0]?.id || '';
  admin._userUuidCache = admin._userUuidCache || {};
  admin._userUuidCache[username] = uuid;
  return uuid;
}

async function joinCommunityAs(admin, groupId, username) {
  const userUuid = await resolveUserUuid(admin, username);
  if (!userUuid) return { ok: false, error: 'user not found' };

  const csrf = admin.csrf || (await getCsrf(admin.cookie));
  const { status, json } = await req(`${API}/groups_proxy.php?action=join_group`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/vnd.api+json',
      Accept: 'application/vnd.api+json',
      Cookie: admin.cookie,
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({
      data: {
        type: 'group_content--flexible_group-group_membership',
        relationships: {
          gid: { data: { type: 'group--flexible_group', id: groupId } },
          entity_id: { data: { type: 'user--user', id: userUuid } },
        },
      },
    }),
  });

  return { ok: status < 400, status, detail: json?.errors?.[0]?.detail };
}

async function createSamplePost(admin, groupId, label) {
  const csrf = admin.csrf || (await getCsrf(admin.cookie));
  const { status, json } = await req(`${API}/jsonapi/post/post`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/vnd.api+json',
      Accept: 'application/vnd.api+json',
      Cookie: admin.cookie,
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({
      data: {
        type: 'post--post',
        attributes: {
          field_post: {
            value: `Welcome to ${label}! Share your first update here.`,
            format: 'basic_html',
          },
          field_visibility: '1',
        },
        relationships: {
          field_recipient_group: {
            data: { type: 'group--flexible_group', id: groupId },
          },
        },
      },
    }),
  });

  return { ok: status === 201 || status === 200, status, postId: json?.data?.id };
}

async function main() {
  console.log(`Seeding up to ${COUNT} communities on ${API} ...`);
  console.log(`Manifest: ${MANIFEST_PATH}`);

  const admin = await login(CREATOR_USER, CREATOR_PASS);
  if (!admin.ok) {
    console.error(`Login failed for ${CREATOR_USER}: HTTP ${admin.status}`);
    process.exit(1);
  }
  admin._userUuidCache = {};

  const manifest = loadManifest();
  const existingIndices = new Set(manifest.communities.map((c) => c.index));

  let created = 0;
  let failed = 0;
  let skipped = 0;

  for (let i = 1; i <= COUNT; i++) {
    const spec = communitySpec(i);
    const result = await createCommunity(admin, spec, manifest);

    if (result.skipped) {
      skipped++;
    } else if (result.id) {
      created++;
      if (i % 25 === 0 || i === COUNT) {
        console.log(`  communities ${i}/${COUNT} (created=${created}, skipped=${skipped}, failed=${failed})`);
      }
    } else {
      failed++;
      console.error(`  FAIL #${i} ${spec.label}: ${result.error}`);
    }

    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }

  console.log(`\nCommunities: created=${created} skipped=${skipped} failed=${failed}`);

  const publicCommunities = manifest.communities.filter(
    (c) => c.id && c.groupType === 'public'
  );

  if (JOIN_USERS && publicCommunities.length > 0) {
    console.log(`\nAssigning memberships (${JOIN_MIN}-${JOIN_MAX} public communities per user) ...`);
    let joinOk = 0;
    let joinFail = 0;

    for (let u = 1; u <= USER_COUNT; u++) {
      const username = `${USER_PREFIX}.${pad(u)}`;
      const joinCount = randInt(JOIN_MIN, JOIN_MAX);
      const targets = pickRandom(publicCommunities, joinCount);

      for (const comm of targets) {
        const key = `${username}:${comm.id}`;
        if (manifest.joins.some((j) => j.key === key)) continue;

        const result = await joinCommunityAs(admin, comm.id, username);
        manifest.joins.push({
          key,
          username,
          groupId: comm.id,
          ok: result.ok,
          status: result.status,
        });
        if (result.ok) joinOk++;
        else joinFail++;

        if (DELAY_MS > 0) await sleep(DELAY_MS);
      }

      if (u % 20 === 0 || u === USER_COUNT) {
        saveManifest(manifest);
        console.log(`  users ${u}/${USER_COUNT} (joins ok=${joinOk} fail=${joinFail})`);
      }
    }
    saveManifest(manifest);
    console.log(`Memberships: ok=${joinOk} fail=${joinFail}`);
  }

  if (SAMPLE_POSTS) {
    console.log('\nCreating sample welcome posts ...');
    let postOk = 0;
    let postFail = 0;

    for (const comm of manifest.communities) {
      if (!comm.id) continue;
      if (manifest.posts.some((p) => p.groupId === comm.id)) continue;

      const result = await createSamplePost(admin, comm.id, comm.label);
      manifest.posts.push({
        groupId: comm.id,
        postId: result.postId,
        ok: result.ok,
        status: result.status,
      });
      if (result.ok) postOk++;
      else postFail++;

      if (DELAY_MS > 0) await sleep(DELAY_MS);
    }
    saveManifest(manifest);
    console.log(`Sample posts: ok=${postOk} fail=${postFail}`);
  }

  const totalInManifest = manifest.communities.filter((c) => c.id).length;
  console.log(`\nDone. ${totalInManifest} communities in manifest.`);

  if (failed > 0 && created === 0 && skipped === 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
