// The guide's general chapters: fixed text from the 24-week plan, written as trusted HTML.
// Anything that comes from the database (months, gear) is escaped.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const toc = [
  ['how-to-use', 'How to use this guide', 'The route'],
  ['sound', 'The Apashe sound in a nutshell', 'Two worlds'],
  ['routine', 'Weekly routine', '4–6 hours'],
  ['later-list', 'Core, bonus and the Later list', 'Finished or not'],
  ['rules', 'Rules of thumb', 'Five habits'],
  ['settings', 'Project settings', '145 · Dm'],
  ['warm-up', 'Daily keyboard warm-up', '10–15 min'],
  ['month-1', 'Month 1: stretch goals and the sub', 'If a week feels easy'],
  ['gear', 'Gear at a glance', 'Your packs'],
  ['glossary', 'Glossary', '12 words'],
  ['after', 'After week 24', 'Keep going'],
];

/* ---------- Small visual pieces ---------- */

// One octave and a bit, C to E. Black keys sit after these white-key indexes.
const WHITES = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C', 'D', 'E'];
const BLACKS = [[0, 'C#'], [1, 'D#'], [3, 'F#'], [4, 'G#'], [5, 'Bb'], [7, 'C#'], [8, 'D#']];

/** A small piano keyboard with the scale's keys lit. `on` lists white/black indexes, `accent` the black index to mark. */
function keyboard({ name, notes, whites, blacks, accent }) {
  const w = WHITES.map((n, i) => {
    const lit = whites.includes(i);
    const root = lit && n === 'D';
    return `<span class="key${lit ? ' is-on' : ''}${root ? ' is-root' : ''}">${lit ? `<b>${n}</b>` : ''}</span>`;
  }).join('');
  const b = BLACKS.map(([after, n]) => {
    const lit = blacks.includes(after);
    const cls = `key key--black key--after-${after}${lit ? ' is-on' : ''}${accent === after ? ' is-accent' : ''}`;
    return `<span class="${cls}">${lit ? `<b>${n}</b>` : ''}</span>`;
  }).join('');
  return `<figure class="scale">
<figcaption><span class="label">${name}</span> <span class="data muted">${notes}</span></figcaption>
<div class="keys" role="img" aria-label="${name}: ${notes}"><div aria-hidden="true" class="keys__inner">${w}${b}</div></div>
</figure>`;
}

/** A chord progression as a row of chord blocks. `accent` marks the chord that needs the raised C#. */
function progression(chords, numerals, mood, accent = -1) {
  return `<li class="prog">
<ol class="prog__chords" aria-label="${chords.join(', ')}">${chords.map((c, i) =>
    `<li class="chord${i === accent ? ' chord--accent' : ''}"><b>${c}</b><span>${numerals[i]}</span></li>`).join('')}</ol>
<p class="small muted">${mood}</p></li>`;
}

/** One bar of halftime in 16 steps: kick hits and the sub that rings from each kick until just before the next. */
function subPattern() {
  const kick = 'K.....K.........';
  const sub = 'D====.D=======..';
  const cells = (row, on, ring) => [...row].map((c, i) =>
    `<span class="seq__cell${c === on ? ' is-hit' : ''}${c === ring ? ' is-ring' : ''}${i % 4 === 0 ? ' is-beat' : ''}">${c === on ? on : ''}</span>`).join('');
  return `<figure class="seq">
<div class="seq__grid" role="img" aria-label="One bar of halftime in 16 steps. The kick hits on steps 1 and 7. The sub starts a D on each kick and rings until just before the next one.">
<span class="seq__name label" aria-hidden="true">Kick</span><div class="seq__row seq__row--kick" aria-hidden="true">${cells(kick, 'K')}</div>
<span class="seq__name label" aria-hidden="true">Sub</span><div class="seq__row seq__row--sub" aria-hidden="true">${cells(sub, 'D', '=')}</div>
</div>
<figcaption class="small muted">One bar of halftime: a kick, and a sub that rings until just before the next kick. Kick and sub may sound muddy or boomy together. That's expected: shorten the kick's tail for now, and fix it properly with sidechaining in <a href="/weeks/19">week 19</a>.</figcaption>
</figure>`;
}

/* ---------- Month 1 extras: also shown under Month I in the journal ---------- */

