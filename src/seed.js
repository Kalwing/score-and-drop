// First-run content, taken from the 24-week plan. Edit it afterwards in the site's editor.

export const settings = {
  site_title: 'Score & Drop',
  tagline: "An account, kept weekly, of learning to compose dark, cinematic bass music in FL Studio. Six movements: percussion, orchestra, bass, a first complete work, its mix, and at last a voice of one's own. Every export is published here — the triumphs and, in fairness to you, the rest.",
  tempo: '145',
  song_key: 'D minor',
  start_date: '2026-12-01',
};

export const months = [
  [1, 'I', 'Drums and halftime groove', 'The objective: a halftime beat at 140–150 BPM heavy enough to stand on its own, with no orchestra to hide behind.'],
  [2, 'II', 'Orchestral writing', 'The objective: a dark, epic thirty-second orchestral intro that remains convincing on free libraries.'],
  [3, 'III', 'Bass sound design', 'The objective: bass presets of your own, and a first eight-bar drop in which orchestra and bass trade punches.'],
  [4, 'IV', 'A first full track', 'The objective: a complete, roughly three-minute track. It will sound unmixed, and that is entirely the point.'],
  [5, 'V', 'Mixing the draft', 'The objective: a clean mix — a punchy kick, a clear sub, and brass that sits above the bass rather than quarrelling with it.'],
  [6, 'VI', 'Finishing, and a sound of your own', 'The objective: the first track finished and mastered, two more written faster, and one sound that is yours rather than borrowed.'],
];

// [id, month, position, title, brief]
export const weeks = [
  ['1', 1, 1, 'Copy an Apashe drop by ear', 'Eight bars of drums from an Apashe drop, transcribed by ear, each voice on its own Mixer track and rendered to MP3.'],
  ['2', 1, 2, 'Layered kicks and snares', 'Three layered kicks and three layered snares, each consolidated to a single audio file.'],
  ['3', 1, 3, 'Make the groove feel human', 'The week 1 beat given velocity ramps on the hats, ghost snares, swing, two fills and a snare roll.'],
  ['4', 1, 4, 'Trap drums and orchestral percussion', 'An eight-bar loop layering trap drums with taiko, timpani and cymbal swells, all on one drum bus.'],
  ['5', 2, 5, 'Minor scales and tension', 'Four dark progressions played on the keyboard, then an eight-bar string melody in D harmonic minor.'],
  ['6', 2, 6, 'Strings: pads and ostinatos', 'One progression set for strings: long-note pads beneath a staccato ostinato.'],
  ['7', 2, 7, 'Brass stabs and choir', 'French horn and trombone stabs, with a choir layer above them.'],
  ['8', 2, 8, 'A thirty-second cinematic intro', 'Strings, brass, choir and taiko together, in a single thirty-second intro.'],
  ['A', 2, 9, 'Buffer week A', 'Two or three items cleared from the Later list, beginning with anything month 3 depends on.'],
  ['9', 3, 10, 'Sub bass and 808 slides', 'A clean sine sub with a punchy pitch envelope, and a four-bar 808 line with slides.'],
  ['10', 3, 11, 'The reese bass', 'A dark reese bass laid beneath the month 2 intro.'],
  ['11', 3, 12, 'Growls, distortion and resampling', 'Three growl or wobble basses saved as presets, then resampled to audio and chopped.'],
  ['12', 3, 13, 'Call-and-response drop', 'An eight-bar drop: a brass hit states the call, a bass growl answers, the sub holds the floor.'],
  ['13', 4, 14, 'Map a reference track', 'An Apashe track mapped in the Playlist, a marker at every section change, saved as a template.'],
  ['14', 4, 15, 'Build-up and transitions', 'An eight-bar build into the week 12 drop, with a reversed orchestral swell.'],
  ['15', 4, 16, 'Draft 1, the full track', 'A rough but complete track on the week 13 template. Arrangement only; mixing is forbidden.'],
  ['16', 4, 17, 'Operatic vocal hook', 'An operatic or choir vocal hook, sliced and pitched, for the drop.'],
  ['B', 4, 18, 'Buffer week B', 'Draft 1 complete from start to finish and saved as draft1_final.flp. Mixing may wait one more week.'],
  ['17', 5, 19, 'Routing and gain staging', 'Draft 1 routed into buses and balanced with faders alone; its ten worst problems listed. Export v1.'],
  ['18', 5, 20, 'EQ and low-end carving', 'High-passes everywhere but the bass, room carved between brass and mid bass. Export v2.'],
  ['19', 5, 21, 'Sidechain compression', 'Bass and orchestra buses ducked to the kick and snare, then an automation pass. Export v3.'],
  ['20', 5, 22, 'Space and contrast', 'A vast reverb in the intro that vanishes on the first beat of the drop. Export v4.'],
  ['21', 6, 23, 'A different drop 2, plus ear candy', 'Drop 2 built from the best week 17 idea, then a pass devoted solely to ear candy.'],
  ['22', 6, 24, 'Master and check on every speaker', 'The track mastered, rendered to WAV and MP3, and heard on phone, earbuds and car.'],
  ['23', 6, 25, 'A new track in one week', 'Track 2, finished in a single week from the week 20 intro.'],
  ['24', 6, 26, 'Your own twist', 'A track built around a sound Apashe does not use.'],
];

export const week1 = {
  why: 'Transcription educates the ear faster than any tutorial. You will discover that the drums are simpler than they sound: their weight comes from the choice of sound and the space around it, not from busy patterns.',
  listen_for: 'The places where the kick declines to play. Silence around the snare is what makes it land.',
  watch_out: 'The pursuit of the exact samples. This week concerns rhythm; matters of timbre are adjourned to week 2.',
  bars: 8,
  steps: [
    'Place the reference in the Playlist and match the project tempo to it (tap tempo, or align the bars with the grid)',
    'Loop eight bars of the drop and listen in strata: the kick alone, then the snare, then hats and percussion',
    'Write each part in the Channel Rack or Piano roll. In halftime at 140–150 BPM, the snare falls on beat 3',
    'Select every drum channel and press Ctrl+L, granting each its own Mixer track',
    'Render to MP3 and set it beside the original, without mercy',
  ],
  searches: ['FL Studio beginner tutorial', 'halftime dubstep drums FL Studio'],
};

// [title, url, kind, weeks, cost, description]
export const references = [
  ['FL Studio online manual', 'https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/', 'Manual', 'W1–W24', 'Free', 'The authority on every stock plugin and feature.'],
  ['musictheory.net', 'https://www.musictheory.net/lessons', 'Tutorial', 'W5', 'Free', 'Scales, chords and intervals, set out with admirable patience.'],
  ['Hooktheory', 'https://www.hooktheory.com/theorytab', 'Reference', 'W5', 'Free / paid', 'Chord progressions from real songs.'],
  ['Vital', 'https://vital.audio', 'Tool', 'W9–W11', 'Free tier', 'A wavetable synthesiser for bass design; the thrifty alternative to Serum.'],
  ['Spitfire LABS', 'https://labs.spitfireaudio.com', 'Tool', 'W4, W6–W8', 'Free', 'Strings, brass, choir and percussion, at the agreeable price of nothing.'],
  ['Syntorial', 'https://www.syntorial.com', 'Tutorial', 'W9', 'Free lessons', 'Synthesis taught by ear, one control at a time.'],
  ['Youlean Loudness Meter', 'https://youlean.co/youlean-loudness-meter/', 'Tool', 'W22', 'Free', 'LUFS and true peak, measured honestly.'],
];
