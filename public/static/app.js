// Score & Drop — player, the week page's log (autosave, steps, uploads), the practice timer, and the login that interrupts politely.
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '—');

// ---- Requests, and logging back in when a session has ended ---------------------------
let relogin = null; // one shared promise while the login dialog is open

function askToLogIn() {
  if (relogin) return relogin;
  const dialog = $('[data-login-dialog]');
  relogin = new Promise((resolve, reject) => {
    const done = (ok) => {
      dialog.removeEventListener('cancel', onCancel);
      relogin = null;
      ok ? resolve() : reject(new Error('Not saved: log in to save. Your changes are kept on this device.'));
    };
    const onCancel = () => done(false);
    dialog.addEventListener('cancel', onCancel);
    dialog._onLogin = () => { dialog.close(); done(true); };
    dialog.showModal();
    $('input[name="name"]', dialog).focus();
  });
  return relogin;
}

async function api(method, url, body, { raw = false, contentType } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { 'X-SD-Request': '1', ...(body !== undefined ? { 'Content-Type': raw ? contentType : 'application/json' } : {}) },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    if (res.status === 401 && !url.startsWith('/api/login')) { await askToLogIn(); continue; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
    return data;
  }
  throw new Error('Still not logged in.');
}

function wireLoginForms() {
  for (const form of $$('[data-login-form]')) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('[data-login-error]', form);
      const btn = $('button[type="submit"]', form);
      err.textContent = '';
      btn.disabled = true;
      try {
        await api('POST', '/api/login', { name: form.elements.name.value, password: form.elements.password.value });
        form.elements.password.value = '';
        const dialog = form.closest('dialog');
        if (dialog) dialog._onLogin?.();
        else location.assign(form.dataset.next || '/');
      } catch (ex) {
        err.textContent = ex.message;
        form.elements.password.select();
      } finally { btn.disabled = false; }
    });
  }
  for (const b of $$('[data-logout]')) {
    b.addEventListener('click', async () => { await flushSaves(); await api('POST', '/api/logout').catch(() => {}); location.assign('/login'); });
  }
}

