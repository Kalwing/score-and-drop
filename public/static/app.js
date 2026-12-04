// Score & Drop — player, editor, and the login that interrupts politely.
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
        else location.assign(form.dataset.next || '/edit');
      } catch (ex) {
        err.textContent = ex.message;
        form.elements.password.select();
      } finally { btn.disabled = false; }
    });
  }
  for (const b of $$('[data-logout]')) {
    b.addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); location.assign('/'); });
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
    let current = versions.length - 1;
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

// ---- Editor: forms with drafts that survive a lost session -----------------------------
function collect(form) {
  const ep = form.dataset.endpoint;
  if (ep === '/api/references') {
    return { refs: $$('[data-ref]', form).map((row) => Object.fromEntries(['title', 'url', 'kind', 'weeks', 'cost', 'description'].map((k) => [k, row.querySelector(`[name="${k}"]`).value]))) };
  }
  const data = {};
  for (const el of form.elements) {
    if (!el.name || el.closest('[data-step], [data-months], template')) continue;
    data[el.name] = el.value;
  }
  if ($('[data-steps]', form)) {
    data.steps = $$('[data-step]', $('[data-steps]', form)).map((row) => ({
      text: row.querySelector('[name="text"]').value, kind: row.querySelector('[name="kind"]').value, state: row.querySelector('[name="state"]').value,
    }));
  }
  if ($('[data-months]', form)) {
    data.months = $$('[data-month]', form).map((li) => ({ n: Number(li.dataset.month), title: li.querySelector('[name="title"]').value, goal: li.querySelector('[name="goal"]').value }));
  }
  return data;
}

/** Puts a saved draft back into the form. Rows are rebuilt from their templates. */
function restore(form, data) {
  const fill = (row, obj) => { for (const [k, v] of Object.entries(obj)) { const el = row.querySelector(`[name="${k}"]`); if (el) el.value = v; } };
  if (data.refs) {
    const list = $('[data-refs]', form); list.textContent = '';
    for (const r of data.refs) { const row = $('[data-ref-template]', form).content.firstElementChild.cloneNode(true); fill(row, r); list.appendChild(row); }
    return;
  }
  for (const [k, v] of Object.entries(data)) {
    if (k === 'steps' || k === 'months') continue;
    const el = form.elements.namedItem(k); if (el && !(el instanceof RadioNodeList)) el.value = v;
  }
  if (data.steps) {
    const list = $('[data-steps]', form); list.textContent = '';
    for (const s of data.steps) { const row = $('[data-step-template]', form).content.firstElementChild.cloneNode(true); fill(row, s); list.appendChild(row); }
  }
  if (data.months) for (const m of data.months) { const li = $(`[data-month="${m.n}"]`, form); if (li) fill(li, m); }
}

