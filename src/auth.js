import crypto from 'node:crypto';

// ---- Password hashing (scrypt) -------------------------------------------------
// Stored as: scrypt$N$r$p$<salt b64>$<hash b64>
const SCRYPT = { N: 1 << 15, r: 8, p: 1, keylen: 64 };
const MAXMEM = 128 * SCRYPT.N * SCRYPT.r * 2;

function scrypt(password, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password.normalize('NFKC'), salt, keylen, { N, r, p, maxmem: MAXMEM }, (err, key) =>
      err ? reject(err) : resolve(key)));
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), { N: +N, r: +r, p: +p, keylen: expected.length });
  return crypto.timingSafeEqual(key, expected);
}

// A fixed hash to verify against when no account exists, so a login attempt
// takes the same time whether or not the account has been created.
let dummyHash;
export async function dummyVerify(password) {
  dummyHash ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(password, dummyHash);
  return false;
}

// ---- Account --------------------------------------------------------------------
export function getAccount(db) {
  return db.prepare('SELECT name, password_hash FROM account WHERE id = 1').get();
}

/** Sets name and password, and ends every session (logs out every device). */
export async function setAccount(db, name, password) {
  const hash = await hashPassword(password);
  db.transaction(() => {
    db.prepare(`INSERT INTO account (id, name, password_hash, updated_at) VALUES (1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash, updated_at = excluded.updated_at`)
      .run(name, hash, Date.now());
    db.prepare('DELETE FROM sessions').run();
  })();
}

// ---- Sessions -------------------------------------------------------------------
export const SESSION_COOKIE = 'sd_session';
export const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(db, now = Date.now()) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), now, now + SESSION_TTL_MS);
  return token;
}

export function checkSession(db, token, now = Date.now()) {
  if (!token || token.length > 100) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(sha256(token));
  if (!row) return false;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    return false;
  }
  return true;
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function pruneSessions(db, now = Date.now()) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
}

// ---- Cookies --------------------------------------------------------------------
export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** HTTPS directly (TLS socket) or behind a proxy that says so. */
export function isHttps(req) {
  if (req.socket.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function sessionCookie(req, token) {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_TTL_MS / 1000}`];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookie(req) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

// ---- Client address and login lockout -------------------------------------------
export function clientAddress(req, trustProxy = process.env.TRUST_PROXY === '1') {
  if (trustProxy) {
    // The proxy (Caddy) appends the address it saw, so the last entry is the one it vouches for.
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return req.socket.remoteAddress || 'unknown';
}

export const MAX_FAILURES = 5;
export const LOCK_MS = 5 * 60 * 1000;
export const FAILURE_MEMORY_MS = 15 * 60 * 1000;

export class LoginLimiter {
  constructor() { this.byAddress = new Map(); }

  /** Milliseconds until this address may try again (0 = not locked). */
  lockedFor(addr, now = Date.now()) {
    const e = this.byAddress.get(addr);
    if (!e || !e.lockedUntil) return 0;
    if (e.lockedUntil <= now) { this.byAddress.delete(addr); return 0; }
    return e.lockedUntil - now;
  }

  fail(addr, now = Date.now()) {
    let e = this.byAddress.get(addr);
    // Wrong tries are forgotten after a quiet spell, so five typos over a month don't lock you out.
    if (!e || now - e.lastFailure > FAILURE_MEMORY_MS) e = { failures: 0, lockedUntil: 0, lastFailure: now };
    e.failures += 1;
    e.lastFailure = now;
    if (e.failures >= MAX_FAILURES) { e.lockedUntil = now + LOCK_MS; e.failures = 0; }
    this.byAddress.set(addr, e);
  }

  succeed(addr) { this.byAddress.delete(addr); }

  prune(now = Date.now()) {
    for (const [addr, e] of this.byAddress) {
      if (e.lockedUntil > now) continue;
      if (e.lockedUntil || now - e.lastFailure > FAILURE_MEMORY_MS) this.byAddress.delete(addr);
    }
  }
}