export const month1Extras = `
<p class="label muted">Stretch goals, if a week feels easy</p>
<ul class="tiles tiles--3">
<li class="tile"><b class="tile__head">Add a sine sub</b><span>One oscillator in Vital or 3x Osc, following the kick. A preview of <a href="/weeks/9">week 9</a>.</span></li>
<li class="tile"><b class="tile__head">Play your chords</b><span>Play your <a href="/guide#warm-up">warm-up chords</a> over the loop on a simple pad.</span></li>
<li class="tile"><b class="tile__head">Read ahead</b><span>Finished early? Start the next week's "Where" material instead of polishing.</span></li>
</ul>
<p class="label muted">How to write the sub that follows the kick</p>
<ol class="tiles tiles--3">
<li class="tile"><b class="tile__head">Note</b><span class="tile__big data">D ≈ 73 Hz</span><span>Put a D on the sine sub every time the kick hits, about two octaves below middle D. The D an octave lower (around 37 Hz) is the true sub range, but it's hard to hear on headphones and small speakers. FL numbers octaves differently from other software, so find the note by ear or by its frequency.</span></li>
<li class="tile"><b class="tile__head">Length</b><span class="tile__big data">until the next kick</span><span>Let each note ring until just before the next kick, so every kick starts with a fresh hit. A sub held over several kicks sounds like a drone instead of a groove.</span></li>
<li class="tile"><b class="tile__head">Next step</b><span class="tile__big data">D → Bb → F → C</span><span>Once your warm-up chords are going, change the sub's note to each chord's root. That's a basic bassline.</span></li>
</ol>
${subPattern()}`;

export const glossary = [
  ['Halftime', 'A groove where the snare hits once per bar (beat 3), so a fast tempo feels half as fast and heavy'],
  ['Ostinato', 'A short musical pattern repeated over and over to drive energy'],
  ['Stab', 'A short, loud, punchy chord hit'],
  ['Call and response', 'One sound plays a phrase (call) and another answers it (response)'],
  ['Reese', 'A dark bass made from detuned saw waves that phase against each other'],
  ['Resampling', 'Recording a sound to audio so you can chop, reverse or process it further'],
  ['Bus', 'A Mixer track that groups several tracks so you can process them together'],
  ['Sidechain', 'Using one sound (usually the kick) to control the volume of another'],
  ['Gain staging', 'Setting levels at each stage so nothing clips and plugins work in their sweet spot'],
  ['High-pass filter', 'Removes frequencies below a set point'],
  ['LUFS', 'A measure of perceived loudness, used to compare tracks and masters'],
  ['Ear candy', 'Small, short details that reward attentive listening and keep interest'],
];

/* ---------- Chapters ---------- */

// What each month leaves you with, and the week it lands.
const MILESTONES = {
  1: ['4', 'A heavy 8-bar halftime loop'],
  2: ['8', 'A 30-second cinematic intro'],
  3: ['12', 'An 8-bar call-and-response drop'],
  4: ['15', 'A full rough draft, about 3 minutes'],
  5: ['20', 'A clean mix, exported v1 to v4'],
  6: ['24', 'Mastered, plus two more tracks'],
};

const howToUse = ({ months }) => `
<p class="lede">From loose loops to a finished, mastered Apashe-style track in <b>24 weeks plus 2 buffer weeks</b>, with a rough full draft by week 15.</p>
<ol class="route">${months.map((m) => {
    const [week, what] = MILESTONES[m.n] || ['', ''];
    const buffer = m.n === 2 ? 'A' : m.n === 4 ? 'B' : '';
    return `<li class="route__month">
<span class="route__numeral" aria-hidden="true">${esc(m.numeral)}</span>
<span class="route__title">${esc(m.title)}</span>
<a class="route__goal" href="/weeks/${week}"><span class="data">W${week}</span> ${what}</a>
${buffer ? `<a class="route__buffer data" href="/weeks/${buffer}">+ Buffer ${buffer}</a>` : ''}</li>`;
  }).join('')}</ol>
<p class="label muted">Every week's page has</p>
<ol class="anatomy">
<li><b>Goal</b><span>what you make</span></li>
<li><b>Why</b><span>why it matters</span></li>
<li><b>Steps</b><span>core first, bonus if time is left</span></li>
<li><b>Listen for</b><span>what to hear</span></li>
<li><b>Watch out</b><span>the trap to avoid</span></li>
<li><b>Where</b><span>what to watch or read</span></li>
</ol>`;

