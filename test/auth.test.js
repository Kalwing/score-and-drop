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
  method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify({ status: 'progress', hours: '2.5', ...extra }),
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
  const noHeader = await fetch(`${base}/api/weeks/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
  assert.equal(noHeader.status, 403);
  const crossSite = await fetch(`${base}/api/weeks/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', Cookie: cookie, Origin: 'https://evil.example' }, body: '{}' });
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
  assert.equal((await fetch(`${base}/media/${file}`)).status, 401); // the audio is private too
  const part = await fetch(`${base}/media/${file}`, { headers: { Range: 'bytes=100-199', Cookie: cookie } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const page = await (await fetch(`${base}/weeks/1`, { headers: { Cookie: cookie } })).text();
  assert.match(page, /Drum copy/);
  const refused = await fetch(`${base}/api/weeks/1/demos`, { method: 'POST', headers: { 'Content-Type': 'text/html', 'X-SD-Request': '1', Cookie: cookie }, body: '<script>' });
  assert.equal(refused.status, 415);
});

const owner = async () => cookieOf(await login(base, { name: 'T. Dargent', password: 'a brand new password' })); // set by the set-password test
const call = (cookie, method, path, body) => fetch(`${base}${path}`, {
  method, headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body),
});

test('the whole site is private: visitors get the login page, crawlers are turned away', async () => {
  for (const path of ['/', '/weeks', '/weeks/1', '/demos', '/guide', '/references']) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 401, path);
    const html = await res.text();
    assert.match(html, /data-login-form/, path);
    assert.doesNotMatch(html, /Copy an Apashe drop by ear/, path);
  }
  assert.equal((await fetch(`${base}/api/weeks/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-SD-Request': '1' }, body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/static/app.css`)).status, 200); // the login page needs its styles
  assert.match((await fetch(`${base}/login`)).headers.get('x-robots-tag'), /noindex/);
  const cookie = await owner();
  for (const path of ['/', '/weeks', '/weeks/1', '/weeks/A', '/demos', '/guide', '/references']) {
    assert.equal((await fetch(`${base}${path}`, { headers: { Cookie: cookie } })).status, 200, path);
  }
  const loggedIn = await fetch(`${base}/login?next=/guide`, { headers: { Cookie: cookie }, redirect: 'manual' });
  assert.equal(loggedIn.status, 303);
  assert.equal(loggedIn.headers.get('location'), '/guide');
  const offsite = await fetch(`${base}/login?next=//evil.example`, { headers: { Cookie: cookie }, redirect: 'manual' });
  assert.equal(offsite.headers.get('location'), '/');
});

test('the week page logs the week but cannot change the plan', async () => {
  const cookie = await owner();
  const before = app.db.prepare("SELECT title, brief, why, searches FROM weeks WHERE id = '1'").get();
  const res = await putWeek(cookie, { title: 'Changed', brief: 'Changed', why: 'Changed', searches: 'search: changed', notes: 'First session done.' });
  assert.equal(res.status, 200);
  const after = app.db.prepare("SELECT title, brief, why, searches, notes, status FROM weeks WHERE id = '1'").get();
  assert.deepEqual({ title: after.title, brief: after.brief, why: after.why, searches: after.searches }, before);
  assert.equal(after.notes, 'First session done.');
  // A partial save leaves the other fields alone.
  assert.equal((await putWeek(cookie, { notes: 'Second line.', status: undefined, hours: undefined })).status, 200);
  assert.equal((await call(cookie, 'PATCH', '/api/weeks/1', { status: 'done' })).status, 200);
  const later = app.db.prepare("SELECT notes, status, hours FROM weeks WHERE id = '1'").get();
  assert.deepEqual(later, { notes: 'Second line.', status: 'done', hours: 2.5 });

  const [first, second] = app.db.prepare("SELECT id, text FROM steps WHERE week_id = '1' ORDER BY position").all();
  assert.equal((await call(cookie, 'PUT', `/api/steps/${first.id}`, { state: 'done', text: 'Changed' })).status, 200);
  assert.equal((await call(cookie, 'PUT', `/api/steps/${second.id}`, { state: 'later' })).status, 200);
  assert.equal((await call(cookie, 'PUT', '/api/steps/999999', { state: 'done' })).status, 404);
  const steps = app.db.prepare('SELECT text, state FROM steps WHERE id IN (?, ?) ORDER BY position').all(first.id, second.id);
  assert.deepEqual(steps, [{ text: first.text, state: 'done' }, { text: second.text, state: 'later' }]);

  for (const path of ['/api/references', '/api/settings']) assert.equal((await call(cookie, 'PUT', path, {})).status, 404, path);
  const old = await fetch(`${base}/edit/weeks/3`, { headers: { Cookie: cookie }, redirect: 'manual' });
  assert.equal(old.headers.get('location'), '/weeks/3');
});

