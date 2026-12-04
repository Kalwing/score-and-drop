import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { openDb, MEDIA_DIR } from './db.js';
import * as auth from './auth.js';
import * as views from './views.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC_DIR = path.join(ROOT, 'public', 'static');
const MAX_JSON = 1024 * 1024;
const MAX_AUDIO = 200 * 1024 * 1024;
const AUDIO_TYPES = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
};
const EXT_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2' };

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com", "img-src 'self' data:", "media-src 'self'", "connect-src 'self'",
  "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join('; ');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createApp({ db = openDb(), trustProxy = process.env.TRUST_PROXY === '1' } = {}) {
  const limiter = new auth.LoginLimiter();
  const q = {
    settings: () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])),
    months: () => db.prepare('SELECT * FROM months ORDER BY n').all(),
    weeks: () => db.prepare('SELECT * FROM weeks ORDER BY position').all(),
    week: (id) => db.prepare('SELECT * FROM weeks WHERE id = ?').get(id),
    steps: (id) => db.prepare('SELECT * FROM steps WHERE week_id = ? ORDER BY position').all(id),
    demos: (id) => db.prepare('SELECT * FROM demos WHERE week_id = ? ORDER BY created_at, id').all(id),
    sessions: (id) => db.prepare('SELECT * FROM practice WHERE week_id = ? AND ended_at IS NOT NULL ORDER BY started_at DESC').all(id),
    timer: () => db.prepare('SELECT p.week_id, p.started_at, w.title FROM practice p JOIN weeks w ON w.id = p.week_id WHERE p.ended_at IS NULL').get(),
    refs: () => db.prepare('SELECT * FROM refs ORDER BY position').all(),
  };
  const currentWeek = (weeks) => weeks.find((w) => w.status === 'progress') || weeks.find((w) => w.status !== 'done') || weeks[weeks.length - 1];

  // ---- helpers -------------------------------------------------------------------------
  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow', ...headers });
    res.end(body);
  }
  const html = (res, body, status = 200, headers = {}) => send(res, status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  const json = (res, data, status = 200, headers = {}) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });

  async function readJson(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Expected JSON.');
    let size = 0; const chunks = [];
    for await (const c of req) { size += c.length; if (size > MAX_JSON) throw new HttpError(413, 'Too large.'); chunks.push(c); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Malformed JSON.'); }
  }

  const sessionToken = (req) => auth.parseCookies(req.headers.cookie)[auth.SESSION_COOKIE];
  const isAuthed = (req) => auth.checkSession(db, sessionToken(req));

  /** Mutations: a logged-in session, our own header (forces a CORS preflight cross-site) and a same-site Origin. */
  function guardMutation(req) {
    if (req.headers['x-sd-request'] !== '1') throw new HttpError(403, 'Missing request header.');
    const origin = req.headers.origin;
    if (origin) {
      const host = req.headers['x-forwarded-host'] && trustProxy ? req.headers['x-forwarded-host'] : req.headers.host;
      let ok = false;
      try { ok = new URL(origin).host === host; } catch { /* ok stays false */ }
      if (!ok) throw new HttpError(403, 'Cross-site request refused.');
    }
    if (!isAuthed(req)) throw new HttpError(401, 'Your session has ended.');
  }

  const str = (v, max = 5000) => String(v ?? '').slice(0, max);
  const numOrNull = (v, { min = 0, max = 100000, int = false } = {}) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, 'A number is out of range.');
    return int ? Math.round(n) : n;
  };

  // ---- pages ---------------------------------------------------------------------------
  // The whole site is private: handle() lets these through without a session, and nothing else.
  const PUBLIC = [/^\/login$/, /^\/api\/(login|logout|session)$/, /^\/static\//, /^\/robots\.txt$/];
  const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/login') ? n : '/');
  function pageData() { return { settings: q.settings(), authed: true, timer: q.timer() }; }

  /** Stops the running practice session, if any, and adds its time to its week. */
  function stopTimer({ hours: override, discard = false } = {}) {
    const run = db.prepare('SELECT * FROM practice WHERE ended_at IS NULL').get();
    if (!run) return null;
    const now = Date.now();
    const hours = override != null ? override : Math.round(((now - run.started_at) / 3600000) * 100) / 100;
    const keep = !discard && hours > 0; // a session under a minute is not worth a line in the log
    db.transaction(() => {
      if (!keep) db.prepare('DELETE FROM practice WHERE id = ?').run(run.id);
      else {
        db.prepare('UPDATE practice SET ended_at = ? WHERE id = ?').run(override != null ? run.started_at + Math.round(override * 3600000) : now, run.id);
        db.prepare('UPDATE weeks SET hours = ROUND(COALESCE(hours, 0) + ?, 2), updated_at = ? WHERE id = ?').run(hours, now, run.week_id);
      }
    })();
    return { week_id: run.week_id, added: keep ? hours : 0, discarded: discard, hours: q.week(run.week_id).hours };
  }

  const routes = [
    ['GET', /^\/$/, (req, res) => {
      const base = pageData(); const weeks = q.weeks(); const current = currentWeek(weeks);
      const allDemos = db.prepare("SELECT d.* FROM demos d JOIN weeks w ON w.id = d.week_id WHERE d.kind = 'demo' ORDER BY d.created_at, d.id").all();
      const hours = db.prepare('SELECT COALESCE(SUM(hours), 0) h FROM weeks').get().h;
      html(res, views.homePage({ ...base, months: q.months(), weeks, current, steps: q.steps(current.id), demos: allDemos, refs: q.refs(), hours }));
    }],
    ['GET', /^\/weeks\/?$/, (req, res) => {
      const weeks = q.weeks();
      html(res, views.journalPage({ ...pageData(), months: q.months(), weeks, current: currentWeek(weeks) }));
    }],
    ['GET', /^\/weeks\/([A-Za-z0-9]+)$/, (req, res, [id]) => {
      const week = q.week(id); if (!week) throw new HttpError(404);
      const weeks = q.weeks(); const i = weeks.findIndex((w) => w.id === id);
      html(res, views.weekPage({ ...pageData(), week, month: q.months().find((m) => m.n === week.month), prev: weeks[i - 1], next: weeks[i + 1],
        steps: q.steps(id), demos: q.demos(id), sessions: q.sessions(id), monthWeeks: weeks.filter((w) => w.month === week.month) }));
    }],
    ['GET', /^\/demos\/?$/, (req, res) => {
      const groups = q.weeks().map((week) => ({ week, demos: q.demos(week.id).filter((d) => d.kind === 'demo') })).filter((g) => g.demos.length).reverse();
      html(res, views.demosPage({ ...pageData(), groups }));
    }],
    ['GET', /^\/guide\/?$/, (req, res) => html(res, views.guidePage({ ...pageData(), months: q.months(), gear: q.refs().filter((r) => r.kind === 'Gear') }))],
    ['GET', /^\/references\/?$/, (req, res) => html(res, views.referencesPage({ ...pageData(), refs: q.refs() }))],
    ['GET', /^\/login$/, (req, res) => {
      const next = safeNext(new URL(req.url, 'http://x').searchParams.get('next'));
      if (isAuthed(req)) return send(res, 303, '', { Location: next });
      html(res, views.loginPage({ settings: q.settings(), next }));
    }],
    // The old editor pages now live on the week pages themselves.
    ['GET', /^\/edit(?:\/weeks\/([A-Za-z0-9]+))?(?:\/.*)?$/, (req, res, [id]) => send(res, 301, '', { Location: id ? `/weeks/${encodeURIComponent(id)}` : '/weeks' })],
    ['GET', /^\/robots\.txt$/, (req, res) => send(res, 200, 'User-agent: *\nDisallow: /\n', { 'Content-Type': 'text/plain; charset=utf-8' })],

    // ---- auth API ------------------------------------------------------------------------
    ['POST', /^\/api\/login$/, async (req, res) => {
      if (req.headers['x-sd-request'] !== '1') throw new HttpError(403, 'Missing request header.');
      const addr = auth.clientAddress(req, trustProxy);
      const wait = limiter.lockedFor(addr);
      if (wait) return json(res, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60000)} minute${wait > 60000 ? 's' : ''}.` }, 429, { 'Retry-After': String(Math.ceil(wait / 1000)) });
      const body = await readJson(req);
      const name = str(body.name, 200).trim(); const password = str(body.password, 1000);
      const account = auth.getAccount(db);
      const ok = account
        ? (await auth.verifyPassword(password, account.password_hash)) && name.toLowerCase() === account.name.toLowerCase()
        : await auth.dummyVerify(password);
      if (!ok) {
        limiter.fail(addr);
        return json(res, { error: account ? 'That name and password do not match.' : 'No account exists yet. Create it with npm run set-password on the server.' }, 401);
      }
      limiter.succeed(addr);
      json(res, { ok: true }, 200, { 'Set-Cookie': auth.sessionCookie(req, auth.createSession(db)) });
    }],
    ['POST', /^\/api\/logout$/, (req, res) => {
      if (req.headers['x-sd-request'] !== '1') throw new HttpError(403, 'Missing request header.');
      auth.endSession(db, sessionToken(req));
      json(res, { ok: true }, 200, { 'Set-Cookie': auth.clearCookie(req) });
    }],
    ['GET', /^\/api\/session$/, (req, res) => json(res, { authed: isAuthed(req) })],

    // ---- content API --------------------------------------------------------------------
    // The plan itself (titles, briefs, steps' wording, where to look) is fixed in src/seed.js.
    // The site only logs the week: status, hours, notes, each step's state, demos and reference tracks.
    ['PATCH', /^\/api\/weeks\/([A-Za-z0-9]+)$/, async (req, res, [id]) => {
      guardMutation(req);
      if (!q.week(id)) throw new HttpError(404);
      const b = await readJson(req);
      const set = {};
      if ('notes' in b) set.notes = str(b.notes, 20000);
      if ('status' in b) set.status = ['planned', 'progress', 'done'].includes(b.status) ? b.status : 'planned';
      if ('hours' in b) set.hours = numOrNull(b.hours, { max: 500 });
      const keys = Object.keys(set);
      if (keys.length) db.prepare(`UPDATE weeks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => set[k]), Date.now(), id);
      json(res, { ok: true, week: q.week(id) });
    }],
    ['PUT', /^\/api\/steps\/(\d+)$/, async (req, res, [id]) => {
      guardMutation(req);
      const b = await readJson(req);
      const state = ['done', 'later'].includes(b.state) ? b.state : 'todo';
      if (!db.prepare('UPDATE steps SET state = ? WHERE id = ?').run(state, Number(id)).changes) throw new HttpError(404);
      json(res, { ok: true, state });
    }],

    // ---- practice timer --------------------------------------------------------------------
    ['POST', /^\/api\/timer\/start$/, async (req, res) => {
      guardMutation(req);
      const b = await readJson(req);
      const week = q.week(str(b.week, 20)); if (!week) throw new HttpError(404, 'No such week.');
      const stopped = stopTimer(); // one session at a time: starting another closes the first
      db.prepare('INSERT INTO practice (week_id, started_at) VALUES (?, ?)').run(week.id, Date.now());
      json(res, { ok: true, timer: q.timer(), stopped });
    }],
    ['POST', /^\/api\/timer\/stop$/, async (req, res) => {
      guardMutation(req);
      const b = await readJson(req);
      const stopped = stopTimer({ hours: 'hours' in b ? numOrNull(b.hours, { max: 24 }) : null, discard: b.discard === true });
      json(res, { ok: true, stopped });
    }],

    // ---- audio: your demos, and the reference tracks you compare them with -----------------
    ['POST', /^\/api\/weeks\/([A-Za-z0-9]+)\/demos$/, async (req, res, [id]) => {
      guardMutation(req);
      const week = q.week(id); if (!week) throw new HttpError(404);
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = AUDIO_TYPES[mime]; if (!ext) throw new HttpError(415, 'That is not an audio format this site accepts.');
      if (Number(req.headers['content-length'] || 0) > MAX_AUDIO) throw new HttpError(413, 'The file exceeds 200 MB.');
      const params = new URL(req.url, 'http://x').searchParams;
      let meta = {}; try { meta = JSON.parse(params.get('meta') || '{}'); } catch { /* defaults */ }
      const kind = meta.kind === 'reference' ? 'reference' : 'demo';
      const file = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
      const tmp = path.join(MEDIA_DIR, `.${file}.part`);
      let size = 0;
      try {
        await pipeline(req, async function* (src) {
          for await (const c of src) { size += c.length; if (size > MAX_AUDIO) throw new HttpError(413, 'The file exceeds 200 MB.'); yield c; }
        }, fs.createWriteStream(tmp));
        if (!size) throw new HttpError(400, 'The file is empty.');
        fs.renameSync(tmp, path.join(MEDIA_DIR, file));
      } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
      const peaks = Array.isArray(meta.peaks) ? meta.peaks.slice(0, 200).map((n) => Math.round(Math.max(0, Math.min(1, +n || 0)) * 1000) / 1000) : [];
      const count = db.prepare('SELECT COUNT(*) c FROM demos WHERE week_id = ? AND kind = ?').get(id, kind).c;
      const label = /^\d+$/.test(week.id) ? `W${week.id}` : `Buffer ${week.id}`;
      const title = str(meta.title, 200).trim() || (kind === 'demo' ? `${label} — ${week.title}` : 'Reference track');
      const version = str(meta.version, 20).trim() || (kind === 'demo' ? `v${count + 1}` : 'ref');
      const info = db.prepare('INSERT INTO demos (week_id, title, version, file, mime, duration, peaks, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, title, version, file, EXT_TYPES[ext], numOrNull(meta.duration, { max: 36000 }), JSON.stringify(peaks), Date.now(), kind);
      json(res, { ok: true, id: Number(info.lastInsertRowid) }, 201);
    }],
    ['PUT', /^\/api\/demos\/(\d+)$/, async (req, res, [id]) => {
      guardMutation(req);
      const b = await readJson(req);
      const r = db.prepare('UPDATE demos SET title = ?, version = ?, notes = ? WHERE id = ?')
        .run(str(b.title, 200).trim() || 'Untitled demo', str(b.version, 20).trim() || 'v1', str(b.notes, 1000), Number(id));
      if (!r.changes) throw new HttpError(404);
      json(res, { ok: true });
    }],
    ['DELETE', /^\/api\/demos\/(\d+)$/, (req, res, [id]) => {
      guardMutation(req);
      const d = db.prepare('SELECT file FROM demos WHERE id = ?').get(Number(id)); if (!d) throw new HttpError(404);
      db.prepare('DELETE FROM demos WHERE id = ?').run(Number(id));
      fs.rmSync(path.join(MEDIA_DIR, d.file), { force: true });
      json(res, { ok: true });
    }],

    // ---- files -----------------------------------------------------------------------------
    ['GET', /^\/media\/([a-f0-9]{24}\.[a-z0-9]{2,4})$/, (req, res, [name]) => serveFile(req, res, path.join(MEDIA_DIR, name), 'private, max-age=31536000, immutable')],
    ['GET', /^\/static\/([A-Za-z0-9._-]+)$/, (req, res, [name]) => serveFile(req, res, path.join(STATIC_DIR, name), 'public, max-age=3600')],
  ];

  /** Serves a file with Range support, so audio can seek. */
  function serveFile(req, res, file, cacheControl) {
    let stat;
    try { stat = fs.statSync(file); } catch { throw new HttpError(404); }
    if (!stat.isFile()) throw new HttpError(404);
    const type = EXT_TYPES[path.extname(file).slice(1)] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cacheControl, 'Last-Modified': stat.mtime.toUTCString() };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
      start = Math.max(0, start); end = Math.min(end, stat.size - 1);
      if (start > end) return send(res, 416, '', { 'Content-Range': `bytes */${stat.size}` });
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1, 'X-Content-Type-Options': 'nosniff' });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size, 'X-Content-Type-Options': 'nosniff' });
    return req.method === 'HEAD' ? res.end() : fs.createReadStream(file).pipe(res);
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://x');
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    try {
      if (!PUBLIC.some((re) => re.test(pathname)) && !isAuthed(req)) {
        if (pathname.startsWith('/api/')) throw new HttpError(401, 'Your session has ended.');
        if (method !== 'GET') throw new HttpError(401);
        return html(res, views.loginPage({ settings: q.settings(), next: safeNext(req.url) }), 401);
      }
      let pathMatched = false;
      for (const [m, re, fn] of routes) {
        const match = re.exec(pathname);
        if (!match) continue;
        pathMatched = true;
        if (m !== method) continue;
        return await fn(req, res, match.slice(1).map((s) => (s === undefined ? undefined : decodeURIComponent(s))));
      }
      throw new HttpError(pathMatched ? 405 : 404);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      if (res.headersSent) return res.destroy();
      if (pathname.startsWith('/api/')) return json(res, { error: err.message || 'Not found.' }, status);
      if (status === 404) return html(res, views.notFoundPage(isAuthed(req) ? pageData() : { settings: q.settings(), authed: false }), 404);
      return html(res, `<!doctype html><title>${status}</title><p>Something went wrong (${status}).</p>`, status);
    }
  }

  const timer = setInterval(() => { limiter.prune(); auth.pruneSessions(db); }, 10 * 60 * 1000);
  timer.unref();
  return { handle, db, limiter };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = http.createServer(app.handle);
  server.requestTimeout = 30 * 60 * 1000; // large uploads on slow connections
  server.listen(port, host, () => {
    console.log(`Score & Drop listening on http://${host}:${port}${process.env.TRUST_PROXY === '1' ? ' (trusting X-Forwarded-For)' : ''}`);
    if (!auth.getAccount(app.db)) console.log('No account yet. Create it with: npm run set-password');
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => { app.db.close(); process.exit(0); }));
}
