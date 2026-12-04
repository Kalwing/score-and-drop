import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import * as seed from './seed.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS months (
  n INTEGER PRIMARY KEY, numeral TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS weeks (
  id TEXT PRIMARY KEY,
  month INTEGER NOT NULL REFERENCES months(n),
  position INTEGER NOT NULL UNIQUE,
  title TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  listen_for TEXT NOT NULL DEFAULT '',
  watch_out TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','progress','done')),
  hours REAL,
  bpm INTEGER,
  song_key TEXT NOT NULL DEFAULT '',
  bars INTEGER,
  reference_title TEXT NOT NULL DEFAULT '',
  reference_url TEXT NOT NULL DEFAULT '',
  searches TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS steps (
  id INTEGER PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'core' CHECK (kind IN ('core','bonus')),
  state TEXT NOT NULL DEFAULT 'todo' CHECK (state IN ('todo','done','later'))
);
CREATE TABLE IF NOT EXISTS demos (
  id INTEGER PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT 'v1',
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  duration REAL,
  peaks TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'demo' CHECK (kind IN ('demo','reference'))
);
CREATE TABLE IF NOT EXISTS practice (
  id INTEGER PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES weeks(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE TABLE IF NOT EXISTS refs (
  id INTEGER PRIMARY KEY,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'Reference',
  weeks TEXT NOT NULL DEFAULT '',
  cost TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS steps_week ON steps(week_id, position);
CREATE INDEX IF NOT EXISTS demos_week ON demos(week_id, created_at);
CREATE INDEX IF NOT EXISTS practice_week ON practice(week_id, started_at);
`;

export function openDb(file = path.join(DATA_DIR, 'score-and-drop.sqlite')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 3000');
  db.exec(SCHEMA);
  // Databases made before reference uploads existed.
  if (!db.prepare('PRAGMA table_info(demos)').all().some((c) => c.name === 'kind')) {
    db.exec("ALTER TABLE demos ADD COLUMN kind TEXT NOT NULL DEFAULT 'demo' CHECK (kind IN ('demo','reference'))");
  }
  if (!db.prepare('SELECT 1 FROM months LIMIT 1').get()) seedDb(db);
  return db;
}

function seedDb(db) {
  db.transaction(() => {
    const set = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(seed.settings)) set.run(k, v);
    const m = db.prepare('INSERT INTO months (n, numeral, title, goal) VALUES (?, ?, ?, ?)');
    for (const row of seed.months) m.run(...row);
    const w = db.prepare(`INSERT INTO weeks (id, month, position, title, brief, why, listen_for, watch_out, bars, searches)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const s = db.prepare('INSERT INTO steps (week_id, position, text, kind) VALUES (?, ?, ?, ?)');
    seed.weeks.forEach((wk, i) => {
      w.run(wk.id, wk.month, i + 1, wk.title, wk.brief, wk.why || '', wk.listen_for || '', wk.watch_out || '', wk.bars ?? null, JSON.stringify(wk.where || []));
      wk.steps.forEach((st, j) => s.run(wk.id, j + 1, st.text ?? st, st.kind || 'core'));
    });
    db.prepare("UPDATE weeks SET status = 'progress', bpm = ?, song_key = ? WHERE id = '1'").run(Number(seed.settings.tempo), seed.settings.song_key);
    const r = db.prepare('INSERT INTO refs (position, title, url, kind, weeks, cost, description) VALUES (?, ?, ?, ?, ?, ?, ?)');
    seed.references.forEach((row, i) => r.run(i + 1, ...row));
  })();
}
