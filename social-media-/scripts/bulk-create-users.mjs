#!/usr/bin/env node
/**
 * Create 100 Engage users via signup_proxy and verify sample logins.
 *
 * Usage:
 *   node scripts/bulk-create-users.mjs
 *   NEXT_PUBLIC_API_URL=http://172.30.0.190:8890 node scripts/bulk-create-users.mjs
 */

const API = (process.env.NEXT_PUBLIC_API_URL || 'http://172.30.0.190:8890').replace(/\/+$/, '');
const PASS = '123456789';
const COUNT = Number(process.env.BULK_USER_COUNT || 100);
const DELAY_MS = Number(process.env.BULK_USER_DELAY_MS || 50);

function pad(n) {
  return String(n).padStart(3, '0');
}

function userSpec(i) {
  const suffix = pad(i);
  const name = `engage.user.${suffix}`;
  return {
    name,
    email: `${name}@example.com`,
    pass: PASS,
    display_name: `Engage User ${suffix}`,
    role: 'employee',
  };
}

async function req(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { res, status: res.status, json, text };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const created = [];
  const signupFailed = [];

  console.log(`Creating ${COUNT} users on ${API} ...`);

  for (let i = 1; i <= COUNT; i++) {
    const spec = userSpec(i);
    const { status, json } = await req(`${API}/signup_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(spec),
    });

    if (status === 200 && json?.uid) {
      created.push({ ...spec, uid: json.uid, uuid: json.uuid });
      if (i % 10 === 0 || i === COUNT) console.log(`  created ${i}/${COUNT}`);
    }
    else {
      signupFailed.push({ ...spec, status, error: json?.error || json?.message || 'unknown' });
      console.error(`  FAIL signup ${spec.name}: HTTP ${status} ${json?.error || json?.message || ''}`);
    }
    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }

  console.log(`\nSignup: ok=${created.length} failed=${signupFailed.length}`);

  const sampleIndices = [1, 2, 50, 99, 100].filter((n) => n <= COUNT);
  const loginFailed = [];

  console.log('\nVerifying sample logins via login_proxy ...');
  for (const i of sampleIndices) {
    const spec = userSpec(i);
    const byEmail = await req(`${API}/login_proxy.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: spec.email, pass: PASS }),
    });
    const emailOk = byEmail.status === 200 && byEmail.json?.current_user?.name === spec.name;
    console.log(`  ${spec.email} (email): ${emailOk ? 'PASS' : 'FAIL'} HTTP ${byEmail.status}`);
    if (!emailOk) loginFailed.push({ user: spec.name, mode: 'email', status: byEmail.status });

    if (i <= 2) {
      const byName = await req(`${API}/login_proxy.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: spec.name, pass: PASS }),
      });
      const nameOk = byName.status === 200 && byName.json?.current_user?.name === spec.name;
      console.log(`  ${spec.name} (username): ${nameOk ? 'PASS' : 'FAIL'} HTTP ${byName.status}`);
      if (!nameOk) loginFailed.push({ user: spec.name, mode: 'username', status: byName.status });
    }
  }

  if (signupFailed.length > 0 || loginFailed.length > 0) {
    console.error('\nBulk create/verify FAILED');
    process.exit(1);
  }

  console.log('\nBulk create/verify PASSED');
  console.log(`Credentials: engage.user.001@example.com … engage.user.${pad(COUNT)}@example.com / ${PASS}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
