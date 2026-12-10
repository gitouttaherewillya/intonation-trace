// Practice mode: a piece scrolls past as sheet music and waits for each note to be played.
import { LIBRARY } from './pieces.js';
import { playSequence } from './voice.js';
import { RANGES, abcName, keyOf, loadAbcjs, noteCount, noteName, oneLine, readTargets } from './score.js';

const HOLD = 0.09;          // s a note must be heard, settled, before it counts
const REARTICULATE_DB = 6;  // a dip and rise this large marks a new bow stroke on a repeated note
const USER_KEY = 'intonation-trace-pieces';
const CLEF = { violin: '', viola: ' clef=alto', cello: ' clef=bass' };

const $ = (id) => document.getElementById(id);

function loadUserPieces() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || '[]'); } catch { return []; }
}
function saveUserPieces(pieces) {
  try { localStorage.setItem(USER_KEY, JSON.stringify(pieces)); } catch { /* storage unavailable */ }
}

export function createPractice({ settings, saveSettings, palette, centsColour, centsOff, onChange, soundOf, voiceOptions }) {
  let userPieces = loadUserPieces();
  let piece = null;
  let tune = null;
  let pieceKey = null; // { tonic, minor } from the score's K: line
  let targets = [];  // { pitches, duration, elem, skip, result: { sum, n } | null, missed }
  let index = 0;
  let playback = null; // { seq, from, raf } while Listen plays the piece
  let lastHit = null;    // the target most recently played, still collecting its intonation
  let armed = true;      // false until a repeated note has been re-articulated
  let matchSince = null;
  let hitDb = 0, minDb = 0;
  let visible = false;
  let version = 0;       // bumped on every restart, so the demo knows to start the piece again

  const range = () => RANGES[settings.instrument];
  const finished = () => targets.length > 0 && index >= targets.length;

  // ---------- picking and drawing a piece ----------

  function allPieces() {
    return [...LIBRARY[settings.instrument], ...userPieces];
  }

  function fillPicker() {
    const select = $('pieceSelect');
    select.replaceChildren();
    const group = (label, list) => {
      if (!list.length) return;
      const og = document.createElement('optgroup');
      og.label = label;
      for (const p of list) og.append(new Option(p.title, p.id));
      select.append(og);
    };
    group('Library', LIBRARY[settings.instrument]);
    group('Your pieces', userPieces);
    const chosen = allPieces().find((p) => p.id === settings.piece) || allPieces()[0];
    select.value = chosen.id;
    return chosen;
  }

  async function choose(p) {
    stopListening();
    piece = p;
    settings.piece = p.id;
    saveSettings();
    $('removePiece').hidden = !p.id.startsWith('user-');
    await render(true);
  }

  // Draws the piece on one long staff; keeps progress when redrawn (e.g. for a theme change).
  async function render(fresh) {
    if (!piece) return;
    try {
      await loadAbcjs();
    } catch (err) {
      message(err.message);
      return;
    }
    const view = $('scoreView');
    const staffwidth = Math.max(view.clientWidth - 60, noteCount(piece.abc) * 40 + 120);
    const previous = targets;
    [tune] = ABCJS.renderAbc('score', oneLine(piece.abc), {
      staffwidth,
      scale: 1.1,
      paddingleft: 16,
      paddingright: 48,
      paddingtop: 8,
      paddingbottom: 4,
      foregroundColor: palette().ink,
      selectionColor: palette().target,
      clickListener: (abcelem) => jumpTo(abcelem),
    });
    // abcjs scales with a CSS transform and clips its box, so size the box to the drawn music to let it scroll
    const drawn = $('score').querySelector('svg')?.getBoundingClientRect();
    if (drawn) Object.assign($('score').style, { overflow: 'visible', width: `${drawn.width}px`, height: `${drawn.height}px` });
    targets = readTargets(tune);
    pieceKey = keyOf(tune);
    scoreBpm = tune.metaText?.tempo ? Math.round(tune.getBpm()) : DEFAULT_BPM;
    if (fresh) chosenBpm = null; // each piece starts at its own tempo
    showTempo();
    const [lo, hi] = range();
    targets.forEach((t, i) => {
      t.skip = t.pitches.every((p) => p < lo || p > hi);
      t.result = fresh ? null : previous[i]?.result ?? null;
      t.missed = fresh ? false : previous[i]?.missed ?? false;
    });
    if (fresh) restart();
    else paint();
    const out = targets.filter((t) => t.skip).length;
    if (!targets.length) message('No notes found in this piece.');
    else if (fresh && out) message(`${out} note${out > 1 ? 's are' : ' is'} outside the ${settings.instrument}’s range and will be skipped.`);
  }

  function message(text) {
    $('practiceMsg').textContent = text;
  }

  // ---------- following the player ----------

  function restart() {
    version++;
    index = 0;
    lastHit = null;
    armed = true;
    matchSince = null;
    for (const t of targets) {
      t.result = null;
      t.missed = false;
    }
    skipUnplayable();
    message('');
    paint();
    scrollToCurrent(false);
    onChange();
  }

  function skipUnplayable() {
    while (index < targets.length && targets[index].skip) index++;
  }

  function advance(hit) {
    if (!hit) targets[index].missed = true;
    index++;
    matchSince = null;
    skipUnplayable();
    paint();
    scrollToCurrent(true);
    if (finished()) summarise();
    onChange();
  }

  // Called every analysis frame while listening, with the newest pitch sample.
  function update(sample) {
    if (!visible || !targets.length || playback) return; // the microphone would only hear the playback
    const playing = sample && sample.midi !== null ? Math.round(sample.midi) : null;

    // Keep collecting the intonation of the note just played for as long as it sounds
    if (lastHit && playing !== null && lastHit.pitches.includes(playing)) {
      lastHit.result.sum += centsOff(sample.centre);
      lastHit.result.n++;
      paintTarget(lastHit, resultColour(lastHit));
    }

    // A repeated note only counts again after the bow lifts, changes note or re-attacks
    if (!armed) {
      if (playing === null || !lastHit?.pitches.includes(playing)) {
        armed = true;
      } else {
        minDb = Math.min(minDb, sample.db);
        if (minDb <= hitDb - REARTICULATE_DB && sample.db - minDb >= REARTICULATE_DB) armed = true;
      }
    }

    if (finished()) return;
    const target = targets[index];
    if (armed && playing !== null && target.pitches.includes(playing)) {
      matchSince ??= sample.t;
      if (sample.t - matchSince >= HOLD) {
        target.result = { sum: centsOff(sample.centre), n: 1 };
        lastHit = target;
        hitDb = minDb = sample.db;
        armed = false;
        advance(true);
      }
    } else {
      matchSince = null;
    }
  }

  function summarise() {
    const played = targets.filter((t) => t.result);
    const green = played.filter((t) => Math.abs(t.result.sum / t.result.n) <= settings.tolerance).length;
    const pct = played.length ? Math.round((100 * green) / played.length) : 0;
    message(`Finished! ${green} of ${played.length} notes (${pct}%) were in the green zone. Press Restart to go again.`);
  }

  function jumpTo(abcelem) {
    stopListening();
    const i = targets.findIndex((t) => t.elem?.startChar === abcelem.startChar);
    if (i < 0 || targets[i].skip) return;
    index = i;
    matchSince = null;
    lastHit = null;
    armed = true;
    message('');
    paint();
    scrollToCurrent(true);
    onChange();
  }

  function step(delta) {
    stopListening();
    if (!targets.length) return;
    if (delta > 0 && !finished()) {
      advance(false);
      return;
    }
    let i = Math.min(index, targets.length) - 1;
    while (i >= 0 && targets[i].skip) i--;
    if (i < 0) return;
    index = i;
    targets[i].result = null;
    targets[i].missed = false;
    matchSince = null;
    lastHit = null;
    armed = true;
    message('');
    paint();
    scrollToCurrent(true);
    onChange();
  }

  // ---------- colouring the notes ----------

  const resultColour = (t) => centsColour(t.result.sum / t.result.n);

  function paintTarget(t, colour) {
    for (const g of t.elem?.abselem?.elemset || []) {
      g.style.fill = colour;
      g.querySelectorAll('path').forEach((p) => { p.style.fill = colour; });
    }
  }

  // Played notes take their intonation colour and unplayable ones go grey; a gold band marks the
  // current note. Painted in playing order so a repeat resets the notes it is about to replay.
  function paint() {
    const { muted } = palette();
    $('progress').textContent = targets.length ? `Note ${Math.min(index + 1, targets.length)} of ${targets.length}` : '';
    targets.forEach((t, i) => {
      if (t.skip) paintTarget(t, muted);
      else if (i < index) paintTarget(t, t.result ? resultColour(t) : muted);
      else paintTarget(t, '');
    });
    drawCursor();
  }

  function drawCursor(at = finished() ? -1 : index) {
    document.getElementById('scoreCursor')?.remove();
    const g = targets[at]?.elem?.abselem?.elemset?.[0];
    const svg = g?.ownerSVGElement;
    if (!svg) return;
    const box = g.getBBox();
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.id = 'scoreCursor';
    Object.entries({
      x: box.x - 6, y: 2, width: box.width + 12, height: Number(svg.getAttribute('height')) - 4,
      rx: 4, fill: palette().target, 'fill-opacity': 0.35,
    }).forEach(([k, v]) => rect.setAttribute(k, v));
    svg.insertBefore(rect, svg.firstChild);
  }

  function scrollToCurrent(smooth, at = Math.min(index, targets.length - 1)) {
    const g = targets[at]?.elem?.abselem?.elemset?.[0];
    if (!g) return;
    const view = $('scoreView');
    const x = g.getBoundingClientRect().left - view.getBoundingClientRect().left + view.scrollLeft;
    view.scrollTo({ left: Math.max(0, x - view.clientWidth * 0.3), behavior: smooth ? 'smooth' : 'auto' });
  }

  // ---------- listening to the piece ----------

  const DEFAULT_BPM = 72;
  // Metronome markings, for the tempo list and − / + steps
  const MARKINGS = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 63, 66, 69, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 126, 132, 138, 144, 152, 160, 168, 176, 184, 192, 200, 208];
  let scoreBpm = DEFAULT_BPM; // the piece's own tempo (its Q: line), or the default
  let chosenBpm = null;       // set by the player; null means the score's tempo
  const bpm = () => chosenBpm ?? scoreBpm;

  function showTempo() {
    $('tempoLabel').textContent = `${bpm()} bpm`;
    const marks = [...new Set([...MARKINGS, scoreBpm])].sort((a, b) => a - b);
    $('tempoSelect').replaceChildren(
      new Option(`Score tempo (${scoreBpm} bpm)`, ''),
      ...marks.map((m) => new Option(`${m} bpm`, m)),
    );
    $('tempoSelect').value = chosenBpm === null ? '' : String(chosenBpm);
    $('tempoReset').hidden = chosenBpm === null;
  }

  // A new tempo applies straight away: playback restarts from the note it had reached.
  function setTempo(value) {
    chosenBpm = value === null || value === scoreBpm ? null : value;
    showTempo();
    if (playback) {
      const at = playback.from + Math.max(0, playback.at);
      stopListening();
      listen(at);
    }
  }

  function stepTempo(delta) {
    const marks = [...new Set([...MARKINGS, scoreBpm])].sort((a, b) => a - b);
    const now = bpm();
    const next = delta > 0 ? marks.find((m) => m > now) : [...marks].reverse().find((m) => m < now);
    if (next) setTempo(next);
  }

  // Plays the piece from the current note (or from the top once finished) in the string voice, in the
  // chosen intonation, with the gold cursor following. Rests and note lengths come from the score.
  function toggleListen() {
    if (playback) stopListening();
    else listen();
  }

  function listen(from = finished() ? 0 : index) {
    if (!targets.length) return;
    const perWhole = 60 / bpm() / tune.getBeatLength(); // seconds per whole note
    const t0 = targets[from].start;
    const notes = targets.slice(from).map((t) => ({
      freqs: t.pitches.map((p, i) => soundOf(p, t.fifths[i])),
      start: (t.start - t0) * perWhole,
      dur: t.duration * perWhole,
    }));
    const seq = playSequence(notes, { ...voiceOptions(), onEnd: () => stopListening() });
    playback = { seq, from, notes, at: -1 };
    showListen();
    const follow = () => {
      if (!playback) return;
      const now = seq.now();
      let i = playback.at < 0 ? 0 : playback.at;
      while (i + 1 < notes.length && notes[i + 1].start <= now) i++;
      if (now >= 0 && i !== playback.at) {
        playback.at = i;
        drawCursor(from + i);
        scrollToCurrent(true, from + i);
      }
      playback.raf = requestAnimationFrame(follow);
    };
    follow();
  }

  function stopListening() {
    if (!playback) return;
    const p = playback;
    playback = null;
    cancelAnimationFrame(p.raf);
    p.seq.stop();
    drawCursor();
    scrollToCurrent(true);
    showListen();
  }

  function showListen() {
    $('listenPiece').setAttribute('aria-pressed', String(Boolean(playback)));
    $('listenPiece').querySelector('.label').textContent = playback ? 'Stop' : 'Listen';
  }

  // ---------- adding your own ----------

  function llmPrompt() {
    const inst = settings.instrument;
    const [lo, hi] = range();
    return `Please convert the attached sheet music into ABC notation (version 2.1) so I can practise it on the ${inst} with a note-following app.

Rules:
1. Reply with only the ABC, in a single code block.
2. Use these header lines: X:1, T:(title), C:(composer), M:(time signature), L:(default note length), and K:(key)${CLEF[inst]} as the last header line.
3. One melodic line only: no chords, chord symbols, lyrics or second voices. Where there are double stops or chords, keep only the top note.
4. Write every note at the pitch the ${inst} actually plays, writing out any octave signs in full.
5. Keep every note between ${noteName(lo)} and ${noteName(hi)} (${abcName(lo)} to ${abcName(hi)} in ABC). If a passage goes outside that range, move it by an octave and add a comment line starting with % saying where.
6. Leave out grace notes and ornaments such as trills; write just the main note. Ties, slurs, dynamics and articulation marks are fine.
7. Keep the key signature and every accidental exactly as written (for example F♯ rather than G♭), since the app uses the spelling to work out Pythagorean intonation.
8. Keep repeat signs (|: and :|) and first and second endings ([1 and [2) as written rather than writing the repeats out.
9. Don't guess: if part of the music is unclear, add a % comment saying so.`;
  }

  // Parses pasted ABC and reports what the app will make of it.
  function check(text) {
    if (!/^\s*X:/m.test(text) || !/^K:/m.test(text)) {
      return { ok: false, text: 'This doesn’t look like ABC notation yet: it should start with header lines such as X:1, T:, M:, L: and K:.' };
    }
    const [t] = ABCJS.renderAbc('abcScratch', oneLine(text));
    const found = readTargets(t);
    if (!found.length) return { ok: false, text: 'No notes were found in this ABC.' };
    const [lo, hi] = range();
    const pitches = found.flatMap((f) => f.pitches);
    const out = found.filter((f) => f.pitches.every((p) => p < lo || p > hi)).length;
    const title = (text.match(/^T:(.*)$/m)?.[1] || 'Untitled piece').trim();
    let report = `“${title}”: ${found.length} notes, ${noteName(Math.min(...pitches))} to ${noteName(Math.max(...pitches))}. `;
    report += out
      ? `${out} note${out > 1 ? 's are' : ' is'} outside the ${settings.instrument}’s range (${noteName(lo)}–${noteName(hi)}) and will be skipped.`
      : `All within the ${settings.instrument}’s range.`;
    const warnings = (t.warnings || []).map((w) => w.replace(/<[^>]*>/g, ''));
    if (warnings.length) report += ` The notation has ${warnings.length} problem${warnings.length > 1 ? 's' : ''}; the first is: ${warnings[0]}`;
    return { ok: true, title, text: report };
  }

  async function openDialog() {
    try {
      await loadAbcjs();
    } catch (err) {
      message(err.message);
      return;
    }
    $('promptText').textContent = llmPrompt();
    $('abcInput').value = '';
    $('abcCheck').textContent = '';
    $('savePiece').disabled = true;
    $('addDialog').showModal();
  }

  function onAbcInput() {
    const text = $('abcInput').value;
    if (!text.trim()) {
      $('abcCheck').textContent = '';
      $('savePiece').disabled = true;
      return;
    }
    const result = check(text);
    $('abcCheck').textContent = result.text;
    $('abcCheck').classList.toggle('bad', !result.ok);
    $('savePiece').disabled = !result.ok;
  }

  async function savePiece() {
    const text = $('abcInput').value;
    const result = check(text);
    if (!result.ok) return;
    const p = { id: `user-${Date.now()}`, title: result.title, abc: text };
    userPieces.push(p);
    saveUserPieces(userPieces);
    $('addDialog').close();
    settings.piece = p.id;
    await choose(fillPicker());
  }

  async function removePiece() {
    if (!piece?.id.startsWith('user-')) return;
    if (!confirm(`Remove “${piece.title}” from your pieces?`)) return;
    userPieces = userPieces.filter((p) => p.id !== piece.id);
    saveUserPieces(userPieces);
    settings.piece = '';
    await choose(fillPicker());
  }

  $('pieceSelect').addEventListener('change', () => choose(allPieces().find((p) => p.id === $('pieceSelect').value)));
  $('restartPiece').addEventListener('click', () => { stopListening(); restart(); });
  $('listenPiece').addEventListener('click', toggleListen);
  $('tempoDown').addEventListener('click', () => stepTempo(-1));
  $('tempoUp').addEventListener('click', () => stepTempo(1));
  $('tempoSelect').addEventListener('change', () => setTempo($('tempoSelect').value ? Number($('tempoSelect').value) : null));
  $('tempoReset').addEventListener('click', () => setTempo(null));
  $('prevNote').addEventListener('click', () => step(-1));
  $('skipNote').addEventListener('click', () => step(1));
  $('addPiece').addEventListener('click', openDialog);
  $('removePiece').addEventListener('click', removePiece);
  $('abcInput').addEventListener('input', onAbcInput);
  $('abcFile').addEventListener('change', async () => {
    const file = $('abcFile').files[0];
    if (!file) return;
    $('abcInput').value = await file.text();
    $('abcFile').value = '';
    onAbcInput();
  });
  $('copyPrompt').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(llmPrompt());
      $('copyPrompt').textContent = 'Copied';
    } catch {
      $('copyPrompt').textContent = 'Select the text below to copy';
    }
    setTimeout(() => { $('copyPrompt').textContent = 'Copy prompt'; }, 2000);
  });
  $('savePiece').addEventListener('click', savePiece);
  $('cancelPiece').addEventListener('click', () => $('addDialog').close());

  return {
    async show(on) {
      if (!on) stopListening();
      visible = on;
      $('practice').hidden = !on;
      if (on && !piece) await choose(fillPicker());
      else if (on) scrollToCurrent(false);
    },
    get active() { return visible && targets.length > 0; },
    get version() { return version; },
    update,
    restart,
    step,
    // The note being waited for, for the pitch chart
    targetPitches: () => (visible && !finished() && targets[index] ? targets[index].pitches : null),
    // The piece's range (playable notes), so the pitch chart can zoom to it
    range() {
      if (!visible) return null;
      const pitches = targets.filter((t) => !t.skip).flatMap((t) => t.pitches);
      if (!pitches.length) return null;
      let lo = Math.min(...pitches) - 2, hi = Math.max(...pitches) + 2;
      const short = 15 - (hi - lo);
      if (short > 0) { lo -= Math.floor(short / 2); hi += Math.ceil(short / 2); }
      return [lo, hi];
    },
    // The rest of the piece as [midi, beats] for the demo to play, from the current note
    demoNotes: () => (visible && targets.some((t) => !t.skip) ? targets.filter((t) => !t.skip).map((t) => [t.pitches[0], Math.max(0.8, t.duration * 4), t.fifths[0]]) : null),
    // The key of the piece being practised
    key: () => (visible && targets.length ? pieceKey : null),
    // How the score writes pitch `m` if it is the note being waited for or the one just played, else null
    spelling(m) {
      if (!visible) return null;
      for (const t of [finished() ? null : targets[index], lastHit]) {
        const i = t ? t.pitches.indexOf(m) : -1;
        if (i >= 0) return t.fifths[i];
      }
      return null;
    },
    async instrumentChanged() {
      if (visible) await choose(fillPicker());
      else piece = null;
    },
    rerender: () => render(false),
  };
}