// ---- Player ---------------------------------------------------------------------------
function wirePlayers() {
  for (const el of $$('[data-player]')) {
    const audio = $('audio', el);
    const versions = JSON.parse($('[data-versions]', el).textContent);
    const play = $('[data-play]', el);
    const wave = $('[data-wave]', el);
    const time = $('[data-time]', el);
    let current = Number(el.dataset.current ?? versions.length - 1);
    let bars = [];

    const drawWave = () => {
      const v = versions[current];
      const n = 96;
      const peaks = v.peaks.length ? v.peaks : Array.from({ length: n }, () => 0.35);
      wave.textContent = '';
      bars = Array.from({ length: n }, (_, i) => {
        const s = document.createElement('span');
        const p = peaks[Math.floor((i / n) * peaks.length)] || 0;
        s.style.height = `${Math.max(6, Math.round(p * 46))}px`;
        wave.appendChild(s);
        return s;
      });
    };
    const update = () => {
      const d = audio.duration || versions[current].duration;
      const f = d ? audio.currentTime / d : 0;
      const head = Math.floor(f * bars.length);
      bars.forEach((b, i) => { b.classList.toggle('is-played', i < head); b.classList.toggle('is-head', i === head && audio.currentTime > 0); });
      time.textContent = `${fmt(audio.currentTime)} / ${fmt(d)}`;
      wave.setAttribute('aria-valuenow', String(Math.round(f * 100)));
      wave.setAttribute('aria-valuetext', `${fmt(audio.currentTime)} of ${fmt(d)}`);
    };
    const setPlaying = (on) => {
      play.textContent = on ? '❚❚' : '▶';
      play.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${versions[current].title}`);
    };
    const toggle = () => {
      if (audio.paused) {
        for (const other of $$('audio')) if (other !== audio) other.pause();
        audio.play().catch(() => {});
      } else audio.pause();
    };
    const seekTo = (f) => { const d = audio.duration; if (d) { audio.currentTime = Math.max(0, Math.min(d, f * d)); update(); } };

    play.addEventListener('click', toggle);
    audio.addEventListener('play', () => setPlaying(true));
    audio.addEventListener('pause', () => setPlaying(false));
    audio.addEventListener('timeupdate', update);
    audio.addEventListener('loadedmetadata', update);
    wave.addEventListener('click', (e) => { const r = wave.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width); });
    wave.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5)); update(); }
      if (e.key === ' ') { e.preventDefault(); toggle(); }
    });

    // Version tabs: switch the source, keep the playhead where it was.
    const tabs = $$('[data-version]', el);
    tabs.forEach((tab) => tab.addEventListener('click', () => {
      const i = Number(tab.dataset.version);
      if (i === current) return;
      const at = audio.currentTime; const wasPlaying = !audio.paused;
      current = i;
      tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      $('[data-title]', el).textContent = versions[i].title;
      $('[data-notes]', el).textContent = versions[i].notes || '';
      audio.src = versions[i].src;
      audio.addEventListener('loadedmetadata', () => { audio.currentTime = Math.min(at, audio.duration || at); if (wasPlaying) audio.play().catch(() => {}); }, { once: true });
      drawWave(); setPlaying(wasPlaying);
    }));
    tabs.forEach((tab, i) => tab.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { const t = tabs[(i + d + tabs.length) % tabs.length]; t.focus(); t.click(); }
    }));

    drawWave(); update();
  }
}

// ---- Small feedback ---------------------------------------------------------------------
function toast(message) {
  const t = $('[data-toast]'); if (!t) return;
  t.textContent = message; t.classList.add('is-on');
  clearTimeout(t._hide); t._hide = setTimeout(() => t.classList.remove('is-on'), 4500);
}
const clockTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const roundHours = (h) => (h == null ? '—' : String(Math.round(h * 100) / 100));
const fmtDuration = (hours) => { const m = Math.round(hours * 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`; };
const autosize = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };

// ---- Week page: fields that save themselves ---------------------------------------------
// Notes keep a draft on this device until the server has them, so a lost session or a closed tab loses nothing.
const saveables = [];
async function flushSaves() { await Promise.all(saveables.map((f) => f.save())); }

function wireAutosave() {
  for (const el of $$('[data-save]')) {
    const field = el.dataset.save; const week = el.dataset.week;
    const status = $(`[data-save-status="${field}"]`);
    const draftKey = `sd-draft:week-${week}:${field}`;
    const say = (t) => { if (status) status.textContent = t; };
    let saved = el.value; let timer = null; let running = null;

    async function save() {
      clearTimeout(timer); timer = null;
      if (running) await running.catch(() => {});
      const value = el.value;
      if (value === saved) return;
      say('Saving…');
      running = api('PATCH', `/api/weeks/${encodeURIComponent(week)}`, { [field]: value });
      try {
        const res = await running;
        saved = value; localStorage.removeItem(draftKey);
        say(`Saved ${clockTime()}`);
        if (field === 'hours') showHours(week, res.week.hours);
      } catch (e) {
        say(field === 'notes' ? 'Not saved yet. Kept on this device.' : e.message);
        if (field !== 'notes') toast(e.message);
      } finally { running = null; }
    }
    const later = (ms) => { clearTimeout(timer); timer = setTimeout(save, ms); };

    el.addEventListener('input', () => {
      if (el.tagName !== 'TEXTAREA') return;
      localStorage.setItem(draftKey, el.value); say('Editing…'); autosize(el); later(1200);
    });
    el.addEventListener('change', save);
    el.addEventListener('blur', save);
    if (el.tagName === 'TEXTAREA') {
      autosize(el);
      const draft = localStorage.getItem(draftKey);
      if (draft !== null && draft !== saved) { el.value = draft; autosize(el); say('Restored unsaved notes from this device…'); later(300); }
      else localStorage.removeItem(draftKey);
    }
    saveables.push({ save, dirty: () => el.value !== saved, setSaved: (v) => { saved = v; el.value = v; } , el });
  }
  window.addEventListener('beforeunload', (e) => { if (saveables.some((f) => f.dirty())) { flushSaves(); e.preventDefault(); } });
  document.addEventListener('visibilitychange', () => { if (saveables.some((f) => f.dirty())) flushSaves(); });
}

/** Puts a week's logged hours everywhere the page shows them. */
function showHours(week, hours) {
  for (const el of $$(`[data-hours-display="${CSS.escape(week)}"]`)) el.textContent = roundHours(hours);
  for (const f of saveables) if (f.el.dataset.save === 'hours' && f.el.dataset.week === week) f.setSaved(hours == null ? '' : String(Math.round(hours * 100) / 100));
}

// ---- Week page: steps --------------------------------------------------------------------
function wireSteps() {
  const items = $$('[data-step]'); if (!items.length) return;
  const refresh = () => {
    const count = $('[data-steps-count]');
    if (count) count.textContent = `${items.filter((li) => li.dataset.state === 'done').length} / ${items.length} DONE`;
    const list = $('[data-later-list]'); const empty = $('[data-later-empty]');
    if (list) {
      list.textContent = '';
      for (const li of items.filter((i) => i.dataset.state === 'later')) {
        const row = document.createElement('li'); row.textContent = `↺ ${$('[data-step-text]', li).textContent}`; list.appendChild(row);
      }
      if (empty) empty.hidden = list.children.length > 0;
    }
  };
  for (const li of items) {
    const main = $('[data-step-done]', li); const laterBtn = $('[data-step-later]', li);
    const show = (state) => {
      li.dataset.state = state;
      li.classList.remove('step--todo', 'step--done', 'step--later'); li.classList.add(`step--${state}`);
      main.setAttribute('aria-pressed', String(state === 'done'));
      laterBtn.setAttribute('aria-pressed', String(state === 'later'));
      $('[data-step-icon]', li).textContent = state === 'done' ? '●' : state === 'later' ? '↺' : '○';
      refresh();
    };
    const go = async (state) => {
      const before = li.dataset.state; show(state);
      try { await api('PUT', `/api/steps/${li.dataset.step}`, { state }); } catch (e) { show(before); toast(e.message); }
    };
    main.addEventListener('click', () => go(li.dataset.state === 'done' ? 'todo' : 'done'));
    laterBtn.addEventListener('click', () => go(li.dataset.state === 'later' ? 'todo' : 'later'));
  }
}

// ---- Week page: demos and reference tracks ------------------------------------------------
async function analyse(file) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    ctx.close();
    const ch = buf.getChannelData(0); const n = 96; const block = Math.floor(ch.length / n);
    const peaks = Array.from({ length: n }, (_, i) => { let m = 0; for (let j = i * block; j < (i + 1) * block; j += 16) m = Math.max(m, Math.abs(ch[j])); return m; });
    const max = Math.max(...peaks) || 1;
    return { duration: buf.duration, peaks: peaks.map((p) => Math.round((p / max) * 1000) / 1000) };
  } catch {
    return { duration: null, peaks: [] }; // the player draws a flat line instead
  }
}

