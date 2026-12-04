// Server-rendered pages. Every value from the database goes through esc().

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const weekLabel = (w) => (/^\d+$/.test(w.id) ? `W${w.id}` : `Buffer ${w.id}`);
const weekHref = (w) => `/weeks/${encodeURIComponent(w.id)}`;
const STATUS = {
  done: ['tag tag--done', '● Done'],
  progress: ['tag tag--progress', '◐ In progress'],
  planned: ['tag tag--planned', '○ Planned'],
};
const statusTag = (s) => `<span class="${STATUS[s][0]}">${STATUS[s][1]}</span>`;
const SHORT_MONTH = { 1: 'Drums', 2: 'Orchestra', 3: 'Bass', 4: 'Draft', 5: 'Mix', 6: 'Finish' };
const fmtNum = (n) => (n == null || n === '' ? '—' : String(n).replace(/\.0$/, ''));

export function layout({ title, settings, authed, active = '', body, editor = false }) {
  const nav = [['/', 'Home', 'home'], ['/weeks', 'Journal', 'journal'], ['/demos', 'Demos', 'demos'], ['/references', 'References', 'references']]
    .map(([href, label, key]) => `<a href="${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!doctype html>
<html lang="en" data-theme="stage">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600&family=Cormorant+Garamond:wght@500;600&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/app.css">
<script src="/static/app.js" defer></script>
</head>
<body${editor ? ' data-editor' : ''}${authed ? ' data-authed' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<nav class="wrap nav">
<a class="brand" href="/">${esc(settings.site_title)}</a>
<div class="nav__links">${nav}${authed ? '<a href="/edit">Edit</a><button type="button" class="linklike" data-logout>Log out</button>' : ''}</div>
</nav>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer"><div class="wrap footer">
<span>${esc(settings.site_title).toUpperCase()}</span>
<span>MADE IN FL STUDIO · ${esc(settings.song_key).toUpperCase()} · ${esc(settings.tempo)} BPM</span>
</div></footer>
${loginDialog()}
</body>
</html>`;
}

function loginDialog() {
  return `<dialog class="login-dialog" data-login-dialog aria-labelledby="login-dialog-title">
<form method="dialog" class="login-form" data-login-form>
<h2 id="login-dialog-title" class="title">Your session has ended</h2>
<p class="muted small">Log in again and your unsaved changes will be saved.</p>
${loginFields('dlg')}
</form>
</dialog>`;
}

function loginFields(prefix) {
  return `<label class="field"><span class="label">Name</span><input id="${prefix}-name" name="name" autocomplete="username" required></label>
<label class="field"><span class="label">Password</span><input id="${prefix}-password" name="password" type="password" autocomplete="current-password" required></label>
<p class="form-error" role="alert" data-login-error></p>
<button class="btn btn--primary" type="submit">Log in</button>`;
}

// ---- Shared pieces ------------------------------------------------------------------

function timeline(weeks, months, currentId) {
  const cells = months.map((m) => {
    const ws = weeks.filter((w) => w.month === m.n).map((w) => {
      const cls = ['cell', w.id === currentId ? 'is-current' : w.status === 'done' ? 'is-done' : w.status === 'progress' ? 'is-progress' : '', /^\d+$/.test(w.id) ? '' : 'is-buffer'].join(' ');
      const state = w.id === currentId ? 'this week' : w.status === 'done' ? 'done' : w.status === 'progress' ? 'in progress' : 'planned';
      return `<a class="${cls}" href="${weekHref(w)}" aria-label="${esc(weekLabel(w))}, ${state}">${esc(w.id)}</a>`;
    }).join('');
    return `<div class="timeline__month"><span class="timeline__label"><span>${esc(m.numeral)}</span><span>${esc(SHORT_MONTH[m.n] || m.title.split(' ')[0])}</span></span><div class="timeline__weeks">${ws}</div></div>`;
  }).join('');
  return `<nav class="timeline" aria-label="24-week plan">${cells}</nav>
<p class="legend"><span>■ This week</span><span>● Done</span><span>◐ In progress</span><span>○ Planned</span><span>┄ Buffer week</span></p>`;
}

function monthHeader(m, meta) {
  return `<header class="month wrap">
<div class="month__numeral" aria-hidden="true">${esc(m.numeral)}</div>
<div class="month__text">
<p class="data muted">${meta}</p>
<h2 class="display-l">${esc(m.title)}</h2>
<p class="muted measure">${esc(m.goal)}</p>
</div>
</header>`;
}

/** A player for one or more versions of a demo. Versions switch in place and keep the playhead. */
function player(demos, { heading = '' } = {}) {
  if (!demos.length) return '';
  const data = demos.map((d) => ({ id: d.id, title: d.title, version: d.version, src: `/media/${d.file}`, duration: d.duration, peaks: safePeaks(d.peaks), notes: d.notes }));
  const last = data[data.length - 1];
  const tabs = data.length > 1
    ? `<div class="versions__tabs" role="tablist" aria-label="Versions">${data.map((d, i) =>
      `<button type="button" role="tab" class="versions__tab" aria-selected="${i === data.length - 1}" data-version="${i}">${esc(d.version.toUpperCase())}<span>${esc(d.title)}</span></button>`).join('')}</div>`
    : '';
  return `<section class="player-block">
${heading}
<div class="player" data-player>
${tabs}
<div class="player__body">
<button type="button" class="play" data-play aria-label="Play ${esc(last.title)}">▶</button>
<div class="player__top"><p class="player__title" data-title>${esc(last.title)}</p><span class="data muted" data-time>0:00 / —</span></div>
<div class="wave" data-wave role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
</div>
<p class="player__notes muted small" data-notes>${esc(last.notes)}</p>
<audio preload="metadata" src="${esc(last.src)}"></audio>
<script type="application/json" data-versions>${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
</div>
</section>`;
}

function safePeaks(json) {
  try {
    const a = JSON.parse(json);
    return Array.isArray(a) ? a.slice(0, 200).map((n) => Math.max(0, Math.min(1, +n || 0))) : [];
  } catch { return []; }
}

// ---- Public pages ----------------------------------------------------------------------

export function homePage({ settings, months, weeks, current, steps, demos, refs, hours, authed }) {
  const month = months.find((m) => m.n === current.month);
  const idx = weeks.filter((w) => /^\d+$/.test(w.id)).findIndex((w) => w.id === current.id);
  const latest = demos[demos.length - 1];
  const stepList = steps.map((s) => `<li class="step step--${s.state}"><span aria-hidden="true">${s.state === 'done' ? '●' : s.state === 'later' ? '↺' : '○'}</span><span>${esc(s.text)}</span></li>`).join('');
  const body = `
<section class="hero wrap">
<div class="hero__text">
<p class="data muted">A 24-WEEK LOG · FL STUDIO</p>
<h1 class="display-xl">${esc(settings.site_title)}</h1>
<p class="muted measure lead">${esc(settings.tagline)}</p>
<div class="row">
<a class="btn btn--primary" href="${weekHref(current)}">Read ${esc(weekLabel(current).replace('W', 'week '))}</a>
<a class="btn" href="#plan">Consult the 24-week plan</a>
</div>
</div>
<dl class="datastrip">
<div><dt>Week</dt><dd>${idx >= 0 ? idx + 1 : esc(current.id)} <small>/ 24</small></dd></div>
<div><dt>Tempo</dt><dd>${esc(settings.tempo)} <small>BPM</small></dd></div>
<div><dt>Key</dt><dd>${esc(settings.song_key)}</dd></div>
<div><dt>Logged</dt><dd>${fmtNum(Math.round(hours * 10) / 10)} <small>h</small></dd></div>
</dl>
</section>

<section id="plan" class="wrap section">
<div class="section__head"><h2 class="title">The plan</h2><span class="data muted">4–6 H A WEEK · 2 BUFFER WEEKS</span></div>
${timeline(weeks, months, current.id)}
</section>

<div class="rule">${monthHeader(month, `MONTH ${month.n} · NOW`)}</div>

<section class="wrap split section">
<article class="card">
<div class="card__head"><span class="data muted">${esc(weekLabel(current))} · MONTH ${month.n}</span>${statusTag(current.status)}</div>
<h3 class="title">${esc(current.title)}</h3>
<p class="muted small">${esc(current.brief)}</p>
${stepList ? `<ul class="steps">${stepList}</ul>` : ''}
<a class="more" href="${weekHref(current)}">Read the full week →</a>
</article>
<div>
<h3 class="label muted">Latest demo</h3>
${latest ? player([latest]) : '<p class="muted small empty">No demo has been rendered yet. The first export will appear here.</p>'}
<p class="muted small"><a href="/demos">All demos →</a></p>
</div>
</section>

<section class="rule"><div class="wrap section">
<div class="section__head"><h2 class="title">References</h2><a class="more" href="/references">All references →</a></div>
${refList(refs.slice(0, 4))}
</div></section>`;
  return layout({ title: settings.site_title, settings, authed, active: 'home', body });
}

export function journalPage({ settings, months, weeks, current, authed }) {
  const body = months.map((m) => {
    const ws = weeks.filter((w) => w.month === m.n);
    return `<div class="rule">${monthHeader(m, `MONTH ${m.n} · ${esc(weekLabel(ws[0]))}–${esc(weekLabel(ws[ws.length - 1]))}`)}
<ol class="wrap journal">${ws.map((w) => `<li><a class="journal__row" href="${weekHref(w)}">
<span class="data muted">${esc(weekLabel(w))}</span><span class="journal__title">${esc(w.title)}</span>${statusTag(w.id === current.id && w.status === 'planned' ? 'progress' : w.status)}</a></li>`).join('')}</ol></div>`;
  }).join('');
  return layout({ title: `Journal — ${settings.site_title}`, settings, authed, active: 'journal', body: `<section class="wrap section"><h1 class="display-l">Journal</h1>${timeline(weeks, months, current.id)}</section>${body}` });
}

export function weekPage({ settings, month, week, prev, next, steps, demos, monthWeeks, authed }) {
  const doneCount = steps.filter((s) => s.state === 'done').length;
  const later = steps.filter((s) => s.state === 'later');
  let searches = [];
  try { searches = JSON.parse(week.searches); } catch { /* ignore */ }
  const ref = safeUrl(week.reference_url);
  const body = `
<header class="month wrap">
<div class="month__numeral" aria-hidden="true">${esc(month.numeral)}</div>
<div class="month__text">
<p class="data muted"><a class="quiet" href="/weeks">MONTH ${month.n} · ${esc(month.title.toUpperCase())}</a> / ${esc(weekLabel(week))}</p>
<h1 class="display-l">${esc(week.title)}</h1>
<p class="muted measure">${esc(week.brief)}</p>
</div>
<div class="month__aside">${statusTag(week.status)}${authed ? `<a class="btn" href="/edit/weeks/${encodeURIComponent(week.id)}">Edit this week</a>` : ''}</div>
</header>

<div class="wrap week">
<div class="week__main">
${week.why ? `<section><h2 class="label muted">Why it matters</h2><div class="prose">${paragraphs(week.why)}</div></section>` : ''}
${steps.length ? `<section class="card">
<div class="card__head"><h2 class="label muted">Steps</h2><span class="data muted">${doneCount} / ${steps.length} DONE</span></div>
<ul class="steps steps--full">${steps.map((s) => `<li class="step step--${s.state}"><span aria-hidden="true">${s.state === 'done' ? '●' : s.state === 'later' ? '↺' : '○'}</span><span>${esc(s.text)}${s.kind === 'bonus' ? ' <small class="label muted">Bonus</small>' : ''}<span class="sr-only"> (${s.state === 'done' ? 'done' : s.state === 'later' ? 'moved to the Later list' : 'not done'})</span></span></li>`).join('')}</ul>
</section>` : ''}
${week.listen_for || week.watch_out ? `<section class="pair">
${week.listen_for ? `<div class="pair__item pair__item--sub"><h2 class="label">Listen for</h2><p>${esc(week.listen_for)}</p></div>` : ''}
${week.watch_out ? `<div class="pair__item pair__item--drop"><h2 class="label">Watch out</h2><p>${esc(week.watch_out)}</p></div>` : ''}
</section>` : ''}
${player(demos, { heading: `<h2 class="title">${demos.length > 1 ? 'The versions' : 'The demo'}</h2>` })}
${ref ? `<p class="muted small">Set it beside the original: <a href="${esc(ref)}" rel="noopener" target="_blank">${esc(week.reference_title || 'the reference track')} ↗</a></p>` : ''}
<section><h2 class="title">Notes</h2>${week.notes ? `<div class="prose">${paragraphs(week.notes)}</div>` : '<p class="muted">The account of this week has yet to be written.</p>'}</section>
<p class="next muted small">${next ? `<b>Next:</b> <a href="${weekHref(next)}">${esc(weekLabel(next))}, ${esc(next.title.toLowerCase())} →</a>` : 'This is the last week of the plan.'}</p>
</div>

<aside class="week__aside">
<dl class="datastrip datastrip--compact">
<div><dt>Tempo</dt><dd>${fmtNum(week.bpm)}</dd></div>
<div><dt>Key</dt><dd>${esc(week.song_key || '—')}</dd></div>
<div><dt>Bars</dt><dd>${fmtNum(week.bars)}</dd></div>
<div><dt>Logged</dt><dd>${fmtNum(week.hours)} <small>h</small></dd></div>
</dl>
${searches.length ? `<section><h2 class="label muted">Where</h2><ul class="plainlist">${searches.map((q) => `<li><em class="muted">search:</em> “${esc(q)}”</li>`).join('')}</ul></section>` : ''}
<section><h2 class="label muted">Later list</h2>${later.length ? `<ul class="plainlist">${later.map((s) => `<li>↺ ${esc(s.text)}</li>`).join('')}</ul>` : '<p class="muted small">Empty, and deservedly so.</p>'}</section>
<section><h2 class="label muted">Month ${month.n}</h2><div class="timeline__weeks">${monthWeeks.map((w) =>
    `<a class="cell ${w.id === week.id ? 'is-current' : w.status === 'done' ? 'is-done' : w.status === 'progress' ? 'is-progress' : ''} ${/^\d+$/.test(w.id) ? '' : 'is-buffer'}" href="${weekHref(w)}" aria-label="${esc(weekLabel(w))}${w.id === week.id ? ', this page' : ''}">${esc(w.id)}</a>`).join('')}</div></section>
</aside>
</div>
<nav class="wrap pager data">${prev ? `<a href="${weekHref(prev)}">← ${esc(weekLabel(prev))}</a>` : '<span></span>'}${next ? `<a href="${weekHref(next)}">${esc(weekLabel(next))} →</a>` : ''}</nav>`;
  return layout({ title: `${weekLabel(week)} · ${week.title} — ${settings.site_title}`, settings, authed, active: 'journal', body });
}

export function demosPage({ settings, groups, authed }) {
  const body = groups.length
    ? groups.map(({ week, demos }) => `<section class="wrap section demos-group">
<div class="section__head"><h2 class="title"><a class="quiet" href="${weekHref(week)}">${esc(weekLabel(week))} · ${esc(week.title)}</a></h2><span class="data muted">${demos.length} VERSION${demos.length > 1 ? 'S' : ''}</span></div>
${player(demos)}</section>`).join('')
    : '<p class="wrap muted">No demo has been rendered yet. Patience; week 1 is under way.</p>';
  return layout({ title: `Demos — ${settings.site_title}`, settings, authed, active: 'demos', body: `<section class="wrap section"><h1 class="display-l">Demos</h1><p class="muted measure">Every export, in order, the unflattering ones included.</p></section>${body}` });
}

function refList(refs) {
  return `<ul class="refs">${refs.map((r) => {
    const url = safeUrl(r.url);
    const title = url ? `<a class="ref__title" href="${esc(url)}" rel="noopener" target="_blank">${esc(r.title)} <span class="ext">↗</span></a>` : `<span class="ref__title">${esc(r.title)}</span>`;
    return `<li class="ref"><div>${title}<p class="muted small">${esc(r.description)}</p></div>
<div class="ref__side"><span class="tag tag--kind">${esc(r.kind)}</span><span class="data muted">${esc([r.weeks, r.cost].filter(Boolean).join(' · '))}</span></div></li>`;
  }).join('')}</ul>`;
}

export function referencesPage({ settings, refs, authed }) {
  const body = `<section class="wrap section"><h1 class="display-l">References</h1>
<p class="muted measure">The manuals, tutors and instruments consulted along the way.</p>
${authed ? '<p><a class="btn" href="/edit/references">Edit references</a></p>' : ''}
${refList(refs)}</section>`;
  return layout({ title: `References — ${settings.site_title}`, settings, authed, active: 'references', body });
}

export function loginPage({ settings, next = '/edit' }) {
  const body = `<section class="wrap narrow section">
<h1 class="title">Log in</h1>
<p class="muted small">This site has a single account, created on the server.</p>
<form class="login-form" data-login-form data-next="${esc(next)}">${loginFields('page')}</form>
</section>`;
  return layout({ title: `Log in — ${settings.site_title}`, settings, authed: false, body });
}

export function notFoundPage({ settings, authed }) {
  return layout({ title: `Not found — ${settings.site_title}`, settings, authed, body: '<section class="wrap section"><h1 class="display-l">Silence</h1><p class="muted">Nothing plays at this address. <a href="/">Return to the beginning →</a></p></section>' });
}

// ---- Editor --------------------------------------------------------------------------

const input = (name, value, { label, type = 'text', attrs = '' } = {}) =>
  `<label class="field"><span class="label">${label}</span><input name="${name}" type="${type}" value="${esc(value ?? '')}" ${attrs}></label>`;
const textarea = (name, value, { label, rows = 3 } = {}) =>
  `<label class="field"><span class="label">${label}</span><textarea name="${name}" rows="${rows}">${esc(value ?? '')}</textarea></label>`;

function editorFrame({ settings, title, body, active }) {
  return layout({ title: `${title} — editor`, settings, authed: true, editor: true, active, body: `<div class="wrap section editor">
<nav class="editor__nav data"><a href="/edit">ALL WEEKS</a><a href="/edit/references">REFERENCES</a><a href="/edit/settings">SITE AND MONTHS</a></nav>
${body}</div>` });
}

export function editIndexPage({ settings, months, weeks }) {
  const body = `<h1 class="display-l">Editor</h1>
${months.map((m) => `<h2 class="label muted">${esc(m.numeral)} · ${esc(m.title)}</h2>
<ul class="journal">${weeks.filter((w) => w.month === m.n).map((w) => `<li><a class="journal__row" href="/edit/weeks/${encodeURIComponent(w.id)}"><span class="data muted">${esc(weekLabel(w))}</span><span class="journal__title">${esc(w.title)}</span>${statusTag(w.status)}</a></li>`).join('')}</ul>`).join('')}`;
  return editorFrame({ settings, title: 'Editor', body });
}

export function editWeekPage({ settings, week, steps, demos }) {
  let searches = [];
  try { searches = JSON.parse(week.searches); } catch { /* ignore */ }
  const stepRow = (s) => `<li class="step-row" data-step>
<input name="text" value="${esc(s.text)}" aria-label="Step text">
<select name="kind" aria-label="Core or bonus"><option value="core"${s.kind === 'core' ? ' selected' : ''}>Core</option><option value="bonus"${s.kind === 'bonus' ? ' selected' : ''}>Bonus</option></select>
<select name="state" aria-label="State"><option value="todo"${s.state === 'todo' ? ' selected' : ''}>○ To do</option><option value="done"${s.state === 'done' ? ' selected' : ''}>● Done</option><option value="later"${s.state === 'later' ? ' selected' : ''}>↺ Later</option></select>
<button type="button" class="btn btn--small" data-move="-1" aria-label="Move up">↑</button><button type="button" class="btn btn--small" data-move="1" aria-label="Move down">↓</button><button type="button" class="btn btn--small" data-remove aria-label="Remove step">×</button>
</li>`;
  const demoRow = (d) => `<li class="demo-row" data-demo="${d.id}">
<input name="version" value="${esc(d.version)}" aria-label="Version" class="short">
<input name="title" value="${esc(d.title)}" aria-label="Title">
<input name="notes" value="${esc(d.notes)}" aria-label="Notes on this version">
<span class="data muted">${d.duration ? `${Math.floor(d.duration / 60)}:${String(Math.round(d.duration % 60)).padStart(2, '0')}` : ''}</span>
<button type="button" class="btn btn--small" data-delete-demo aria-label="Delete ${esc(d.title)}">Delete</button>
</li>`;
  const body = `<form class="edit-form" data-edit-form data-endpoint="/api/weeks/${encodeURIComponent(week.id)}" data-draft-key="week-${esc(week.id)}">
<div class="edit-form__head">
<h1 class="title">${esc(weekLabel(week))} · <a class="quiet" href="/weeks/${encodeURIComponent(week.id)}">view ↗</a></h1>
<div class="row"><span class="data muted" data-save-status aria-live="polite"></span><button class="btn btn--primary" type="submit">Save</button></div>
</div>
${input('title', week.title, { label: 'Title', attrs: 'required maxlength="200"' })}
${textarea('brief', week.brief, { label: 'Brief', rows: 2 })}
<div class="grid-4">
<label class="field"><span class="label">Status</span><select name="status">${['planned', 'progress', 'done'].map((s) => `<option value="${s}"${week.status === s ? ' selected' : ''}>${STATUS[s][1]}</option>`).join('')}</select></label>
${input('hours', week.hours, { label: 'Hours logged', type: 'number', attrs: 'min="0" step="0.25"' })}
${input('bpm', week.bpm, { label: 'Tempo (BPM)', type: 'number', attrs: 'min="20" max="400"' })}
${input('song_key', week.song_key, { label: 'Key' })}
${input('bars', week.bars, { label: 'Bars', type: 'number', attrs: 'min="0"' })}
</div>
${textarea('why', week.why, { label: 'Why it matters' })}
<div class="grid-2">${textarea('listen_for', week.listen_for, { label: 'Listen for', rows: 2 })}${textarea('watch_out', week.watch_out, { label: 'Watch out', rows: 2 })}</div>
<fieldset class="field"><legend class="label">Steps</legend>
<ol class="step-list" data-steps>${steps.map(stepRow).join('')}</ol>
<template data-step-template>${stepRow({ text: '', kind: 'core', state: 'todo' })}</template>
<button type="button" class="btn btn--small" data-add-step>Add a step</button>
</fieldset>
${textarea('notes', week.notes, { label: 'Notes (blank line = new paragraph)', rows: 6 })}
${textarea('searches', searches.join('\n'), { label: 'YouTube searches, one per line', rows: 2 })}
<div class="grid-2">${input('reference_title', week.reference_title, { label: 'Reference track title' })}${input('reference_url', week.reference_url, { label: 'Reference track link (https://…)', type: 'url' })}</div>
</form>

<section class="section">
<h2 class="title">Demos</h2>
<ul class="demo-list" data-demos data-week="${esc(week.id)}">${demos.map(demoRow).join('')}</ul>
<div class="upload" data-upload data-week="${esc(week.id)}">
<div class="grid-2">${input('upload_title', `${weekLabel(week)} — ${week.title}`, { label: 'Title of the new demo' })}${input('upload_version', `v${demos.length + 1}`, { label: 'Version' })}</div>
<label class="field"><span class="label">Audio file (MP3, WAV, FLAC, OGG, M4A · up to 200 MB)</span><input type="file" accept="audio/*" data-upload-file></label>
<p class="data muted" data-upload-status aria-live="polite"></p>
</div>
</section>`;
  return editorFrame({ settings, title: weekLabel(week), body, active: 'journal' });
}

export function editReferencesPage({ settings, refs }) {
  const row = (r) => `<li class="ref-row" data-ref>
${input('title', r.title, { label: 'Title' })}${input('url', r.url, { label: 'Link', type: 'url' })}
${input('kind', r.kind, { label: 'Kind' })}${input('weeks', r.weeks, { label: 'Weeks' })}${input('cost', r.cost, { label: 'Cost' })}
${input('description', r.description, { label: 'One line on what it is for' })}
<div class="row"><button type="button" class="btn btn--small" data-move="-1" aria-label="Move up">↑</button><button type="button" class="btn btn--small" data-move="1" aria-label="Move down">↓</button><button type="button" class="btn btn--small" data-remove>Remove</button></div>
</li>`;
  const body = `<form class="edit-form" data-edit-form data-endpoint="/api/references" data-draft-key="references">
<div class="edit-form__head"><h1 class="title">References</h1>
<div class="row"><span class="data muted" data-save-status aria-live="polite"></span><button class="btn btn--primary" type="submit">Save</button></div></div>
<ol class="ref-list" data-refs>${refs.map(row).join('')}</ol>
<template data-ref-template>${row({ title: '', url: '', kind: 'Tutorial', weeks: '', cost: 'Free', description: '' })}</template>
<button type="button" class="btn btn--small" data-add-ref>Add a reference</button>
</form>`;
  return editorFrame({ settings, title: 'References', body, active: 'references' });
}

export function editSettingsPage({ settings, months }) {
  const body = `<form class="edit-form" data-edit-form data-endpoint="/api/settings" data-draft-key="settings">
<div class="edit-form__head"><h1 class="title">Site and months</h1>
<div class="row"><span class="data muted" data-save-status aria-live="polite"></span><button class="btn btn--primary" type="submit">Save</button></div></div>
${input('site_title', settings.site_title, { label: 'Site name', attrs: 'required' })}
${textarea('tagline', settings.tagline, { label: 'Introduction', rows: 4 })}
<div class="grid-2">${input('tempo', settings.tempo, { label: 'Project tempo (BPM)' })}${input('song_key', settings.song_key, { label: 'Project key' })}</div>
<ol class="month-list" data-months>${months.map((m) => `<li data-month="${m.n}"><h2 class="label muted">Month ${esc(m.numeral)}</h2>
${input('title', m.title, { label: 'Title' })}${textarea('goal', m.goal, { label: 'Objective', rows: 2 })}</li>`).join('')}</ol>
</form>`;
  return editorFrame({ settings, title: 'Site and months', body });
}
