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
    refs: () => db.prepare('SELECT * FROM refs ORDER BY position').all(),
  };
  const currentWeek = (weeks) => weeks.find((w) => w.status === 'progress') || weeks.find((w) => w.status !== 'done') || weeks[weeks.length - 1];

  // ---- helpers -------------------------------------------------------------------------
  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...headers });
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
  const url = (v) => { const s = str(v, 2000).trim(); if (s && !/^https?:\/\//i.test(s)) throw new HttpError(400, 'Links must start with http:// or https://.'); return s; };

  // ---- pages ---------------------------------------------------------------------------
  function pageData(req) { return { settings: q.settings(), authed: isAuthed(req) }; }

  const routes = [
    ['GET', /^\/$/, (req, res) => {
      const base = pageData(req); const weeks = q.weeks(); const current = currentWeek(weeks);
      const allDemos = db.prepare('SELECT d.* FROM demos d JOIN weeks w ON w.id = d.week_id ORDER BY d.created_at, d.id').all();
      const hours = db.prepare('SELECT COALESCE(SUM(hours), 0) h FROM weeks').get().h;
      html(res, views.homePage({ ...base, months: q.months(), weeks, current, steps: q.steps(current.id), demos: allDemos, refs: q.refs(), hours }));
    }],
    ['GET', /^\/weeks\/?$/, (req, res) => {
      const weeks = q.weeks();
      html(res, views.journalPage({ ...pageData(req), months: q.months(), weeks, current: currentWeek(weeks) }));
    }],
    ['GET', /^\/weeks\/([A-Za-z0-9]+)$/, (req, res, [id]) => {
      const week = q.week(id); if (!week) throw new HttpError(404);
      const weeks = q.weeks(); const i = weeks.findIndex((w) => w.id === id);
      html(res, views.weekPage({ ...pageData(req), week, month: q.months().find((m) => m.n === week.month), prev: weeks[i - 1], next: weeks[i + 1],
        steps: q.steps(id), demos: q.demos(id), monthWeeks: weeks.filter((w) => w.month === week.month) }));
    }],
    ['GET', /^\/demos\/?$/, (req, res) => {
      const groups = q.weeks().map((week) => ({ week, demos: q.demos(week.id) })).filter((g) => g.demos.length).reverse();
      html(res, views.demosPage({ ...pageData(req), groups }));
    }],
    ['GET', /^\/references\/?$/, (req, res) => html(res, views.referencesPage({ ...pageData(req), refs: q.refs() }))],
    ['GET', /^\/login$/, (req, res) => {
      const next = new URL(req.url, 'http://x').searchParams.get('next');
      html(res, views.loginPage({ settings: q.settings(), next: next && next.startsWith('/') && !next.startsWith('//') ? next : '/edit' }));
    }],

    // Editor pages: the login form stands in for them until you are logged in.
    ['GET', /^\/edit(\/.*)?$/, (req, res, [rest = '']) => {
      const settings = q.settings();
      if (!isAuthed(req)) return html(res, views.loginPage({ settings, next: req.url }), 401);
      let m;
      if (rest === '' || rest === '/') return html(res, views.editIndexPage({ settings, months: q.months(), weeks: q.weeks() }));
      if (rest === '/references') return html(res, views.editReferencesPage({ settings, refs: q.refs() }));
      if (rest === '/settings') return html(res, views.editSettingsPage({ settings, months: q.months() }));
      if ((m = rest.match(/^\/weeks\/([A-Za-z0-9]+)$/))) {
        const week = q.week(m[1]); if (!week) throw new HttpError(404);
        return html(res, views.editWeekPage({ settings, week, steps: q.steps(week.id), demos: q.demos(week.id) }));
      }
      throw new HttpError(404);
    }],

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
    ['PUT', /^\/api\/weeks\/([A-Za-z0-9]+)$/, async (req, res, [id]) => {
      guardMutation(req);
      if (!q.week(id)) throw new HttpError(404);
      const b = await readJson(req);
      const status = ['planned', 'progress', 'done'].includes(b.status) ? b.status : 'planned';
      const title = str(b.title, 200).trim(); if (!title) throw new HttpError(400, 'A week needs a title.');
      const searches = str(b.searches, 2000).split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 20);
      const steps = Array.isArray(b.steps) ? b.steps.slice(0, 50) : [];
      db.transaction(() => {
        db.prepare(`UPDATE weeks SET title=?, brief=?, why=?, listen_for=?, watch_out=?, notes=?, status=?, hours=?, bpm=?, song_key=?, bars=?,
          reference_title=?, reference_url=?, searches=?, updated_at=? WHERE id=?`).run(
          title, str(b.brief), str(b.why), str(b.listen_for), str(b.watch_out), str(b.notes, 20000), status,
          numOrNull(b.hours, { max: 500 }), numOrNull(b.bpm, { min: 20, max: 400, int: true }), str(b.song_key, 40),
          numOrNull(b.bars, { max: 10000, int: true }), str(b.reference_title, 200), url(b.reference_url), JSON.stringify(searches), Date.now(), id);
        db.prepare('DELETE FROM steps WHERE week_id = ?').run(id);
        const ins = db.prepare('INSERT INTO steps (week_id, position, text, kind, state) VALUES (?, ?, ?, ?, ?)');
        steps.map((s) => ({ text: str(s.text, 500).trim(), kind: s.kind === 'bonus' ? 'bonus' : 'core', state: ['done', 'later'].includes(s.state) ? s.state : 'todo' }))
          .filter((s) => s.text).forEach((s, i) => ins.run(id, i + 1, s.text, s.kind, s.state));
      })();
      json(res, { ok: true });
    }],
    ['PUT', /^\/api\/references$/, async (req, res) => {
      guardMutation(req);
      const b = await readJson(req);
      const rows = (Array.isArray(b.refs) ? b.refs : []).slice(0, 300)
        .map((r) => ({ title: str(r.title, 200).trim(), url: url(r.url), kind: str(r.kind, 40).trim() || 'Reference', weeks: str(r.weeks, 80), cost: str(r.cost, 40), description: str(r.description, 500) }))
        .filter((r) => r.title);
      db.transaction(() => {
        db.prepare('DELETE FROM refs').run();
        const ins = db.prepare('INSERT INTO refs (position, title, url, kind, weeks, cost, description) VALUES (?, ?, ?, ?, ?, ?, ?)');
        rows.forEach((r, i) => ins.run(i + 1, r.title, r.url, r.kind, r.weeks, r.cost, r.description));
      })();
      json(res, { ok: true });
    }],
    ['PUT', /^\/api\/settings$/, async (req, res) => {
      guardMutation(req);
      const b = await readJson(req);
      const siteTitle = str(b.site_title, 100).trim(); if (!siteTitle) throw new HttpError(400, 'The site needs a name.');
      db.transaction(() => {
        const set = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        set.run('site_title', siteTitle); set.run('tagline', str(b.tagline, 2000)); set.run('tempo', str(b.tempo, 10)); set.run('song_key', str(b.song_key, 40));
        const upd = db.prepare('UPDATE months SET title = ?, goal = ? WHERE n = ?');
        for (const m of Array.isArray(b.months) ? b.months : []) {
          const t = str(m.title, 200).trim(); if (t) upd.run(t, str(m.goal, 1000), Number(m.n));
        }
      })();
      json(res, { ok: true });
    }],
    ['POST', /^\/api\/weeks\/([A-Za-z0-9]+)\/demos$/, async (req, res, [id]) => {
      guardMutation(req);
      if (!q.week(id)) throw new HttpError(404);
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = AUDIO_TYPES[mime]; if (!ext) throw new HttpError(415, 'That is not an audio format this site accepts.');
      if (Number(req.headers['content-length'] || 0) > MAX_AUDIO) throw new HttpError(413, 'The file exceeds 200 MB.');
      const params = new URL(req.url, 'http://x').searchParams;
      let meta = {}; try { meta = JSON.parse(params.get('meta') || '{}'); } catch { /* defaults */ }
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
      const info = db.prepare('INSERT INTO demos (week_id, title, version, file, mime, duration, peaks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, str(meta.title, 200).trim() || 'Untitled demo', str(meta.version, 20).trim() || 'v1', file, EXT_TYPES[ext],
          numOrNull(meta.duration, { max: 36000 }), JSON.stringify(peaks), Date.now());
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
    ['GET', /^\/media\/([a-f0-9]{24}\.[a-z0-9]{2,4})$/, (req, res, [name]) => serveFile(req, res, path.join(MEDIA_DIR, name), 'public, max-age=31536000, immutable')],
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
      if (status === 404) return html(res, views.notFoundPage({ settings: q.settings(), authed: isAuthed(req) }), 404);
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