const AUDIO_EXT = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac' };
const audioType = (file) => file.type || AUDIO_EXT[(file.name.split('.').pop() || '').toLowerCase()] || '';

/** One upload with progress. XHR, because fetch cannot report how much has been sent. */
function sendFile(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('X-SD-Request', '1');
    xhr.setRequestHeader('Content-Type', audioType(file));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status === 401) return reject(Object.assign(new Error('Your session has ended.'), { status: 401 }));
      if (xhr.status >= 400) return reject(new Error(data.error || `The server answered ${xhr.status}.`));
      resolve(data);
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check the connection and try again.'));
    xhr.send(file);
  });
}

async function uploadFile(url, file, onProgress) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await sendFile(url, file, onProgress); } catch (e) { if (e.status !== 401) throw e; await askToLogIn(); }
  }
  throw new Error('Still not logged in.');
}

function wireDropzones() {
  const zones = $$('[data-dropzone]'); if (!zones.length) return;
  // A file dropped beside a zone should not make the browser leave the page.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  for (const zone of zones) {
    const input = $('input[type="file"]', zone); const status = $('[data-drop-status]', zone); const bar = $('[data-progress]', zone);
    const take = async (file) => {
      if (!file || zone.classList.contains('is-busy')) return;
      if (!audioType(file).startsWith('audio/')) { status.textContent = `${file.name} is not an audio file. Use MP3, WAV, FLAC, OGG, M4A or AAC.`; return; }
      if (file.size > 200 * 1048576) { status.textContent = 'That file is over 200 MB. Export an MP3 instead.'; return; }
      zone.classList.add('is-busy'); input.disabled = true;
      try {
        status.textContent = 'Reading the waveform…';
        const { duration, peaks } = await analyse(file);
        const meta = { kind: zone.dataset.kind, duration, peaks };
        if (zone.dataset.kind === 'reference') meta.title = file.name.replace(/\.[^.]+$/, '');
        bar.hidden = false;
        const mb = (file.size / 1048576).toFixed(1);
        await uploadFile(`/api/weeks/${encodeURIComponent(zone.dataset.week)}/demos?meta=${encodeURIComponent(JSON.stringify(meta))}`, file, (f) => {
          bar.firstElementChild.style.width = `${Math.round(f * 100)}%`;
          status.textContent = `Uploading ${Math.round(f * 100)}% of ${mb} MB…`;
        });
        status.textContent = 'Uploaded.';
        await flushSaves();
        location.hash = 'demos'; location.reload();
      } catch (e) {
        status.textContent = e.message; bar.hidden = true;
      } finally { zone.classList.remove('is-busy'); input.disabled = false; input.value = ''; }
    };
    input.addEventListener('change', () => take(input.files[0]));
    zone.addEventListener('dragenter', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('is-over'); });
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); take(e.dataTransfer.files[0]); });
  }
}

