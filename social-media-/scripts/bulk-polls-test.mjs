#!/usr/bin/env node
/**
 * Create flagged bulk test polls, simulate user votes, and verify persistence.
 *
 * Usage:
 *   node scripts/bulk-polls-test.mjs
 *   node scripts/bulk-polls-test.mjs --cleanup
 *   BULK_POLL_COUNT=50 NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/bulk-polls-test.mjs
 */

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const COUNT = Number(process.env.BULK_POLL_COUNT || 500);
const VOTERS = Number(process.env.BULK_POLL_VOTERS || 100);
const DELAY_MS = Number(process.env.BULK_POLL_DELAY_MS || 25);
const CATEGORY = 'BulkTest';
const RUN_ID = Date.now();
const SAMPLE_SIZE = 20;

const args = process.argv.slice(2);
const CLEANUP_ONLY = args.includes('--cleanup');

function pad(n) {
  return String(n).padStart(3, '0');
}

function voterName(i) {
  return `engage.user.${pad(i)}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function req(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { res, status: res.status, ok: res.ok, json, text };
}

async function listPolls() {
  const { json } = await req(`${API}/polls_proxy.php`);
  return Array.isArray(json) ? json : (json?.data || []);
}

function isBulkPoll(poll) {
  return poll?.category === CATEGORY || String(poll?.question || '').startsWith('[BulkTest]');
}

function pollSpec(n) {
  const id = `poll-bulk-${RUN_ID}-${n}`;
  return {
    id,
    question: `[BulkTest] Poll ${n}: Which option do you prefer?`,
    category: CATEGORY,
    author: 'bulk-test',
    role: 'Administrator',
    status: 'Active',
    totalVotes: 0,
    userVotes: {},
    options: [
      { id: 'opt-a', text: 'Option A', votes: 0 },
      { id: 'opt-b', text: 'Option B', votes: 0 },
      { id: 'opt-c', text: 'Option C', votes: 0 },
    ],
  };
}

function pickOptionId(index) {
  const options = ['opt-a', 'opt-b', 'opt-c'];
  return options[index % options.length];
}

function verifyPollMath(poll) {
  const options = poll.options || [];
  const sum = options.reduce((s, o) => s + Number(o.votes || 0), 0);
  const total = Number(poll.totalVotes || 0);
  if (sum !== total) {
    return { ok: false, reason: `totalVotes mismatch: sum=${sum} totalVotes=${total}` };
  }

  const userVotes = poll.userVotes || {};
  for (const [username, optionId] of Object.entries(userVotes)) {
    const opt = options.find((o) => o.id === optionId);
    if (!opt) {
      return { ok: false, reason: `userVotes.${username} points to missing option ${optionId}` };
    }
    if (Number(opt.votes || 0) <= 0) {
      return { ok: false, reason: `userVotes.${username} on ${optionId} but option votes=${opt.votes}` };
    }
    void username;
  }

  return { ok: true };
}

async function cleanupBulkPolls() {
  const polls = await listPolls();
  const bulk = polls.filter(isBulkPoll);
  console.log(`Found ${bulk.length} BulkTest poll(s) to delete on ${API}`);

  let deleted = 0;
  let failed = 0;
  for (const poll of bulk) {
    const { status } = await req(`${API}/polls_proxy.php?id=${encodeURIComponent(poll.id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    if (status >= 200 && status < 400) deleted += 1;
    else {
      failed += 1;
      console.error(`  FAIL delete ${poll.id}: HTTP ${status}`);
    }
    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }

  const remaining = (await listPolls()).filter(isBulkPoll).length;
  console.log(JSON.stringify({ deleted, failed, remaining }, null, 2));
  if (failed > 0 || remaining > 0) process.exit(1);
}

async function main() {
  if (CLEANUP_ONLY) {
    await cleanupBulkPolls();
    console.log('\nBulkTest cleanup PASSED');
    return;
  }

  const report = {
    api: API,
    runId: RUN_ID,
    requested: COUNT,
    created: 0,
    createFailed: 0,
    votesApplied: 0,
    voteFailed: 0,
    verified: { countOk: false, mathOk: 0, mathFail: 0, closedRejectOk: false },
    errors: [],
  };

  console.log(`Creating ${COUNT} BulkTest polls on ${API} ...`);
  const createdIds = [];

  for (let n = 1; n <= COUNT; n++) {
    const poll = pollSpec(n);
    const { status, json } = await req(`${API}/polls_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(poll),
    });

    if (status >= 200 && status < 400) {
      report.created += 1;
      createdIds.push(poll.id);
      if (n % 50 === 0 || n === COUNT) console.log(`  created ${n}/${COUNT}`);
    }
    else {
      report.createFailed += 1;
      report.errors.push(`create ${poll.id}: HTTP ${status} ${json?.error || ''}`);
    }
    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }

  console.log(`\nSimulating votes on ${createdIds.length} poll(s) with up to ${VOTERS} voters ...`);

  for (let i = 0; i < createdIds.length; i++) {
    const pollId = createdIds[i];
    const voterCount = Math.min(VOTERS, 5 + (i % 16));
    for (let v = 1; v <= voterCount; v++) {
      const username = voterName(v);
      const optionId = pickOptionId(v + i);
      const { status, json } = await req(`${API}/polls_proxy.php`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pollId, optionId, username }),
      });
      if (status >= 200 && status < 400) report.votesApplied += 1;
      else {
        report.voteFailed += 1;
        if (report.errors.length < 20) {
          report.errors.push(`vote ${pollId} ${username}: HTTP ${status} ${json?.error || ''}`);
        }
      }
      if (DELAY_MS > 0) await sleep(DELAY_MS);
    }
    if ((i + 1) % 50 === 0 || i + 1 === createdIds.length) {
      console.log(`  voted on ${i + 1}/${createdIds.length} polls`);
    }
  }

  console.log('\nVerifying persisted polls ...');
  const allPolls = await listPolls();
  const bulkPolls = allPolls.filter(isBulkPoll);
  report.verified.countOk = bulkPolls.length >= report.created;
  if (!report.verified.countOk) {
    report.errors.push(`expected >= ${report.created} BulkTest polls, found ${bulkPolls.length}`);
  }

  const sample = bulkPolls.slice(0, SAMPLE_SIZE);
  for (const poll of sample) {
    const check = verifyPollMath(poll);
    if (check.ok) report.verified.mathOk += 1;
    else {
      report.verified.mathFail += 1;
      if (report.errors.length < 20) report.errors.push(`${poll.id}: ${check.reason}`);
    }
  }

  // Closed poll must reject votes.
  if (createdIds.length > 0) {
    const closedId = createdIds[0];
    await req(`${API}/polls_proxy.php`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: closedId, status: 'Closed' }),
    });
    const reject = await req(`${API}/polls_proxy.php`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: closedId, optionId: 'opt-a', username: voterName(1) }),
    });
    report.verified.closedRejectOk = reject.status === 400;
    if (!report.verified.closedRejectOk) {
      report.errors.push(`closed poll vote expected 400, got ${reject.status}`);
    }
  }

  console.log(JSON.stringify(report, null, 2));

  const failed =
    report.createFailed > 0 ||
    report.voteFailed > 0 ||
    !report.verified.countOk ||
    report.verified.mathFail > 0 ||
    !report.verified.closedRejectOk;

  if (failed) {
    console.error('\nBulk polls test FAILED');
    process.exit(1);
  }

  console.log('\nBulk polls test PASSED');
  console.log(`BulkTest polls kept in DB (category=${CATEGORY}). Cleanup: node scripts/bulk-polls-test.mjs --cleanup`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
