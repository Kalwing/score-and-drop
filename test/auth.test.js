import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-test-'));
process.env.DATA_DIR = tmp;
const { openDb } = await import('../src/db.js');
const auth = await import('../src/auth.js');
const { createApp } = await import('../src/server.js');

const NAME = 'Thomas Dargent';
const PASSWORD = 'correct horse battery';
let server, base, app, proxied, proxiedBase;

before(async () => {
  app = createApp({ db: openDb(), trustProxy: false }); // the same on-disk database the set-password script uses
  await auth.setAccount(app.db, NAME, PASSWORD);
  server = http.createServer(app.handle).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  proxied = createApp({ db: app.db, trustProxy: true });
  const s2 = http.createServer(proxied.handle).listen(0);
  proxiedBase = `http://127.0.0.1:${s2.address().port}`;
  proxied.server = s2;
});
after(() => { server.close(); proxied.server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const login = (b = base, { name = NAME, password = PASSWORD, headers = {} } = {}) => fetch(`${b}/api/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', ...headers }, body: JSON.stringify({ name, password }),
});
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
const putWeek = (cookie, extra = {}) => fetch(`${base}/api/weeks/1`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify({ title: 'Copy an Apashe drop by ear', status: 'progress', hours: '2.5', steps: [{ text: 'One', state: 'done' }], ...extra }),
});

test('passwords are stored as scrypt hashes, never in clear', () => {
  const row = app.db.prepare('SELECT password_hash FROM account').get();
  assert.match(row.password_hash, /^scrypt\$32768\$8\$1\$/);
  assert.ok(!row.password_hash.includes(PASSWORD));
});

test('login sets an HttpOnly, SameSite=Lax cookie valid 180 days, without Secure over plain HTTP', async () => {
  const res = await login();
  assert.equal(res.status, 200);
  const c = res.headers.get('set-cookie');
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Max-Age=15552000/);
  assert.doesNotMatch(c, /Secure/);
});

test('Secure is added behind an HTTPS proxy (X-Forwarded-Proto)', async () => {
  const res = await login(base, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.match(res.headers.get('set-cookie'), /; Secure/);
});

test('session tokens are stored hashed', async () => {
  const token = cookieOf(await login()).split('=')[1];
  const rows = app.db.prepare('SELECT token_hash FROM sessions').all().map((r) => r.token_hash);
  assert.ok(!rows.includes(token));
  assert.ok(auth.checkSession(app.db, token));
});

test('editing needs a session and the request header', async () => {
  const cookie = cookieOf(await login());
  assert.equal((await putWeek(null)).status, 401);
  const noHeader = await fetch(`${base}/api/weeks/1`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
  assert.equal(noHeader.status, 403);
  const crossSite = await fetch(`${base}/api/weeks/1`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', Cookie: cookie, Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(crossSite.status, 403);
  assert.equal((await putWeek(cookie)).status, 200);
  assert.equal(app.db.prepare("SELECT hours FROM weeks WHERE id = '1'").get().hours, 2.5);
});

test('sessions expire after 180 days', () => {
  const now = Date.now();
  const token = auth.createSession(app.db, now);
  assert.ok(auth.checkSession(app.db, token, now + auth.SESSION_TTL_MS - 1000));
  assert.ok(!auth.checkSession(app.db, token, now + auth.SESSION_TTL_MS + 1));
});

test('5 wrong tries lock the address for 5 minutes, even with the right password', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login(base, { password: 'wrong password!' })).status, 401);
  const locked = await login();
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 290);
  // Time passes: the lock lifts after 5 minutes.
  assert.ok(app.limiter.lockedFor('::ffff:127.0.0.1') > 0 || app.limiter.lockedFor('127.0.0.1') > 0);
  const addr = app.limiter.lockedFor('::ffff:127.0.0.1') ? '::ffff:127.0.0.1' : '127.0.0.1';
  assert.equal(app.limiter.lockedFor(addr, Date.now() + auth.LOCK_MS + 1), 0);
  app.limiter.succeed(addr);
  assert.equal((await login()).status, 200);
});

test('with TRUST_PROXY=1 the lockout follows the client address from X-Forwarded-For', async () => {
  for (let i = 0; i < 5; i++) await login(proxiedBase, { password: 'nope nope nope', headers: { 'X-Forwarded-For': '203.0.113.9' } });
  assert.equal((await login(proxiedBase, { headers: { 'X-Forwarded-For': '203.0.113.9' } })).status, 429);
  // Another client behind the same proxy is unaffected.
  assert.equal((await login(proxiedBase, { headers: { 'X-Forwarded-For': '198.51.100.4' } })).status, 200);
  // Without TRUST_PROXY the header is ignored, so it cannot be used to dodge the lock.
  assert.equal(auth.clientAddress({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '10.0.0.1' } }, false), '10.0.0.1');
});

test('wrong tries are forgotten after 15 quiet minutes', () => {
  const l = new auth.LoginLimiter(); const t = 1_000_000;
  for (let i = 0; i < 4; i++) l.fail('a', t);
  l.fail('a', t + auth.FAILURE_MEMORY_MS + 1);
  assert.equal(l.lockedFor('a', t + auth.FAILURE_MEMORY_MS + 2), 0);
});

test('set-password changes the account and logs out every device', async () => {
  const cookie = cookieOf(await login());
  assert.equal((await putWeek(cookie)).status, 200);
  const out = execFileSync(process.execPath, ['scripts/set-password.js', '--name', 'T. Dargent'], {
    input: 'a brand new password\n', env: { ...process.env, DATA_DIR: tmp }, encoding: 'utf8',
  });
  assert.match(out, /All sessions have been ended/);
  assert.equal((await putWeek(cookie)).status, 401);
  assert.equal((await login()).status, 401);
  assert.equal((await login(base, { name: 't. dargent', password: 'a brand new password' })).status, 200);
});

test('set-password refuses a short password', () => {
  assert.throws(() => execFileSync(process.execPath, ['scripts/set-password.js', '--name', 'X'], {
    input: 'short\n', env: { ...process.env, DATA_DIR: tmp }, stdio: 'pipe',
  }));
});

test('audio uploads are stored and stream with byte ranges', async () => {
  const cookie = cookieOf(await login(base, { name: 'T. Dargent', password: 'a brand new password' }));
  const bytes = Buffer.alloc(4096, 7);
  const up = await fetch(`${base}/api/weeks/1/demos?meta=${encodeURIComponent(JSON.stringify({ title: 'Drum copy', version: 'v1', duration: 13, peaks: [0.2, 0.9] }))}`, {
    method: 'POST', headers: { 'Content-Type': 'audio/mpeg', 'X-SD-Request': '1', Cookie: cookie }, body: bytes,
  });
  assert.equal(up.status, 201);
  const { file } = app.db.prepare('SELECT file FROM demos WHERE id = ?').get((await up.json()).id);
  const part = await fetch(`${base}/media/${file}`, { headers: { Range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const page = await (await fetch(`${base}/weeks/1`)).text();
  assert.match(page, /Drum copy/);
  const refused = await fetch(`${base}/api/weeks/1/demos`, { method: 'POST', headers: { 'Content-Type': 'text/html', 'X-SD-Request': '1', Cookie: cookie }, body: '<script>' });
  assert.equal(refused.status, 415);
});