function wireFileRows() {
  for (const row of $$('[data-demo]')) {
    const id = row.dataset.demo;
    const value = (name) => row.querySelector(`[name="${name}"]`)?.value;
    row.addEventListener('change', async () => {
      try {
        await api('PUT', `/api/demos/${id}`, { title: value('title'), version: value('version') ?? 'ref', notes: value('notes') });
        toast('Saved. Reload to see it in the player.');
      } catch (e) { toast(e.message); }
    });
    row.querySelector('[data-delete-demo]').addEventListener('click', async () => {
      if (!confirm(`Delete “${value('title')}” and its audio file? This cannot be undone.`)) return;
      try { await api('DELETE', `/api/demos/${id}`); await flushSaves(); location.hash = 'demos'; location.reload(); } catch (e) { toast(e.message); }
    });
  }
}

// ---- Practice timer ---------------------------------------------------------------------
// The start time lives on the server, so the timer survives reloads, closed tabs and other devices.
function wireTimer() {
  const box = $('[data-timer]'); if (!box) return;
  const clock = $('[data-timer-clock]', box); const weekLink = $('[data-timer-week]', box);
  let started = Number(box.dataset.started) || 0; let week = box.dataset.week || '';
  const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

  const render = () => {
    box.hidden = !started;
    const elapsed = hms(Date.now() - started);
    if (started) clock.textContent = elapsed;
    for (const b of $$('[data-timer-toggle]')) {
      const mine = Boolean(started) && b.dataset.week === week;
      b.textContent = mine ? `■ Stop · ${elapsed}` : '▶ Start a session';
      b.classList.toggle('is-running', mine);
      b.setAttribute('aria-label', mine ? `Stop the practice session for ${b.dataset.weekLabel}` : `Start a practice session for ${b.dataset.weekLabel}`);
    }
  };

  const noteStopped = (stopped) => {
    if (!stopped) return;
    showHours(stopped.week_id, stopped.hours);
    const list = $(`[data-sessions="${CSS.escape(stopped.week_id)}"]`);
    if (list && stopped.added) {
      const li = document.createElement('li');
      const day = document.createElement('span'); day.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      const dur = document.createElement('span'); dur.className = 'data'; dur.textContent = fmtDuration(stopped.added);
      li.append(day, dur); list.prepend(li);
    }
  };

  async function start(btn) {
    try {
      const { timer, stopped } = await api('POST', '/api/timer/start', { week: btn.dataset.week });
      noteStopped(stopped);
      started = timer.started_at; week = timer.week_id;
      weekLink.textContent = btn.dataset.weekLabel; weekLink.href = `/weeks/${encodeURIComponent(week)}`;
      render();
      toast(`Timer started for ${btn.dataset.weekLabel}.${stopped?.added ? ` The previous session (${fmtDuration(stopped.added)}) was logged.` : ''}`);
    } catch (e) { toast(e.message); }
  }

  async function stop() {
    const ms = Date.now() - started;
    let body = {};
    if (ms > 4 * 3600000) {
      // A timer left running overnight should not count as practice.
      const answer = prompt(`The timer has been running for ${hms(ms)}. How many hours did you actually practise?\nLeave it empty to discard this session.`, (ms / 3600000).toFixed(2));
      if (answer === null) return;
      const h = Number(answer.replace(',', '.'));
      body = answer.trim() === '' ? { discard: true } : Number.isFinite(h) && h >= 0 && h <= 24 ? { hours: h } : null;
      if (!body) { toast('Enter a number of hours between 0 and 24.'); return; }
    }
    try {
      const label = weekLink.textContent;
      const { stopped } = await api('POST', '/api/timer/stop', body);
      started = 0; render();
      noteStopped(stopped);
      toast(!stopped || stopped.discarded ? 'Session discarded.' : stopped.added ? `Logged ${fmtDuration(stopped.added)} on ${label}.` : `Under a minute, so nothing was added to ${label}.`);
    } catch (e) { toast(e.message); }
  }

  $('[data-timer-stop]', box).addEventListener('click', stop);
  for (const b of $$('[data-timer-toggle]')) b.addEventListener('click', () => (started && b.dataset.week === week ? stop() : start(b)));
  render();
  setInterval(() => { if (started) render(); }, 1000);
}

// Guide: light up the chapter being read in the side list.
function wireToc() {
  const links = [...document.querySelectorAll('[data-toc]')];
  if (!links.length || !('IntersectionObserver' in window)) return;
  const byId = new Map(links.map((a) => [a.dataset.toc, a]));
  const seen = new Set();
  const mark = () => {
    const first = links.find((a) => seen.has(a.dataset.toc));
    links.forEach((a) => a.classList.toggle('is-active', a === first));
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => (e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id)));
    mark();
  }, { rootMargin: '-15% 0px -55% 0px' });
  byId.forEach((_, id) => { const el = document.getElementById(id); if (el) io.observe(el); });
}

document.addEventListener('DOMContentLoaded', () => {
  wireLoginForms();
  wirePlayers();
  wireAutosave();
  wireSteps();
  wireDropzones();
  wireFileRows();
  wireTimer();
  wireToc();
});