const sound = () => `
<div class="worlds">
<section class="world world--orch" aria-labelledby="world-orch">
<p class="label" id="world-orch">Orchestra</p>
<p class="world__line">Huge, reverberant, cinematic</p>
<ul class="chips"><li>brass stabs</li><li>string ostinatos</li><li>choirs</li><li>taiko</li></ul>
</section>
<span class="worlds__vs" aria-hidden="true">×</span>
<section class="world world--drop" aria-labelledby="world-drop">
<p class="label" id="world-drop">Electronic</p>
<p class="world__line">Dry, tight, aggressive</p>
<ul class="chips"><li>heavy bass</li><li>halftime trap</li><li>dubstep drums</li></ul>
</section>
</div>
<blockquote class="pull"><p><b>Contrast is the trick.</b> Most of the impact comes from the switch between the two, not from either side alone.</p></blockquote>
<p class="label muted">Space for each layer</p>
<figure class="bands">
<div class="bands__row" role="img" aria-label="The sub owns the lows, the orchestra owns the mids and highs, and the drums cut through everything.">
<div aria-hidden="true" class="bands__inner">
<span class="band band--sub"><b>Lows</b>the sub</span>
<span class="band band--orch"><b>Mids</b>the orchestra</span>
<span class="band band--orch band--high"><b>Highs</b>the orchestra</span>
<span class="band band--drums"><b>Drums</b>cut through everything</span>
</div></div>
</figure>
<div class="aside-note"><p><b>Minor keys and tension:</b> harmonic minor, power chords, and short motifs that repeat and grow. <a href="#warm-up">Your daily warm-up</a> drills exactly this.</p></div>`;

const routine = () => `
<ol class="sessions">
<li class="session"><span class="session__time data">1 h</span><b class="session__name">Learn</b><span>Watch or read the material in the "Where" line. Take notes in your own words.</span></li>
<li class="session session--main"><span class="session__time data">2–3 h</span><b class="session__name">Build</b><span>Build the mini project. Save it as <code>W##_name.flp</code>.</span></li>
<li class="session"><span class="session__time data">1 h</span><b class="session__name">Compare</b><span>Put it next to a reference track at the same volume, fix one thing, then export an MP3.</span></li>
<li class="session session--log"><span class="session__time data">2 lines</span><b class="session__name">Log</b><span>One line on what you learned, one on what still sounds wrong.</span></li>
</ol>
<p class="label muted">On each week's page</p>
<ul class="onsite">
<li><span class="onsite__icon" aria-hidden="true">▶</span>Start the timer when you sit down</li>
<li><span class="onsite__icon" aria-hidden="true">♪</span>Upload the MP3 as a demo</li>
<li><span class="onsite__icon onsite__icon--sub" aria-hidden="true">R</span>Upload the reference you compared against</li>
<li><span class="onsite__icon" aria-hidden="true">✎</span>Write the two lines in the notes</li>
</ul>`;

const laterList = () => `
<blockquote class="pull"><p>Each week ends on schedule, <b>finished or not.</b> These rules keep that from leaving gaps.</p></blockquote>
<ol class="flow">
<li class="flow__step"><span class="flow__icon" aria-hidden="true">○</span><b>Core first</b><span>Later weeks build on it, so finish it even if it's rough. An ugly version counts.</span></li>
<li class="flow__step"><span class="flow__icon" aria-hidden="true">+</span><b>Bonus if time is left</b><span>Bonus steps are optional. No time? Send them to the Later list and move on.</span></li>
<li class="flow__step"><span class="flow__icon flow__icon--later" aria-hidden="true">↺</span><b>Later list</b><span>For each item: the week, what you skipped, and one line on why ("no time", "didn't understand X").</span></li>
<li class="flow__step"><span class="flow__icon flow__icon--buffer" aria-hidden="true">⇥</span><b>Buffer weeks clear it</b><span>After <a href="/weeks/A">week 8</a> and <a href="/weeks/B">week 16</a>, pick the 2–3 items the next month needs most.</span></li>
</ol>
<div class="stuck">
<span class="stuck__big data">30 min</span>
<p><b>Stuck on core?</b> Give it 30 minutes with a tutorial. Still stuck? Do the simplest version that works, note the problem on the Later list, and move on.</p>
</div>
<p class="small muted">On this site, tap <b>↺ Later</b> on a step and it joins that week's Later list. Add the "why" to the week's notes.</p>`;

const rules = () => `
<ul class="rules">
<li class="rule-card"><b class="rule-card__head">Finish, don't polish.</b><span>A rough finished project teaches more than a perfect unfinished one. If a week runs over, move on.</span></li>
<li class="rule-card"><b class="rule-card__head">Reference constantly.</b><span>Drop an Apashe track into the Playlist, route it to its own Mixer track, turn it down to match your track's loudness, and compare.</span></li>
<li class="rule-card"><b class="rule-card__head">Match volume before judging.</b><span>Louder always sounds better, so a fair comparison needs equal levels.</span></li>
<li class="rule-card"><b class="rule-card__head">Take breaks.</b><span>Your ears get used to a sound after 20–30 minutes. Short breaks keep your judgment honest.</span></li>
<li class="rule-card rule-card--wide"><b class="rule-card__head">Know your FL edition.</b>
<span>You have <b>FL Studio 20 Producer Edition</b>. It covers everything here except Gross Beat and NewTone (Signature Bundle and up), so weeks <a href="/weeks/3">3</a> and <a href="/weeks/16">16</a> use Producer tools instead. Updates are free for life: install the latest FL Studio from your Image-Line account for the newest Piano roll tools.</span>
<ul class="chips"><li class="chip--yes">Producer Edition</li><li class="chip--no">no Gross Beat</li><li class="chip--no">no NewTone</li></ul></li>
</ul>
<p class="small muted"><i>search:</i> in a week's "Where" box means type that phrase into YouTube. On this site, those lines open the search for you.</p>`;