function wireEditForms() {
  for (const form of $$('[data-edit-form]')) {
    const key = `sd-draft:${form.dataset.draftKey}`;
    const status = $('[data-save-status]', form);
    const saveBtn = $('button[type="submit"]', form);
    let saved = JSON.stringify(collect(form));
    let saving = false;

    const isDirty = () => JSON.stringify(collect(form)) !== saved;
    const mark = () => {
      const dirty = isDirty();
      form.classList.toggle('is-dirty', dirty);
      if (dirty) { localStorage.setItem(key, JSON.stringify(collect(form))); status.textContent = 'UNSAVED CHANGES'; }
      else { localStorage.removeItem(key); if (status.textContent === 'UNSAVED CHANGES') status.textContent = ''; }
    };

    async function save() {
      if (saving) return;
      saving = true; saveBtn.disabled = true; status.textContent = 'SAVING…';
      const data = collect(form);
      try {
        await api('PUT', form.dataset.endpoint, data);
        saved = JSON.stringify(data);
        status.textContent = `SAVED ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        mark();
      } catch (e) {
        status.textContent = e.message.toUpperCase();
      } finally { saving = false; saveBtn.disabled = false; }
    }
    form._save = save;
    form._isDirty = isDirty;

    // A draft from an earlier visit (say, a session that ended before saving) comes back.
    const draft = localStorage.getItem(key);
    if (draft && draft !== saved) {
      try { restore(form, JSON.parse(draft)); status.textContent = 'UNSAVED CHANGES RESTORED FROM THIS DEVICE'; form.classList.add('is-dirty'); } catch { localStorage.removeItem(key); }
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);
    form.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });
    form.addEventListener('click', (e) => {
      const btn = e.target.closest('button'); if (!btn) return;
      const row = btn.closest('[data-step], [data-ref]');
      if (btn.matches('[data-remove]') && row) { row.remove(); mark(); }
      if (btn.matches('[data-move]') && row) {
        const sib = btn.dataset.move === '-1' ? row.previousElementSibling : row.nextElementSibling?.nextElementSibling;
        if (btn.dataset.move === '-1' && sib) row.parentNode.insertBefore(row, sib);
        if (btn.dataset.move === '1' && row.nextElementSibling) row.parentNode.insertBefore(row, sib || null);
        btn.focus(); mark();
      }
      const addTpl = btn.matches('[data-add-step]') ? '[data-step-template]' : btn.matches('[data-add-ref]') ? '[data-ref-template]' : null;
      if (addTpl) {
        const row = $(addTpl, form).content.firstElementChild.cloneNode(true);
        $(btn.matches('[data-add-step]') ? '[data-steps]' : '[data-refs]', form).appendChild(row);
        row.querySelector('input').focus(); mark();
      }
    });
    window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });
  }

  // Returning to a tab after a long absence: if the session has ended, ask to log in now,
  // then save whatever was waiting.
  if (document.body.hasAttribute('data-editor')) {
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible') return;
      const { authed } = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ authed: true }));
      if (authed) return;
      try {
        await askToLogIn();
        for (const form of $$('[data-edit-form]')) if (form._isDirty()) form._save();
      } catch { /* dismissed: drafts stay on this device */ }
    });
  }
}

// ---- Editor: demos --------------------------------------------------------------------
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

function wireDemos() {
  const upload = $('[data-upload]');
  if (upload) {
    const fileInput = $('[data-upload-file]', upload);
    const status = $('[data-upload-status]', upload);
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0]; if (!file) return;
      fileInput.disabled = true;
      try {
        status.textContent = 'READING THE WAVEFORM…';
        const { duration, peaks } = await analyse(file);
        status.textContent = `UPLOADING ${(file.size / 1048576).toFixed(1)} MB…`;
        const meta = { title: $('[name="upload_title"]', upload).value, version: $('[name="upload_version"]', upload).value, duration, peaks };
        await api('POST', `/api/weeks/${encodeURIComponent(upload.dataset.week)}/demos?meta=${encodeURIComponent(JSON.stringify(meta))}`, file,
          { raw: true, contentType: file.type || 'audio/mpeg' });
        status.textContent = 'UPLOADED.';
        const form = $('[data-edit-form]');
        if (!form || !form._isDirty()) location.reload();
        else status.textContent = 'UPLOADED. SAVE THE WEEK, THEN RELOAD TO SEE IT IN THE LIST.';
      } catch (e) {
        status.textContent = e.message.toUpperCase();
      } finally { fileInput.disabled = false; fileInput.value = ''; }
    });
  }
  for (const row of $$('[data-demo]')) {
    const id = row.dataset.demo;
    row.addEventListener('change', async () => {
      try {
        await api('PUT', `/api/demos/${id}`, { title: row.querySelector('[name="title"]').value, version: row.querySelector('[name="version"]').value, notes: row.querySelector('[name="notes"]').value });
      } catch (e) { alert(e.message); }
    });
    row.querySelector('[data-delete-demo]').addEventListener('click', async () => {
      if (!confirm('Delete this demo and its audio file? This cannot be undone.')) return;
      try { await api('DELETE', `/api/demos/${id}`); row.remove(); } catch (e) { alert(e.message); }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  wireLoginForms();
  wirePlayers();
  wireEditForms();
  wireDemos();
});
