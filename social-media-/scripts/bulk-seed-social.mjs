#!/usr/bin/env node
/**
 * Seed posts, comments, and likes across the engage.user.* pool, then verify.
 *
 * Usage:
 *   node scripts/bulk-seed-social.mjs
 *   NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/bulk-seed-social.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const PASS = process.env.BULK_USER_PASS || '123456789';
const POST_COUNT = Number(process.env.BULK_POST_COUNT || 300);
const USER_COUNT = Number(process.env.BULK_USER_COUNT || 100);
const DELAY_MS = Number(process.env.BULK_DELAY_MS || 100);
const COMMENTS_PER_POST = Number(process.env.BULK_COMMENTS_PER_POST || 1);
const LIKES_PER_POST = Number(process.env.BULK_LIKES_PER_POST || 2);
const REPORT_PATH = process.env.BULK_SEED_REPORT || path.join(__dirname, 'seed-report.json');

function pad(n) {
  return String(n).padStart(3, '0');
}

function userName(i) {
  const idx = ((i - 1) % USER_COUNT) + 1;
  return `engage.user.${pad(idx)}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cookieJar(setCookie) {
  if (!setCookie) return '';
  const parts = [];
  for (const c of (Array.isArray(setCookie) ? setCookie : [setCookie])) {
    parts.push(c.split(';')[0]);
  }
  return parts.join('; ');
}

async function req(url, opts = {}) {
  const res = await fetch(url, { redirect: 'manual', ...opts });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { res, status: res.status, text, json, ok: res.status >= 200 && res.status < 400 };
}

async function reqWithRetry(url, opts = {}) {
  let result = await req(url, opts);
  if (result.status === 429 || result.status === 503) {
    await sleep(DELAY_MS * 5);
    result = await req(url, opts);
  }
  return result;
}

async function login(name, pass) {
  const { status, json, res } = await reqWithRetry(`${API}/login_proxy.php`, {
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
    name: json?.current_user?.name || name,
    uid: json?.current_user?.uid,
  };
}

const sessionCache = new Map();

async function getSession(username) {
  if (sessionCache.has(username)) return sessionCache.get(username);
  const sess = await login(username, PASS);
  if (!sess.ok) {
    throw new Error(`Login failed for ${username}: HTTP ${sess.status} ${sess.json?.error || sess.json?.message || ''}`);
  }
  sessionCache.set(username, sess);
  return sess;
}

async function jsonapi(sess, apiPath, method, body) {
  const headers = {
    Accept: 'application/vnd.api+json',
    Cookie: sess.cookie,
    'X-CSRF-Token': sess.csrf,
  };
  if (body) headers['Content-Type'] = 'application/vnd.api+json';
  return reqWithRetry(`${API}/${apiPath.replace(/^\//, '')}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function likePost(sess, postUuid) {
  return reqWithRetry(`${API}/likes_proxy.php`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      Cookie: sess.cookie,
      'X-CSRF-Token': sess.csrf,
    },
    body: JSON.stringify({
      data: {
        type: 'vote--like',
        relationships: {
          entity_id: { data: { type: 'post--post', id: postUuid } },
        },
      },
    }),
  });
}

async function createPost(authorName, index) {
  const sess = await getSession(authorName);
  const body = {
    data: {
      type: 'post--post',
      attributes: {
        field_post: {
          value: `Seed post #${index} by ${authorName}`,
          format: 'basic_html',
        },
        field_visibility: '1',
      },
    },
  };
  const res = await jsonapi(sess, 'jsonapi/post/post', 'POST', body);
  if (res.status === 201 && res.json?.data?.id) {
    return { ok: true, postUuid: res.json.data.id, authorName, index };
  }
  const err = res.json?.errors?.[0]?.detail || res.json?.errors?.[0]?.title || res.text?.slice(0, 200);
  return { ok: false, authorName, index, status: res.status, error: err };
}

async function createComment(commenterName, postUuid, index, text) {
  const sess = await getSession(commenterName);
  const body = {
    data: {
      type: 'comment--post_comment',
      attributes: {
        field_comment_body: { value: text, format: 'basic_html' },
        entity_type: 'post',
        field_name: 'field_post_comments',
      },
      relationships: {
        entity_id: { data: { type: 'post--post', id: postUuid } },
      },
    },
  };
  const res = await jsonapi(sess, 'jsonapi/comment/post_comment', 'POST', body);
  if (res.status === 201 && res.json?.data?.id) {
    return { ok: true, commentUuid: res.json.data.id, commenterName, postUuid, index };
  }
  const err = res.json?.errors?.[0]?.detail || res.json?.errors?.[0]?.title || res.text?.slice(0, 200);
  return { ok: false, commenterName, postUuid, index, status: res.status, error: err };
}

async function createLike(likerName, postUuid, index) {
  const sess = await getSession(likerName);
  const res = await likePost(sess, postUuid);
  if ((res.status === 201 || res.status === 200) && res.json?.data?.id) {
    return { ok: true, likeUuid: res.json.data.id, likerName, postUuid, index };
  }
  const err = res.json?.error || res.json?.errors?.[0]?.detail || res.text?.slice(0, 200);
  return { ok: false, likerName, postUuid, index, status: res.status, error: err };
}

function pickUser(offset) {
  const idx = ((offset - 1) % USER_COUNT) + 1;
  return `engage.user.${pad(idx)}`;
}

async function phase1CreatePosts() {
  console.log(`\n=== Phase 1: Create ${POST_COUNT} posts (round-robin across ${USER_COUNT} users) ===`);
  const posts = [];
  const failures = [];

  for (let i = 1; i <= POST_COUNT; i++) {
    const author = userName(i);
    const result = await createPost(author, i);
    if (result.ok) {
      posts.push(result);
    } else {
      failures.push(result);
      console.error(`  FAIL post #${i} (${author}): HTTP ${result.status} ${result.error}`);
    }
    if (i % 25 === 0 || i === POST_COUNT) {
      console.log(`  posts ${i}/${POST_COUNT} (ok=${posts.length} fail=${failures.length})`);
    }
    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }

  return { posts, failures };
}

async function phase2Comments(posts) {
  console.log(`\n=== Phase 2: Add comments (${COMMENTS_PER_POST} per post + bonus on every 10th) ===`);
  const comments = [];
  const failures = [];

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const postIndex = i + 1;

    for (let c = 0; c < COMMENTS_PER_POST; c++) {
      const commenter = pickUser(postIndex + c + 1);
      const text = `Comment on seed post #${post.index} from ${commenter}`;
      const result = await createComment(commenter, post.postUuid, postIndex, text);
      if (result.ok) comments.push(result);
      else {
        failures.push(result);
        console.error(`  FAIL comment on #${post.index}: HTTP ${result.status} ${result.error}`);
      }
      if (DELAY_MS > 0) await sleep(DELAY_MS);
    }

    if (postIndex % 10 === 0) {
      const secondCommenter = pickUser(postIndex + 3);
      const result = await createComment(
        secondCommenter,
        post.postUuid,
        postIndex,
        `Second comment on seed post #${post.index} from ${secondCommenter}`,
      );
      if (result.ok) comments.push(result);
      else failures.push(result);
      if (DELAY_MS > 0) await sleep(DELAY_MS);
    }

    if ((i + 1) % 50 === 0 || i + 1 === posts.length) {
      console.log(`  comments progress ${i + 1}/${posts.length} (ok=${comments.length} fail=${failures.length})`);
    }
  }

  return { comments, failures, expectedMin: posts.length * COMMENTS_PER_POST };
}

async function phase3Likes(posts) {
  console.log(`\n=== Phase 3: Add likes (${LIKES_PER_POST} per post) ===`);
  const likes = [];
  const failures = [];

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const postIndex = i + 1;

    for (let l = 0; l < LIKES_PER_POST; l++) {
      const liker = pickUser(postIndex + l + 5);
      const result = await createLike(liker, post.postUuid, postIndex);
      if (result.ok) likes.push(result);
      else {
        failures.push(result);
        console.error(`  FAIL like on #${post.index} by ${liker}: HTTP ${result.status} ${result.error}`);
      }
      if (DELAY_MS > 0) await sleep(DELAY_MS);
    }

    if ((i + 1) % 50 === 0 || i + 1 === posts.length) {
      console.log(`  likes progress ${i + 1}/${posts.length} (ok=${likes.length} fail=${failures.length})`);
    }
  }

  return { likes, failures, expectedMin: posts.length * LIKES_PER_POST };
}

async function phase4Verify(posts, commentStats, likeStats) {
  console.log('\n=== Phase 4: Verification ===');
  const checks = [];

  const countRes = await req(`${API}/jsonapi/post/post?page[limit]=50&sort=-created`);
  const recentPosts = countRes.json?.data?.length ?? 0;
  checks.push({
    name: 'Posts created and visible in JSON:API',
    pass: posts.length >= Math.min(POST_COUNT, recentPosts) && recentPosts >= Math.min(50, POST_COUNT),
    expected: `${POST_COUNT} seeded (or ${Math.min(50, POST_COUNT)}+ visible)`,
    actual: { seeded: posts.length, recentVisible: recentPosts },
  });

  const sampleIndices = [0, Math.floor(posts.length / 4), Math.floor(posts.length / 2), Math.floor(posts.length * 3 / 4), posts.length - 1]
    .filter((v, i, a) => a.indexOf(v) === i);
  let samplePostsOk = 0;
  for (const idx of sampleIndices) {
    const p = posts[idx];
    if (!p) continue;
    const r = await req(`${API}/jsonapi/post/post/${p.postUuid}`);
    if (r.status === 200) samplePostsOk++;
  }
  checks.push({
    name: 'Sample posts exist (5 random UUIDs)',
    pass: samplePostsOk === sampleIndices.length,
    expected: sampleIndices.length,
    actual: samplePostsOk,
  });

  let sampleCommentsOk = 0;
  for (const idx of sampleIndices) {
    const p = posts[idx];
    if (!p) continue;
    const r = await req(`${API}/jsonapi/comment/post_comment?filter[entity_id.id]=${encodeURIComponent(p.postUuid)}&page[limit]=1`);
    const commentCount = r.json?.meta?.count ?? (r.json?.data?.length || 0);
    if (commentCount >= 1) sampleCommentsOk++;
  }
  checks.push({
    name: 'Comments on sample posts',
    pass: sampleCommentsOk === sampleIndices.length,
    expected: `>= 1 comment on each of ${sampleIndices.length} posts`,
    actual: sampleCommentsOk,
  });

  const likesRes = await req(`${API}/likes_proxy.php`);
  const allLikes = likesRes.json?.data || [];
  const seededUuids = new Set(posts.map((p) => p.postUuid));
  const likesOnSeeded = allLikes.filter((like) => {
    const entityId = like?.relationships?.entity_id?.data?.id;
    return entityId && seededUuids.has(entityId);
  });
  const expectedLikes = likeStats.likes?.length > 0
    ? Math.floor(likeStats.likes.length * 0.9)
    : Math.floor(posts.length * LIKES_PER_POST * 0.9);
  checks.push({
    name: 'Likes persisted for seeded posts',
    pass: likesOnSeeded.length >= expectedLikes,
    expected: `>= ${expectedLikes}`,
    actual: likesOnSeeded.length,
  });

  let spotOk = true;
  let spotEvidence = {};
  try {
    const spotUser = 'engage.user.050';
    const sess = await getSession(spotUser);
    const spotPost = await jsonapi(sess, 'jsonapi/post/post', 'POST', {
      data: {
        type: 'post--post',
        attributes: {
          field_post: { value: `Spot-check post by ${spotUser} at ${new Date().toISOString()}`, format: 'basic_html' },
          field_visibility: '1',
        },
      },
    });
    const spotUuid = spotPost.json?.data?.id;
    spotEvidence.post = { status: spotPost.status, uuid: spotUuid };

    const commenter = await getSession('engage.user.051');
    const spotComment = spotUuid ? await jsonapi(commenter, 'jsonapi/comment/post_comment', 'POST', {
      data: {
        type: 'comment--post_comment',
        attributes: {
          field_comment_body: { value: 'Spot-check comment', format: 'basic_html' },
          entity_type: 'post',
          field_name: 'field_post_comments',
        },
        relationships: { entity_id: { data: { type: 'post--post', id: spotUuid } } },
      },
    }) : { status: 0 };
    spotEvidence.comment = { status: spotComment.status };

    const liker = await getSession('engage.user.052');
    const spotLike = spotUuid ? await likePost(liker, spotUuid) : { status: 0 };
    spotEvidence.like = { status: spotLike.status };

    spotOk = spotPost.status === 201 && spotComment.status === 201 && (spotLike.status === 201 || spotLike.status === 200);
  } catch (err) {
    spotOk = false;
    spotEvidence.error = err.message;
  }
  checks.push({
    name: 'Spot login + create post/comment/like (engage.user.050)',
    pass: spotOk,
    expected: '201 for post and comment, 201/200 for like',
    actual: spotEvidence,
  });

  for (const c of checks) {
    console.log(`  ${c.pass ? 'PASS' : 'FAIL'}: ${c.name} (expected: ${c.expected}, actual: ${JSON.stringify(c.actual)})`);
  }

  return { checks, allPassed: checks.every((c) => c.pass) };
}

async function verifyOnlyFromApi() {
  console.log('\n=== Verify-only mode: checking API state ===');
  const listRes = await req(`${API}/jsonapi/post/post?page[limit]=50&sort=-created`);
  const recentPosts = listRes.json?.data || [];
  const posts = recentPosts.slice(0, Math.min(POST_COUNT, recentPosts.length)).map((p, i) => ({
    postUuid: p.id,
    index: i + 1,
  }));
  const commentStats = { comments: [], likes: [] };
  const likeStats = { likes: [] };
  return phase4Verify(posts, commentStats, likeStats);
}

async function main() {
  const verifyOnly = process.argv.includes('--verify-only');
  const startedAt = new Date().toISOString();
  console.log(`Bulk seed social data on ${API}`);
  console.log(`Posts=${POST_COUNT} Users=${USER_COUNT} Delay=${DELAY_MS}ms`);

  if (verifyOnly) {
    const verify = await verifyOnlyFromApi();
    const report = {
      startedAt,
      finishedAt: new Date().toISOString(),
      api: API,
      mode: 'verify-only',
      verification: verify.checks,
      allPassed: verify.allPassed,
    };
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
    console.log(`\nReport written to ${REPORT_PATH}`);
    process.exit(verify.allPassed ? 0 : 1);
  }

  const probe = await login('engage.user.001', PASS);
  if (!probe.ok) {
    console.error('Cannot login as engage.user.001 — run bulk-create-users.mjs first.');
    process.exit(1);
  }
  console.log('User pool probe: engage.user.001 login OK');

  const postStats = await phase1CreatePosts();
  if (postStats.posts.length === 0) {
    console.error('\nNo posts created — aborting.');
    process.exit(1);
  }

  const commentStats = await phase2Comments(postStats.posts);
  const likeStats = await phase3Likes(postStats.posts);
  const verify = await phase4Verify(postStats.posts, commentStats, likeStats);

  const report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    api: API,
    config: { POST_COUNT, USER_COUNT, DELAY_MS, COMMENTS_PER_POST, LIKES_PER_POST },
    results: {
      posts: { ok: postStats.posts.length, failed: postStats.failures.length },
      comments: { ok: commentStats.comments.length, failed: commentStats.failures.length },
      likes: { ok: likeStats.likes.length, failed: likeStats.failures.length },
    },
    verification: verify.checks,
    allPassed: verify.allPassed,
    failures: {
      posts: postStats.failures.slice(0, 20),
      comments: commentStats.failures.slice(0, 20),
      likes: likeStats.failures.slice(0, 20),
    },
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log(`\nReport written to ${REPORT_PATH}`);
  console.log('\nSummary:');
  console.log(`  Posts:    ${report.results.posts.ok} ok, ${report.results.posts.failed} failed`);
  console.log(`  Comments: ${report.results.comments.ok} ok, ${report.results.comments.failed} failed`);
  console.log(`  Likes:    ${report.results.likes.ok} ok, ${report.results.likes.failed} failed`);
  console.log(`  Verify:   ${verify.checks.filter((c) => c.pass).length}/${verify.checks.length} checks passed`);

  if (!verify.allPassed || postStats.failures.length > 0) {
    console.error('\nBulk seed FAILED');
    process.exit(1);
  }
  console.log('\nBulk seed PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