const settings = () => `
<dl class="datastrip datastrip--3">
<div><dt>Tempo</dt><dd>145 BPM<small>or the BPM of your week 1 track. Feels like 72–73 in halftime: slow and heavy.</small></dd></div>
<div><dt>Key</dt><dd>D minor<small>natural or harmonic</small></dd></div>
<div><dt>Fixed for</dt><dd>W1–W22<small>other tempos and keys from week 23</small></dd></div>
</dl>
<p class="label muted">Why fixed: the parts snap together</p>
<ol class="assemble">
<li><a href="/weeks/4"><span class="data">W4</span> drums</a></li>
<li><a href="/weeks/8"><span class="data">W8</span> intro</a></li>
<li><a href="/weeks/12"><span class="data">W12</span> drop</a></li>
<li class="assemble__result"><a href="/weeks/15"><span class="data">W15</span> first draft</a></li>
</ol>
<p class="small muted">Same tempo and key means they fit together with no rework.</p>`;

const warmUp = () => `
<div class="scales">
${keyboard({ name: 'D natural minor', notes: 'D E F G A Bb C', whites: [1, 2, 3, 4, 5, 7, 8], blacks: [5] })}
${keyboard({ name: 'D harmonic minor', notes: 'D E F G A Bb C#', whites: [1, 2, 3, 4, 5, 8], blacks: [5, 7], accent: 7 })}
</div>
<p class="small muted">Play each scale with each hand. Then the progressions as simple chords: left hand on the root, right hand on the triad.</p>
<ul class="progs">
${progression(['Dm', 'Bb', 'F', 'C'], ['i', 'VI', 'III', 'VII'], 'Epic and sad.')}
${progression(['Dm', 'Gm', 'A', 'Dm'], ['i', 'iv', 'V', 'i'], 'Dramatic and classical. The A major uses the C# from harmonic minor.', 2)}
${progression(['Dm', 'Bb', 'Gm', 'A'], ['i', 'VI', 'iv', 'V'], 'Tension that builds into a drop.', 3)}
</ul>
<div class="aside-note"><p>Once they feel easy, play them in time with your current week's drum loop. By <a href="/weeks/5">week 5</a> you'll know these chords by hand, so month 2 is for writing, not finding notes.</p></div>`;

const gear = ({ gear: items = [] }) => `
<p class="measure">Your Arturia banks play in Analog Lab, including the free Analog Lab Play. <b>Zardonic Signature, The Witcher Tribute and Circuit Slayer</b> fit this style best.</p>
<ul class="gear">${items.map((g) => {
    const star = /Zardonic|Witcher|Circuit/.test(g.title);
    const name = g.url ? `<a href="${esc(g.url)}" rel="noopener">${esc(g.title)}</a>` : esc(g.title);
    return `<li class="gear__item${star ? ' is-star' : ''}"><b>${name}</b><span class="data muted">${esc(g.weeks)}</span><span class="small">${esc(g.description)}</span></li>`;
  }).join('')}</ul>
<p class="small"><a href="/references#gear">Gear and learning links in References →</a></p>`;

const glossaryChapter = () => `
<dl class="glossary">${glossary.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>`;

const after = () => `
<ul class="after">
<li><span class="after__big data">1 track</span><b>Share it for feedback</b><span class="small muted">r/edmproduction feedback threads, Discord producer servers</span></li>
<li><span class="after__big data">1 drop / month</span><b>Recreate an Apashe drop by ear</b><span class="small muted">The week 1 exercise, for good</span></li>
<li><span class="after__big data">1 track / 2–3 wks</span><b>Keep finishing</b><span class="small muted">Templates and presets make it faster each time</span></li>
</ul>`;

const RENDER = {
  'how-to-use': howToUse,
  sound,
  routine,
  'later-list': laterList,
  rules,
  settings,
  'warm-up': warmUp,
  'month-1': () => month1Extras,
  gear,
  glossary: glossaryChapter,
  after,
};

/** The HTML of one chapter. `ctx` holds { months, gear } from the database. */
export const chapter = (key, ctx) => RENDER[key](ctx);
