// Server-rendered pages. Every value from the database goes through esc().
// The site is private: every page except the login is shown to the logged-in owner, and the week page is where the log is kept.

import { toc, chapter, month1Extras } from './guide.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
// One "Where" line: "search: …" is a YouTube search; anything else is text, with [label](https://…) as a link.
const whereItem = (line) => {
  const m = /^search:\s*(.+)$/i.exec(line);
  if (m) return `<em class="muted">search:</em> “${esc(m[1].replace(/^["“]|["”]$/g, ''))}”`;
  return esc(line).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, href) => `<a href="${href}" rel="noopener" target="_blank">${text} <span class="ext">↗</span></a>`);
};
const weekLabel = (w) => (/^\d+$/.test(w.id) ? `W${w.id}` : `Buffer ${w.id}`);
const weekHref = (w) => `/weeks/${encodeURIComponent(w.id)}`;
const STATUS = {
  done: ['tag tag--done', '● Done'],
  progress: ['tag tag--progress', '◐ In progress'],
  planned: ['tag tag--planned', '○ Planned'],
};
const statusTag = (s) => `<span class="${STATUS[s][0]}">${STATUS[s][1]}</span>`;
const SHORT_MONTH = { 1: 'Drums', 2: 'Orchestra', 3: 'Bass', 4: 'Draft', 5: 'Mix', 6: 'Finish' };
const fmtNum = (n) => (n == null || n === '' ? '—' : String(Math.round(n * 100) / 100));
const fmtDuration = (hours) => {
  const mins = Math.round(hours * 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${String(mins % 60).padStart(2, '0')}` : ''}`;
};
const fmtDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const STEP_ICON = { done: '●', later: '↺', todo: '○' };

export function layout({ title, settings, authed, active = '', body, timer = null }) {
  const nav = [['/', 'Home', 'home'], ['/weeks', 'Journal', 'journal'], ['/demos', 'Demos', 'demos'], ['/guide', 'Guide', 'guide'], ['/references', 'References', 'references']]
    .map(([href, label, key]) => `<a href="${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const timerLabel = timer ? weekLabel({ id: timer.week_id }) : '';
  return `<!doctype html>
<html lang="en" data-theme="stage">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600&family=Cormorant+Garamond:wght@500;600&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/app.css">
<script src="/static/app.js" defer></script>
</head>
<body${authed ? ' data-authed' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<nav class="wrap nav" aria-label="Main">
<a class="brand" href="/">${esc(settings.site_title)}</a>
${authed ? `<div class="timer" data-timer${timer ? ` data-started="${timer.started_at}" data-week="${esc(timer.week_id)}"` : ' hidden'}>
<span class="timer__dot" aria-hidden="true"></span>
<a class="timer__week data" data-timer-week href="${timer ? weekHref({ id: timer.week_id }) : '#'}">${esc(timerLabel)}</a>
<span class="timer__clock data" data-timer-clock>0:00:00</span>
<button type="button" class="btn btn--small" data-timer-stop>■ Stop</button>
</div>
<div class="nav__links">${nav}<button type="button" class="linklike" data-logout>Log out</button></div>` : ''}
</nav>
</header>
<main id="main">
${body}
<div class="toast" data-toast role="status" aria-live="polite"></div>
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

/** Start/stop button for the practice timer. app.js keeps its label in step with the running session. */
const timerToggle = (w, extra = '') => `<button type="button" class="btn btn--primary${extra}" data-timer-toggle data-week="${esc(w.id)}" data-week-label="${esc(weekLabel(w))}">▶ Start a session</button>`;

/**
 * A player for the versions of a demo, with any reference tracks as extra tabs.
 * Switching tabs keeps the playhead, so a demo and its reference can be compared at the same spot.
 */
function player(items, { heading = '' } = {}) {
  if (!items.length) return '';
  const data = items.map((d) => ({ id: d.id, kind: d.kind || 'demo', title: d.title, version: d.version, src: `/media/${d.file}`, duration: d.duration, peaks: safePeaks(d.peaks), notes: d.notes }));
  const lastDemo = data.map((d) => d.kind).lastIndexOf('demo');
  const start = lastDemo >= 0 ? lastDemo : 0;
  const first = data[start];
  const tabs = data.length > 1
    ? `<div class="versions__tabs" role="tablist" aria-label="Versions">${data.map((d, i) =>
      `<button type="button" role="tab" class="versions__tab${d.kind === 'reference' ? ' versions__tab--ref' : ''}" aria-selected="${i === start}" data-version="${i}">${d.kind === 'reference' ? 'REF' : esc(d.version.toUpperCase())}<span>${esc(d.title)}</span></button>`).join('')}</div>`
    : '';
  return `<section class="player-block">
${heading}
<div class="player" data-player data-current="${start}">
${tabs}
<div class="player__body">
<button type="button" class="play" data-play aria-label="Play ${esc(first.title)}">▶</button>
<div class="player__top"><p class="player__title" data-title>${esc(first.title)}</p><span class="data muted" data-time>0:00 / —</span></div>
<div class="wave" data-wave role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
</div>
<p class="player__notes muted small" data-notes>${esc(first.notes)}</p>
<audio preload="metadata" src="${esc(first.src)}"></audio>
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

// ---- Pages ----------------------------------------------------------------------------

export function homePage({ settings, months, weeks, current, steps, demos, refs, hours, timer }) {
  const month = months.find((m) => m.n === current.month);
  const idx = weeks.filter((w) => /^\d+$/.test(w.id)).findIndex((w) => w.id === current.id);
  const latest = demos[demos.length - 1];
  const done = steps.filter((s) => s.state === 'done').length;
  const stepList = steps.map((s) => `<li class="step step--${s.state}"><span aria-hidden="true">${STEP_ICON[s.state]}</span><span>${esc(s.text)}</span></li>`).join('');
  const body = `
<section class="hero wrap">
<div class="hero__text">
<p class="data muted">A 24-WEEK LOG · FL STUDIO</p>
<h1 class="display-xl">${esc(settings.site_title)}</h1>
<p class="muted measure lead">${esc(settings.tagline)}</p>
<div class="row">
<a class="btn btn--primary" href="${weekHref(current)}">Open ${esc(weekLabel(current).replace('W', 'week '))}</a>
<a class="btn" href="/guide">How the plan works</a>
</div>
</div>
<dl class="datastrip">
<div><dt>Week</dt><dd>${idx >= 0 ? idx + 1 : esc(current.id)} <small>/ 24</small></dd></div>
<div><dt>Tempo</dt><dd>${esc(settings.tempo)} <small>BPM</small></dd></div>
<div><dt>Key</dt><dd>${esc(settings.song_key)}</dd></div>
<div><dt>Logged</dt><dd>${fmtNum(hours)} <small>h</small></dd></div>
</dl>
</section>

<section id="plan" class="wrap section section--tight">
<div class="section__head"><h2 class="title">The plan</h2><span class="data muted">4–6 H A WEEK · 2 BUFFER WEEKS</span></div>
${timeline(weeks, months, current.id)}
</section>

<div class="rule">${monthHeader(month, `MONTH ${month.n} · NOW`)}</div>

<section class="wrap split section">
<article class="card">
<div class="card__head"><span class="data muted">${esc(weekLabel(current))} · ${done} / ${steps.length} DONE</span>${statusTag(current.status)}</div>
<h3 class="title"><a class="quiet" href="${weekHref(current)}">${esc(current.title)}</a></h3>
<p class="muted small">${esc(current.brief)}</p>
${stepList ? `<ul class="steps">${stepList}</ul>` : ''}
<div class="row">${timerToggle(current)}<a class="btn" href="${weekHref(current)}">Open the week</a></div>
</article>
<div>
<h3 class="label muted">Latest demo</h3>
${latest ? player([latest]) : `<div class="empty"><p class="muted small">No demo yet. Export your first MP3 and drop it on <a href="${weekHref(current)}#demos">${esc(weekLabel(current))}'s page</a>.</p></div>`}
<p class="muted small more-line"><a href="/demos">All demos →</a></p>
</div>
</section>

<section class="rule"><div class="wrap section">
<div class="section__head"><h2 class="title">References</h2><a class="more" href="/references">All references →</a></div>
${refList(refs.filter((r) => r.kind !== 'Gear').slice(0, 4))}
</div></section>`;
  return layout({ title: settings.site_title, settings, authed: true, active: 'home', body, timer });
}

export function journalPage({ settings, months, weeks, current, timer }) {
  const body = months.map((m) => {
    const ws = weeks.filter((w) => w.month === m.n);
    const extras = m.n === 1
      ? `<details class="wrap extras"><summary>Stretch goals, and the sub that follows the kick</summary><div class="extras__body">${month1Extras}</div></details>`
      : '';
    return `<div class="rule">${monthHeader(m, `MONTH ${m.n} · ${esc(weekLabel(ws[0]))}–${esc(weekLabel(ws[ws.length - 1]))}`)}
${extras}
<ol class="wrap journal">${ws.map((w) => `<li><a class="journal__row" href="${weekHref(w)}">
<span class="data muted">${esc(weekLabel(w))}</span><span class="journal__title">${esc(w.title)}</span>${statusTag(w.id === current.id && w.status === 'planned' ? 'progress' : w.status)}</a></li>`).join('')}</ol></div>`;
  }).join('');
  return layout({ title: `Journal — ${settings.site_title}`, settings, authed: true, active: 'journal', timer,
    body: `<section class="wrap section section--tight"><h1 class="display-l">Journal</h1>${timeline(weeks, months, current.id)}</section>${body}` });
}

export function weekPage({ settings, month, week, prev, next, steps, demos, sessions, monthWeeks, timer }) {
  const doneCount = steps.filter((s) => s.state === 'done').length;
  const later = steps.filter((s) => s.state === 'later');
  const ownDemos = demos.filter((d) => d.kind !== 'reference');
  const refs = demos.filter((d) => d.kind === 'reference');
  let searches = [];
  try { searches = JSON.parse(week.searches); } catch { /* ignore */ }
  const id = esc(week.id);

  const stepItem = (s) => `<li class="step step--${s.state}" data-step="${s.id}" data-state="${s.state}">
<button type="button" class="step__main" data-step-done aria-pressed="${s.state === 'done'}">
<span class="step__icon" data-step-icon aria-hidden="true">${STEP_ICON[s.state]}</span>
<span><span data-step-text>${esc(s.text)}</span>${s.kind === 'bonus' ? ' <small class="label muted">Bonus</small>' : ''}</span>
</button>
<button type="button" class="step__later" data-step-later aria-pressed="${s.state === 'later'}" aria-label="Move to the Later list: ${esc(s.text)}">↺ Later</button>
</li>`;

  const versionRow = (d) => `<li class="demo-row" data-demo="${d.id}">
<span class="tag tag--kind">${d.kind === 'reference' ? 'Ref' : 'Demo'}</span>
${d.kind === 'reference' ? '' : `<input name="version" value="${esc(d.version)}" aria-label="Version" class="short">`}
<input name="title" value="${esc(d.title)}" aria-label="Title">
<input name="notes" value="${esc(d.notes)}" aria-label="Notes on ${esc(d.title)}" placeholder="Notes on this version">
<button type="button" class="btn btn--small" data-delete-demo aria-label="Delete ${esc(d.title)}">Delete</button>
</li>`;

  const dropzone = (kind, heading, hint) => `<div class="dropzone" data-dropzone data-kind="${kind}" data-week="${id}">
<input type="file" accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac" id="drop-${kind}" class="dropzone__input">
<label for="drop-${kind}" class="dropzone__label"><b>${heading}</b><span class="muted small">${hint}</span></label>
<div class="progress" data-progress hidden><span></span></div>
<p class="data muted dropzone__status" data-drop-status aria-live="polite"></p>
</div>`;

  const body = `
<header class="month wrap">
<div class="month__numeral" aria-hidden="true">${esc(month.numeral)}</div>
<div class="month__text">
<p class="data muted"><a class="quiet" href="/weeks">MONTH ${month.n} · ${esc(month.title.toUpperCase())}</a> / ${esc(weekLabel(week))}</p>
<h1 class="display-l">${esc(week.title)}</h1>
<p class="muted measure">${esc(week.brief)}</p>
</div>
<div class="month__aside">
<label class="status-field"><span class="label muted">Status</span>
<select data-save="status" data-week="${id}">${['planned', 'progress', 'done'].map((s) => `<option value="${s}"${week.status === s ? ' selected' : ''}>${STATUS[s][1]}</option>`).join('')}</select></label>
<span class="data muted" data-save-status="status" aria-live="polite"></span>
${timerToggle(week, ' practice__toggle practice__toggle--top')}
</div>
</header>

<div class="wrap week">
<div class="week__main">
${week.why ? `<section><h2 class="label muted">Why it matters</h2><div class="prose">${paragraphs(week.why)}</div></section>` : ''}
${steps.length ? `<section class="card">
<div class="card__head"><h2 class="label muted">Steps</h2><span class="data muted" data-steps-count>${doneCount} / ${steps.length} DONE</span></div>
<p class="muted small steps__hint">Tap a step when it's done. Out of time? Send it to the <a href="/guide#later-list">Later list</a>. Core steps first, bonus if time is left.</p>
<ul class="steps steps--full steps--edit">${steps.map(stepItem).join('')}</ul>
</section>` : ''}
${week.listen_for || week.watch_out ? `<section class="pair">
${week.listen_for ? `<div class="pair__item pair__item--sub"><h2 class="label">Listen for</h2><p>${esc(week.listen_for)}</p></div>` : ''}
${week.watch_out ? `<div class="pair__item pair__item--drop"><h2 class="label">Watch out</h2><p>${esc(week.watch_out)}</p></div>` : ''}
</section>` : ''}

<section id="demos" class="audio">
<h2 class="title">Demos</h2>
${demos.length ? player(demos) : '<p class="muted small">Nothing here yet. Export an MP3 of this week\'s project and drop it below.</p>'}
${refs.length && ownDemos.length ? '<p class="muted small">Switch between your version and REF: the playhead stays put, so you can compare the same bar.</p>' : ''}
<div class="dropzones">
${dropzone('demo', `Add demo ${ownDemos.length ? `v${ownDemos.length + 1}` : 'v1'}`, 'Drop an MP3 or WAV here, or click to choose. Up to 200 MB.')}
${dropzone('reference', refs.length ? 'Add another reference' : 'Add the reference track', 'The track you compared against. It stays private, like the rest of the site.')}
</div>
${demos.length ? `<details class="manage"><summary>Rename or delete files (${demos.length})</summary>
<ul class="demo-list">${demos.map(versionRow).join('')}</ul></details>` : ''}
</section>

<section class="notes">
<div class="notes__head"><h2 class="title"><label for="notes-${id}">Notes</label></h2><span class="data muted" data-save-status="notes" aria-live="polite"></span></div>
<p class="muted small">One line on what you learned, one on what still sounds wrong. Saved as you type.</p>
<textarea id="notes-${id}" data-save="notes" data-week="${id}" rows="6" placeholder="Learned: …&#10;Still wrong: …">${esc(week.notes)}</textarea>
</section>

<p class="next muted small">${next ? `<b>Next:</b> <a href="${weekHref(next)}">${esc(weekLabel(next))}, ${esc(next.title.toLowerCase())} →</a>` : 'This is the last week of the plan.'}</p>
</div>

<aside class="week__aside">
<dl class="datastrip datastrip--compact">
<div><dt>Tempo</dt><dd>${fmtNum(week.bpm)}</dd></div>
<div><dt>Key</dt><dd>${esc(week.song_key || '—')}</dd></div>
<div><dt>Bars</dt><dd>${fmtNum(week.bars)}</dd></div>
<div><dt>Logged</dt><dd><span data-hours-display="${id}">${fmtNum(week.hours)}</span> <small>h</small></dd></div>
</dl>
<section class="practice">
<h2 class="label muted">Practice</h2>
${timerToggle(week, ' practice__toggle')}
<ul class="plainlist practice__sessions" data-sessions="${id}">${sessions.slice(0, 6).map((p) => `<li><span>${esc(fmtDay(p.started_at))}</span><span class="data">${fmtDuration((p.ended_at - p.started_at) / 3600000)}</span></li>`).join('')}</ul>
<details class="adjust"><summary class="small">Forgot the timer? Adjust the hours</summary>
<label class="field"><span class="label">Hours logged this week</span><input type="number" min="0" max="500" step="0.25" inputmode="decimal" data-save="hours" data-week="${id}" value="${week.hours ?? ''}"></label>
<span class="data muted" data-save-status="hours" aria-live="polite"></span>
</details>
</section>
${searches.length ? `<section><h2 class="label muted">Where</h2><ul class="plainlist">${searches.map((line) => `<li>${whereItem(line)}</li>`).join('')}</ul></section>` : ''}
<section><h2 class="label muted"><a class="quiet" href="/guide#later-list">Later list</a></h2>
<ul class="plainlist" data-later-list>${later.map((s) => `<li>↺ ${esc(s.text)}</li>`).join('')}</ul>
<p class="muted small" data-later-empty${later.length ? ' hidden' : ''}>Empty, and deservedly so.</p></section>
<section><h2 class="label muted">Month ${month.n}</h2><div class="timeline__weeks">${monthWeeks.map((w) =>
    `<a class="cell ${w.id === week.id ? 'is-current' : w.status === 'done' ? 'is-done' : w.status === 'progress' ? 'is-progress' : ''} ${/^\d+$/.test(w.id) ? '' : 'is-buffer'}" href="${weekHref(w)}" aria-label="${esc(weekLabel(w))}${w.id === week.id ? ', this page' : ''}">${esc(w.id)}</a>`).join('')}</div></section>
</aside>
</div>
<nav class="wrap pager data" aria-label="Weeks">${prev ? `<a href="${weekHref(prev)}">← ${esc(weekLabel(prev))}</a>` : '<span></span>'}${next ? `<a href="${weekHref(next)}">${esc(weekLabel(next))} →</a>` : ''}</nav>`;
  return layout({ title: `${weekLabel(week)} · ${week.title} — ${settings.site_title}`, settings, authed: true, active: 'journal', body, timer });
}

export function demosPage({ settings, groups, timer }) {
  const body = groups.length
    ? groups.map(({ week, demos }) => `<section class="wrap section demos-group">
<div class="section__head"><h2 class="title"><a class="quiet" href="${weekHref(week)}">${esc(weekLabel(week))} · ${esc(week.title)}</a></h2><span class="data muted">${demos.length} VERSION${demos.length > 1 ? 'S' : ''}</span></div>
${player(demos)}</section>`).join('')
    : '<p class="wrap muted">No demo yet. Each week\'s page has a spot to drop your export.</p>';
  return layout({ title: `Demos — ${settings.site_title}`, settings, authed: true, active: 'demos', timer,
    body: `<section class="wrap section section--tight"><h1 class="display-l">Demos</h1><p class="muted measure">Every export, in order, the unflattering ones included. Reference tracks stay on their week's page.</p></section>${body}` });
}

function refList(refs) {
  return `<ul class="refs">${refs.map((r) => {
    const url = safeUrl(r.url);
    const title = url ? `<a class="ref__title" href="${esc(url)}" rel="noopener" target="_blank">${esc(r.title)} <span class="ext">↗</span></a>` : `<span class="ref__title">${esc(r.title)}</span>`;
    return `<li class="ref"><div>${title}<p class="muted small">${esc(r.description)}</p></div>
<div class="ref__side">${r.kind === 'Gear' ? '' : `<span class="tag tag--kind">${esc(r.kind)}</span>`}<span class="data muted">${esc([r.weeks, r.cost].filter(Boolean).join(' · '))}</span></div></li>`;
  }).join('')}</ul>`;
}

export function referencesPage({ settings, refs, timer }) {
  const gear = refs.filter((r) => r.kind === 'Gear');
  const rest = refs.filter((r) => r.kind !== 'Gear');
  const body = `<section class="wrap section section--tight"><h1 class="display-l">References</h1>
<p class="muted measure">The manuals, tutors and instruments consulted along the way.</p></section>
<section class="wrap section section--tight"><h2 class="title">Learning</h2>${refList(rest)}</section>
${gear.length ? `<section id="gear" class="wrap section section--tight"><h2 class="title">Gear at a glance</h2>
<p class="muted measure small">Your Arturia banks play in Analog Lab, including the free Analog Lab Play. Zardonic Signature, The Witcher Tribute and Circuit Slayer fit this style best.</p>
${refList(gear)}</section>` : ''}`;
  return layout({ title: `References — ${settings.site_title}`, settings, authed: true, active: 'references', body, timer });
}

export function guidePage({ settings, timer, months, gear }) {
  const num = (i) => String(i + 1).padStart(2, '0');
  const sections = toc.map(([key, title, kicker], i) => `<section id="${key}" class="guide__chapter" aria-labelledby="${key}-h">
<header class="chapter__head"><span class="chapter__num data">${num(i)}</span><h2 class="title" id="${key}-h">${esc(title)}</h2><span class="chapter__kicker data muted">${esc(kicker)}</span></header>
<div class="chapter__body">${chapter(key, { months, gear })}</div></section>`).join('');
  const body = `<section class="wrap section section--tight"><h1 class="display-l">Guide</h1>
<p class="muted measure">How the 24 weeks work: the routine, the rules, and the words you'll meet. Each week's own steps are on its page in the <a href="/weeks">journal</a>.</p></section>
<div class="wrap guide">
<nav class="guide__toc" aria-label="Guide chapters"><ol>${toc.map(([key, title], i) => `<li><a href="#${key}" data-toc="${key}"><span class="data">${num(i)}</span>${esc(title)}</a></li>`).join('')}</ol></nav>
<div class="guide__body">${sections}</div>
</div>`;
  return layout({ title: `Guide — ${settings.site_title}`, settings, authed: true, active: 'guide', body, timer });
}

export function loginPage({ settings, next = '/' }) {
  const body = `<section class="wrap narrow section">
<p class="data muted">PRIVATE JOURNAL</p>
<h1 class="title">Log in</h1>
<p class="muted small">This journal is private. Log in to read it and keep it up to date.</p>
<form class="login-form" data-login-form data-next="${esc(next)}">${loginFields('page')}</form>
</section>`;
  return layout({ title: `Log in — ${settings.site_title}`, settings, authed: false, body });
}

export function notFoundPage({ settings, authed, timer }) {
  return layout({ title: `Not found — ${settings.site_title}`, settings, authed, timer, body: '<section class="wrap section"><h1 class="display-l">Silence</h1><p class="muted">Nothing plays at this address. <a href="/">Return to the beginning →</a></p></section>' });
}