test('the practice timer adds each session to its week', async () => {
  const cookie = await owner();
  app.db.prepare("UPDATE weeks SET hours = 1 WHERE id = '3'").run();
  const started = await (await call(cookie, 'POST', '/api/timer/start', { week: '3' })).json();
  assert.equal(started.timer.week_id, '3');
  assert.match(await (await fetch(`${base}/demos`, { headers: { Cookie: cookie } })).text(), /data-started="\d+" data-week="3"/); // shown in the header everywhere
  // Pretend it started 90 minutes ago.
  app.db.prepare('UPDATE practice SET started_at = ? WHERE ended_at IS NULL').run(Date.now() - 90 * 60000);
  const { stopped } = await (await call(cookie, 'POST', '/api/timer/stop', {})).json();
  assert.equal(stopped.week_id, '3');
  assert.ok(Math.abs(stopped.added - 1.5) < 0.02);
  assert.ok(Math.abs(app.db.prepare("SELECT hours FROM weeks WHERE id = '3'").get().hours - 2.5) < 0.02);

  // Starting a second session closes the first; a forgotten timer can be corrected or discarded.
  await call(cookie, 'POST', '/api/timer/start', { week: '3' });
  const switched = await (await call(cookie, 'POST', '/api/timer/start', { week: '4' })).json();
  assert.equal(switched.stopped.week_id, '3');
  app.db.prepare('UPDATE practice SET started_at = ? WHERE ended_at IS NULL').run(Date.now() - 14 * 3600000);
  const corrected = (await (await call(cookie, 'POST', '/api/timer/stop', { hours: 2 })).json()).stopped;
  assert.equal(corrected.added, 2);
  await call(cookie, 'POST', '/api/timer/start', { week: '4' });
  const discarded = (await (await call(cookie, 'POST', '/api/timer/stop', { discard: true })).json()).stopped;
  assert.equal(discarded.added, 0);
  assert.equal(app.db.prepare("SELECT COUNT(*) c FROM practice WHERE ended_at IS NULL").get().c, 0);
  assert.equal((await call(cookie, 'POST', '/api/timer/start', { week: 'nope' })).status, 404);
});

test('reference tracks are uploaded beside the demos, and stay off the demos page', async () => {
  const cookie = await owner();
  const meta = encodeURIComponent(JSON.stringify({ kind: 'reference', title: 'Apashe - Reference' }));
  const up = await fetch(`${base}/api/weeks/2/demos?meta=${meta}`, {
    method: 'POST', headers: { 'Content-Type': 'audio/mpeg', 'X-SD-Request': '1', Cookie: cookie }, body: Buffer.alloc(2048, 3),
  });
  assert.equal(up.status, 201);
  const row = app.db.prepare('SELECT kind, version FROM demos WHERE id = ?').get((await up.json()).id);
  assert.deepEqual(row, { kind: 'reference', version: 'ref' });
  const week = await (await fetch(`${base}/weeks/2`, { headers: { Cookie: cookie } })).text();
  assert.match(week, /Apashe - Reference/);
  assert.match(week, /tag--kind">Ref</);
  // With a demo beside it, the reference becomes a REF tab in the same player.
  await fetch(`${base}/api/weeks/2/demos`, { method: 'POST', headers: { 'Content-Type': 'audio/mpeg', 'X-SD-Request': '1', Cookie: cookie }, body: Buffer.alloc(2048, 4) });
  assert.match(await (await fetch(`${base}/weeks/2`, { headers: { Cookie: cookie } })).text(), /REF<span>Apashe - Reference/);
  const demos = await (await fetch(`${base}/demos`, { headers: { Cookie: cookie } })).text();
  assert.doesNotMatch(demos, /Apashe - Reference/);
});
