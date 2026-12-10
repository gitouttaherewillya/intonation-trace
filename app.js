import { createDetector } from './pitch.js';
import { createPractice } from './practice.js';
import { createBody, playSequence } from './voice.js';
import { createDrone } from './drone.js';
import { ALL_KEYS, SYSTEMS, SYSTEM_NAMES, fifthsInKey, keyFor, keyName, keyValue, offset, parseKey, pitchClassOf, spell } from './intonation.js';

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const INSTRUMENTS = {
  violin: [55, 62, 69, 76], // G3 D4 A4 E5
  viola: [48, 55, 62, 69],  // C3 G3 D4 A4
  cello: [36, 43, 50, 57],  // C2 G2 D3 A3
};
const DEFAULTS = { instrument: 'violin', ref: 440, tuning: 'pure', tolerance: 5, window: 8, gate: -55, autoStop: 10, recordTakes: false, mode: 'trace', piece: '', system: 'equal', key: '-1', droneNote: null, droneMinutes: 6, droneFifth: false };
const STORAGE_KEY = 'intonation-trace-settings';
const BUF_SIZE = 2048;
const MAX_FREQ = 2600;
const MIN_CLARITY = 0.8;
const VIBRATO_WINDOW = 0.36; // s, about two vibrato cycles
const ONSET_SETTLE = 0.045; // s, one analysis window
const RIGHT_GUTTER = 92; // px kept free on the right of each chart for live labels
// px of piano keyboard on the left of the pitch chart; twice as wide in drone mode, where it is for tapping
let KEYS_W = 46;
let BLACK_KEY_W = 28;

const $ = (id) => document.getElementById(id);
const settings = loadSettings();

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}
function saveSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
}

// ---------- music helpers ----------

const freqToMidi = (f) => 69 + 12 * Math.log2(f / settings.ref);
const midiToFreq = (m) => settings.ref * 2 ** ((m - 69) / 12);
const pitchClass = (m) => ((m % 12) + 12) % 12;
const octaveOf = (m) => Math.floor(m / 12) - 1;
const isBlack = (m) => [1, 3, 6, 8, 10].includes(pitchClass(m));

// ---------- intonation ----------

// The key notes are judged in: the score's when practising a piece, otherwise the one picked.
const pickedKey = () => parseKey(settings.key);
const currentKey = () => practice.key() ?? pickedKey();

// Where note `m` should sit, in cents from equal temperament, under an intonation system. The score's
// spelling of the note is used when there is one (F♯ and G♭ differ in Pythagorean intonation).
function targetOffset(m, system = settings.system) {
  return offset(system, currentKey(), pitchClass(m), practice.spelling(m));
}

// Cents sharp (+) or flat (−) of where the nearest note should be.
function centsOff(midi) {
  const m = Math.round(midi);
  return (midi - m) * 100 - targetOffset(m);
}

// The note's name as the key (or the score) spells it: G♯ in A major, A♭ in F minor.
const spellNote = (m) => spell(practice.spelling(m) ?? fifthsInKey(currentKey(), pitchClass(m)));

// Open strings, either tuned in pure 3:2 fifths from the A string (as string players tune) or equal tempered.
function openStrings() {
  const notes = INSTRUMENTS[settings.instrument];
  const a = notes.find((m) => pitchClass(m) === 9);
  return notes.map((note) => {
    const freq = settings.tuning === 'pure' ? midiToFreq(a) * 1.5 ** ((note - a) / 7) : midiToFreq(note);
    return { note, freq, midi: freqToMidi(freq) };
  });
}

// The pitch chart's range: the piece being practised, or the instrument's strings and an octave and more above
function midiRange() {
  const piece = practice.range();
  if (piece) return piece;
  const notes = INSTRUMENTS[settings.instrument];
  return [notes[0] - 2, notes[notes.length - 1] + 10];
}

// ---------- colours ----------

let palette;
function readPalette() {
  const css = getComputedStyle(document.documentElement);
  const get = (name) => css.getPropertyValue(name).trim();
  palette = {
    plot: get('--plot'), ink: get('--ink'), muted: get('--muted'), grid: get('--grid'),
    line: get('--line'), flat: get('--flat'), sharp: get('--sharp'), tune: get('--tune'),
    accent: get('--accent'), target: get('--target'), keyWhite: get('--key-white'), keyBlack: get('--key-black'), keyEdge: get('--key-edge'),
    keyLabel: get('--key-label'),
  };
  palette.inkRgb = hexToRgb(palette.ink);
  palette.flatRgb = hexToRgb(palette.flat);
  palette.sharpRgb = hexToRgb(palette.sharp);
}
function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Green inside the in-tune zone; outside it red (flat) or blue (sharp), deepening up to 25 cents off.
function centsColour(cents) {
  const off = Math.abs(cents) - settings.tolerance;
  if (off <= 0) return palette.tune;
  const t = 0.45 + 0.55 * Math.min(1, off / Math.max(1, 25 - settings.tolerance));
  const target = cents < 0 ? palette.flatRgb : palette.sharpRgb;
  const [r, g, b] = palette.inkRgb.map((v, i) => Math.round(v + (target[i] - v) * t));
  return `rgb(${r},${g},${b})`;
}

// ---------- audio ----------

const detect = createDetector(BUF_SIZE);
const buf = new Float32Array(BUF_SIZE);
let audio = null; // { ctx, analyser, stream?, demo? }
let paused = false;
let frozenAt = 0;
let history = [];   // { t, midi|null, db }
let recentRaw = []; // { t, midi } raw detections for median smoothing
let lastDb = -100;
let lastPlayedAt = 0;
let recorder = null; // MediaRecorder for the take in progress
let take = null;     // { url, t0, duration } of the last finished take; its pitches stay in `history`

async function start(useDemo) {
  $('error').textContent = '';
  $('notice').textContent = '';
  try {
    let stream = null;
    if (!useDemo) {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot access the microphone here (it needs HTTPS).');
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = BUF_SIZE;
    audio = { ctx, analyser, stream };
    if (stream) {
      ctx.createMediaStreamSource(stream).connect(analyser);
      discardTake();
      if (settings.recordTakes && typeof MediaRecorder !== 'undefined') startRecording(stream);
    } else {
      discardTake();
      audio.demo = createDemo(ctx, analyser);
    }
    await ctx.resume();
  } catch (err) {
    stop();
    $('error').textContent = err.name === 'NotAllowedError'
      ? 'Microphone access was blocked. Allow it in your browser’s site settings and try again.'
      : err.message || String(err);
    return;
  }
  history = [];
  recentRaw = [];
  prevSmoothed = null;
  lastPlayedAt = performance.now() / 1000;
  setPaused(false);
  setMuted(true);
  $('mute').hidden = !audio.demo;
  if (audio.demo && practice.active) practice.restart();
  $('overlay').hidden = true;
  $('toggle').textContent = 'Stop';
  $('pause').disabled = false;
  requestWakeLock();
  requestAnimationFrame(tick);
}

// Stops listening; a notice brings the start screen back explaining why.
function stop(notice = '') {
  if (recorder) finishRecording();
  if (audio) {
    audio.stream?.getTracks().forEach((t) => t.stop());
    audio.ctx.close();
  }
  audio = null;
  $('toggle').textContent = 'Start';
  $('pause').disabled = true;
  $('mute').hidden = true;
  releaseWakeLock();
  if (notice) {
    $('notice').textContent = notice;
    $('overlay').hidden = false;
  }
}

// ---------- demo ----------

// A short original tune, played with notes that land out of tune and are corrected, plus vibrato,
// so the display can be tried without an instrument. [semitones above the second string, beats]
const DEMO_TUNE = [
  [0, 1], [4, 1], [7, 1], [12, 1], [11, 1], [9, 1], [7, 2],
  [9, 1], [11, 1], [12, 1], [14, 1], [16, 2], [14, 1], [12, 1],
  [12, 1], [9, 1], [5, 1], [7, 2], [4, 1], [2, 1], [0, 3],
];
const BEAT = 0.5;
const rand = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

// The demo's tone goes to the detector as it is, and to the speakers through the shared string voice.
function createDemo(ctx, analyser) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const env = ctx.createGain();
  env.gain.value = 0;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.5;
  const vib = ctx.createGain(); // vibrato depth in cents
  vib.gain.value = 0;
  lfo.connect(vib).connect(osc.detune);
  osc.connect(env).connect(analyser);
  const body = createBody(ctx, settings.instrument, openStrings()[0].freq);
  env.connect(body.input);
  osc.start();
  lfo.start();
  return { osc, env, vib, out: body.out, next: ctx.currentTime + 0.2, i: 0 };
}

// What the demo plays, as [midi, beats]: the piece being practised, or the built-in tune.
function demoTune() {
  if (settings.mode === 'tune') return openStrings().map((s) => [s.note, 5, null, (s.midi - s.note) * 100]);
  return practice.demoNotes() || DEMO_TUNE.map(([step, beats]) => [INSTRUMENTS[settings.instrument][1] + step, beats]);
}

// Schedules the tune a little ahead of the audio clock.
function scheduleDemo() {
  const d = audio.demo;
  const tune = demoTune();
  // Start from the top whenever the piece being practised is (re)started
  if (practice.active && d.version !== practice.version) {
    d.version = practice.version;
    d.i = 0;
    d.next = Math.max(d.next, audio.ctx.currentTime + 0.3);
  }
  while (d.next < audio.ctx.currentTime + 0.4) {
    const [midi, beats, fifths = null, cents = null] = tune[d.i % tune.length];
    const aim = cents ?? offset(settings.system, currentKey(), pitchClass(midi), fifths); // plays in the chosen system
    const start = d.next, dur = beats * BEAT;
    const onset = (rand(d.i * 2) - 0.5) * 50; // lands up to ±25 cents out...
    const settle = (rand(d.i * 2 + 1) - 0.5) * 16; // ...then is corrected to within ±8
    const freq = (cents) => midiToFreq(midi + (aim + cents) / 100);
    d.osc.frequency.setTargetAtTime(freq(onset), start, 0.012);
    d.osc.frequency.setTargetAtTime(freq(settle), start + 0.06, 0.22);
    d.env.gain.setTargetAtTime(0.3, start, 0.04);
    d.env.gain.setTargetAtTime(0.22, start + 0.2, 0.25);
    d.env.gain.setTargetAtTime(0, start + dur - 0.07, beats >= 3 ? 0.15 : 0.025);
    d.vib.gain.setValueAtTime(0, start);
    d.vib.gain.setValueAtTime(0, start + Math.min(0.3, dur * 0.4));
    d.vib.gain.linearRampToValueAtTime(beats > 1 ? 14 : 6, start + Math.min(0.8, dur - 0.05));
    d.next += dur;
    d.i++;
    if (d.i % tune.length === 0) d.next += 2 * BEAT;
  }
}

let muted = true;
function setMuted(value) {
  muted = value;
  if (audio?.demo) audio.demo.out.gain.setTargetAtTime(muted ? 0 : 0.7, audio.ctx.currentTime, 0.05);
  $('mute').setAttribute('aria-pressed', String(muted));
  $('mute').querySelector('.label').textContent = muted ? 'Sound off' : 'Sound on';
}

function tick() {
  if (!audio) return;
  if (audio.demo) scheduleDemo();
  audio.analyser.getFloatTimeDomainData(buf);
  const now = performance.now() / 1000;

  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-12);
  lastDb = db;

  if (!paused) {
    let midi = null;
    if (db > settings.gate) {
      const lowest = openStrings()[0].freq;
      const r = detect(buf, audio.ctx.sampleRate, lowest * 0.8, MAX_FREQ);
      if (r && r.clarity > MIN_CLARITY) midi = freqToMidi(r.freq);
    }
    const smoothed = settle(now, smooth(now, midi));
    history.push({ t: now, midi: smoothed, db, centre: vibratoCentre(now, smoothed) });
    if (practice.active) practice.update(history[history.length - 1]);
    if (!recorder) {
      // A take keeps its whole history for playback; otherwise only what is on screen is kept
      const cutoff = now - settings.window - 1;
      while (history.length && history[0].t < cutoff) history.shift();
    }
    if (midi !== null) lastPlayedAt = now;
  } else if (db > settings.gate) {
    lastPlayedAt = now;
  }

  if (!audio.demo && settings.autoStop > 0 && now - lastPlayedAt > settings.autoStop * 60) {
    stop(`Listening stopped after ${settings.autoStop} minutes without playing.`);
    return;
  }

  draw(paused ? frozenAt : now);
  requestAnimationFrame(tick);
}

// Median of the last three detections suppresses single-frame octave slips;
// a pitch is only shown once two frames in a row agree on it.
function smooth(now, midi) {
  if (midi === null) {
    recentRaw = [];
    return null;
  }
  recentRaw.push({ t: now, midi });
  recentRaw = recentRaw.filter((r) => now - r.t < 0.12).slice(-3);
  if (recentRaw.length < 2) return null;
  const sorted = recentRaw.map((r) => r.midi).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// The first frames of a new note are analysed with a window that still holds the silence or note
// before it, which reads several cents out (usually sharp), so they are held back until it has filled.
let prevSmoothed = null, noteStart = 0;
function settle(now, midi) {
  if (midi !== null && (prevSmoothed === null || Math.abs(midi - prevSmoothed) > 0.7)) noteStart = now;
  prevSmoothed = midi;
  return midi !== null && now - noteStart >= ONSET_SETTLE ? midi : null;
}

// The middle pitch over the last couple of vibrato cycles of the current note. Intonation is
// judged (and coloured) by this, since a vibrato swings either side of the note being aimed at;
// a median keeps a stray reading from dragging it.
function vibratoCentre(now, midi) {
  if (midi === null) return null;
  const recent = [midi];
  for (let i = history.length - 1; i >= 0; i--) {
    const s = history[i];
    if (s.midi === null || now - s.t > VIBRATO_WINDOW || Math.abs(s.midi - midi) > 0.7) break;
    recent.push(s.midi);
  }
  recent.sort((a, b) => a - b);
  return recent[Math.floor(recent.length / 2)];
}

// ---------- recording and playback ----------

function startRecording(stream) {
  const chunks = [];
  const rec = new MediaRecorder(stream);
  rec.t0 = performance.now() / 1000;
  rec.onstart = () => { rec.t0 = performance.now() / 1000; };
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    if (rec.discarded) return;
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    setTake({ url: URL.createObjectURL(blob), mime: blob.type, t0: rec.t0, duration: rec.t1 - rec.t0 });
  };
  rec.start(1000);
  recorder = rec;
  $('recBadge').hidden = false;
}

function finishRecording() {
  recorder.t1 = performance.now() / 1000;
  recorder.stop();
  recorder = null;
  $('recBadge').hidden = true;
}

const player = new Audio();
player.preload = 'auto';

function setTake(t) {
  take = t;
  player.src = t.url;
  const ext = t.mime.includes('mp4') ? 'm4a' : t.mime.includes('ogg') ? 'ogg' : 'webm';
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
  $('saveTake').href = t.url;
  $('saveTake').download = `Intonation take ${stamp}.${ext}`;
  $('scrub').max = t.duration;
  $('player').hidden = false;
  $('reviewBtn').hidden = false;
  showTakeAt(t.duration);
}

function discardTake() {
  if (recorder) {
    recorder.discarded = true;
    finishRecording();
  }
  if (!take) return;
  player.pause();
  player.removeAttribute('src');
  URL.revokeObjectURL(take.url);
  take = null;
  $('player').hidden = true;
  $('reviewBtn').hidden = true;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Draws the charts as they were at `pos` seconds into the take.
function showTakeAt(pos) {
  $('scrub').value = pos;
  $('playTime').textContent = `${clock(pos)} / ${clock(take.duration)}`;
  draw(take.t0 + pos);
}

function togglePlayback() {
  if (!take || audio) return;
  if (player.paused) {
    if (Number($('scrub').value) >= take.duration - 0.05) player.currentTime = 0;
    player.play();
  } else {
    player.pause();
  }
}

function playbackTick() {
  if (!take || player.paused) return;
  showTakeAt(Math.min(player.currentTime, take.duration));
  requestAnimationFrame(playbackTick);
}

player.addEventListener('play', () => {
  $('playBtn').classList.add('playing');
  $('playBtn').setAttribute('aria-label', 'Pause');
  requestAnimationFrame(playbackTick);
});
player.addEventListener('pause', () => {
  $('playBtn').classList.remove('playing');
  $('playBtn').setAttribute('aria-label', 'Play');
});
player.addEventListener('ended', () => { if (take) showTakeAt(take.duration); });

function setPaused(value) {
  paused = value;
  frozenAt = performance.now() / 1000;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
}

// ---------- drawing ----------

const pitchCanvas = $('pitchChart');

function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

const xOf = (t, now, plotW) => KEYS_W + (plotW - KEYS_W) * (1 - (now - t) / settings.window);
const linked = (a, b) => a.midi !== null && b.midi !== null && b.t - a.t < 0.1 && Math.abs(b.midi - a.midi) < 0.7;
const widthFor = (db) => 2 + 6 * Math.min(1, Math.max(0, (db - settings.gate) / 35));

function draw(now) {
  drawPitch(now);
  updateReadout(now);
}

function drawPitch(now) {
  const { ctx, w, h } = fitCanvas(pitchCanvas);
  const plotW = w - RIGHT_GUTTER;
  const [lo, hi] = midiRange();
  const pad = 8;
  const y = (m) => pad + ((hi - m) / (hi - lo)) * (h - 2 * pad);
  const rowH = (h - 2 * pad) / (hi - lo);
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  if (settings.mode === 'drone') {
    drawKeyboard(ctx, h, lo, hi, y, rowH, null, null, droneKeys());
    return;
  }
  if (settings.mode === 'tune') return; // the string cards take the chart's place

  // An evenly spaced line at every semitone; the keyboard alongside shows which note each one is
  ctx.fillStyle = palette.grid;
  for (let m = Math.ceil(lo); m <= hi; m++) ctx.fillRect(KEYS_W, Math.round(y(m)), w - KEYS_W, 1);

  // The note practice mode is waiting for
  const target = practice.targetPitches();
  if (target) {
    ctx.fillStyle = palette.target;
    ctx.globalAlpha = 0.3;
    for (const m of target) ctx.fillRect(KEYS_W, y(m + 0.5), w - KEYS_W, rowH);
    ctx.globalAlpha = 1;
  }

  // Open strings, bold
  ctx.font = '600 12px system-ui, sans-serif';
  for (const s of openStrings()) {
    const sy = Math.round(y(s.midi));
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = 0.6;
    ctx.fillRect(KEYS_W, sy - 1, w - KEYS_W, 2);
    ctx.globalAlpha = 1;
    const label = `${'C D EF G A B'[pitchClass(s.note)]} ${s.freq.toFixed(1)}`; // open strings are all naturals
    ctx.fillStyle = palette.plot;
    ctx.fillRect(KEYS_W + 3, sy - 9, ctx.measureText(label).width + 8, 18);
    ctx.fillStyle = palette.ink;
    ctx.fillText(label, KEYS_W + 7, sy);
  }

  // Pitch trace: one ribbon per sustained note, thickness following loudness
  for (const run of runs(now, linked)) {
    const xs = run.map((s) => xOf(s.t, now, plotW));
    ctx.fillStyle = runGradient(ctx, run, xs);
    ctx.beginPath();
    run.forEach((s, i) => ctx.lineTo(xs[i], y(s.midi) - widthFor(s.db) / 2));
    for (let i = run.length - 1; i >= 0; i--) ctx.lineTo(xs[i], y(run[i].midi) + widthFor(run[i].db) / 2);
    ctx.fill();
  }

  const last = latest(now);
  drawKeyboard(ctx, h, lo, hi, y, rowH, last, target);

  // Live note label at the head of the trace
  if (last) {
    const m = Math.round(last.midi);
    ctx.fillStyle = palette.ink;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(`${spellNote(m)}${octaveOf(m)}`, plotW + 10, y(last.midi) - 8);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = palette.muted;
    ctx.fillText(midiToFreq(last.midi).toFixed(1), plotW + 10, y(last.midi) + 8);
  }
}

// A piano keyboard down the left edge, one semitone per row. Black keys fill their own row and white
// keys stretch to meet them halfway, so the white keys beside B–C and E–F (no black key between) are
// shorter than D, G and A. The note being played lights up in its intonation colour.
function drawKeyboard(ctx, h, lo, hi, y, rowH, last, target, lit = []) {
  const played = last ? Math.round(last.midi) : null;
  const playedColour = last ? centsColour(centsOff(last.centre)) : null;
  const fill = (m, normal) => (lit.includes(m) ? palette.target : m === played ? playedColour : normal);
  const top = (m) => (isBlack(m + 1) ? y(m + 1) : y(m + 0.5));
  const bottom = (m) => (isBlack(m - 1) ? y(m - 1) : y(m - 0.5));
  const first = Math.floor(lo) - 1, end = Math.ceil(hi) + 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, KEYS_W, h);
  ctx.clip();
  ctx.fillStyle = palette.keyEdge;
  ctx.fillRect(0, 0, KEYS_W, h);
  for (let m = first; m <= end; m++) {
    if (isBlack(m)) continue;
    ctx.fillStyle = fill(m, palette.keyWhite);
    ctx.fillRect(0, top(m) + 0.5, KEYS_W - 1, bottom(m) - top(m) - 1);
  }
  for (let m = first; m <= end; m++) {
    if (!isBlack(m)) continue;
    ctx.fillStyle = fill(m, palette.keyBlack);
    ctx.fillRect(0, y(m + 0.5), BLACK_KEY_W, rowH);
  }
  if (settings.mode === 'drone' && rowH >= 11) {
    // Every key named, to make picking a drone note easy
    ctx.font = `${Math.min(12, Math.round(rowH * 0.8))}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    for (let m = first; m <= end; m++) {
      ctx.fillStyle = isBlack(m) ? palette.keyWhite : palette.keyLabel;
      if (lit.includes(m)) ctx.fillStyle = palette.ink;
      ctx.font = `${pitchClass(m) === 0 || lit.includes(m) ? '600 ' : ''}${Math.min(12, Math.round(rowH * 0.8))}px system-ui, sans-serif`;
      ctx.fillText(isBlack(m) ? NOTE_NAMES[pitchClass(m)] : noteLabel(m), isBlack(m) ? BLACK_KEY_W - 5 : KEYS_W - 6, y(m));
    }
    ctx.textAlign = 'left';
  } else if (rowH >= 7) {
    ctx.font = `${Math.min(11, Math.round(rowH))}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.keyLabel;
    for (let m = first; m <= end; m++) {
      if (pitchClass(m) === 0) ctx.fillText(`C${octaveOf(m)}`, KEYS_W - 4, y(m));
    }
    ctx.textAlign = 'left';
  }
  if (target) {
    ctx.fillStyle = palette.target;
    for (const m of target) {
      ctx.beginPath();
      ctx.arc(10, y(m), Math.max(2.5, Math.min(5, rowH * 0.35)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Index of the first sample at or after time t (history is in time order).
function indexAt(t) {
  let lo = 0, hi = history.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (history[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Consecutive stretches of the visible history (up to `now`) where each neighbouring pair satisfies `joined`.
function runs(now, joined) {
  const out = [];
  let run = [];
  for (let i = indexAt(now - settings.window - 0.2); i < history.length && history[i].t <= now; i++) {
    const s = history[i];
    if (run.length && !joined(run[run.length - 1], s)) {
      if (run.length > 1) out.push(run);
      run = [];
    }
    if (s.midi !== null) run.push(s);
  }
  if (run.length > 1) out.push(run);
  return out;
}

// Horizontal gradient giving every frame of a run its own intonation colour.
function runGradient(ctx, run, xs) {
  const x0 = xs[0], span = Math.max(1, xs[xs.length - 1] - x0);
  const g = ctx.createLinearGradient(x0, 0, x0 + span, 0);
  run.forEach((s, i) => g.addColorStop(Math.min(1, Math.max(0, (xs[i] - x0) / span)), centsColour(centsOff(s.centre))));
  return g;
}

// The sample at `now` if it is recent enough to count as the note still sounding.
function latest(now) {
  const last = history[indexAt(now + 1e-6) - 1];
  return last && last.midi !== null && now - last.t < 0.15 ? last : null;
}

function formatCents(cents) {
  const r = Math.round(cents);
  return r === 0 ? '±0' : `${r > 0 ? '+' : '−'}${Math.abs(r)}`;
}

let needleCents = 0;
// In Tune mode the last reading stays up for a moment after the note stops, since a plucked
// string dies away before there is time to read it.
const TUNE_HOLD = 2.5; // s
let tuneHeldAt = -Infinity;

function updateReadout(now) {
  const last = latest(now);
  if (last && settings.mode === 'tune') tuneHeldAt = now;
  const held = !last && settings.mode === 'tune' && now - tuneHeldAt < TUNE_HOLD && now >= tuneHeldAt;
  $('tuner').classList.toggle('idle', !last && !held);
  $('zone').style.left = `${50 - settings.tolerance}%`;
  $('zone').style.width = `${2 * settings.tolerance}%`;
  if (last && settings.mode === 'tune') {
    const s = nearestString(last.centre);
    const cents = (last.centre - s.midi) * 100;
    needleCents += (cents - needleCents) * 0.35;
    $('needle').style.left = `${50 + Math.max(-50, Math.min(50, needleCents))}%`;
    $('needle').style.background = centsColour(needleCents);
    $('noteName').textContent = NOTE_NAMES[pitchClass(s.note)];
    $('noteOct').textContent = octaveOf(s.note);
    $('cents').textContent = `${formatCents(cents)}¢`;
    $('cents').style.color = centsColour(cents);
    $('freq').textContent = `${midiToFreq(last.midi).toFixed(1)} Hz`;
    showStrings(s, cents);
  } else if (last) {
    const m = Math.round(last.midi);
    const cents = centsOff(last.centre);
    // Eased so vibrato reads as a gentle sway rather than a blur
    needleCents += (cents - needleCents) * 0.35;
    $('needle').style.left = `${50 + Math.max(-50, Math.min(50, needleCents))}%`;
    $('needle').style.background = centsColour(needleCents);
    $('noteName').textContent = spellNote(m);
    $('noteOct').textContent = octaveOf(m);
    $('cents').textContent = `${formatCents(cents)}¢`;
    $('cents').style.color = centsColour(cents);
    $('freq').textContent = `${midiToFreq(last.midi).toFixed(1)} Hz`;
    showTicks(m);
  } else if (!paused && !held) {
    if (settings.mode === 'tune') showStrings(null, 0);
    $('noteName').textContent = '–';
    $('noteOct').textContent = '';
    $('cents').textContent = '';
    $('freq').textContent = '';
  }
  const pct = (db) => `${Math.min(100, Math.max(0, ((db + 80) / 60) * 100))}%`;
  $('levelBar').style.width = pct(lastDb);
  $('gateMark').style.left = pct(settings.gate);
}

// Small marks on the needle's scale showing where this note would sit in the other intonation systems,
// relative to the chosen one at the centre. Marks within a few cents of each other share a label.
let ticksShown = '';
function showTicks(m) {
  const here = targetOffset(m);
  const groups = [];
  for (const system of SYSTEMS) {
    if (system === settings.system) continue;
    const c = Math.max(-48, Math.min(48, targetOffset(m, system) - here));
    const near = groups.find((g) => Math.abs(g.c - c) < 3);
    if (near) near.names.push(system);
    else groups.push({ c, names: [system] });
  }
  const html = groups.map((g) => {
    const label = g.names.map((n) => TICK_LABELS[n]).join('·');
    const title = g.names.map((n) => `${SYSTEM_NAMES[n]}: ${formatCents(targetOffset(m, n) - here)}¢`).join(', ');
    return `<span class="tick" style="left:${50 + g.c}%" title="${title}"><span>${label}</span></span>`;
  }).join('');
  if (html !== ticksShown) $('ticks').innerHTML = ticksShown = html;
}
const TICK_LABELS = { equal: 'equal', pythagorean: 'Pyth.', just: 'just' };

// ---------- wake lock (keeps the screen on while practising) ----------

let wakeLock = null;
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported or denied */ }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

// Never leave the microphone open in the background: stop as soon as the page is hidden
// (switching apps, locking the phone, changing tab).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') player.pause();
  if (document.visibilityState === 'hidden' && audio) {
    stop(audio.demo ? '' : 'Listening stopped when you left the page. Start again whenever you’re ready.');
  }
});
window.addEventListener('pagehide', () => stop());

// ---------- controls ----------

function bindSetting(id, key, format, parse = Number) {
  const el = $(id);
  const out = $(`${id}Out`);
  el.value = settings[key];
  if (out) out.textContent = format(settings[key]);
  el.addEventListener('input', () => {
    const v = parse(el.value);
    if (typeof v === 'number' && !Number.isFinite(v)) return;
    settings[key] = v;
    if (out) out.textContent = format(v);
    saveSettings();
    redraw();
  });
}

bindSetting('instrument', 'instrument', String, String);
$('instrument').addEventListener('change', () => practice.instrumentChanged().then(() => redraw()));
bindSetting('tuning', 'tuning', String, String);
bindSetting('ref', 'ref', String, (v) => {
  const n = Number(v);
  return n >= 400 && n <= 480 ? n : NaN;
});
bindSetting('tolerance', 'tolerance', (v) => `±${v} cents`);
bindSetting('window', 'window', (v) => `${v} s`);
bindSetting('gate', 'gate', (v) => `${v} dB`);
bindSetting('autoStop', 'autoStop', String);
// Recording is opt-in, from either the start screen or Settings; both boxes stay in step.
// It takes effect the next time listening starts.
for (const id of ['record', 'recordStart']) {
  $(id).checked = settings.recordTakes;
  $(id).addEventListener('change', () => {
    settings.recordTakes = $(id).checked;
    $('record').checked = $('recordStart').checked = settings.recordTakes;
    saveSettings();
  });
}

// Intonation system (segmented) and key (− name +, with the name opening a list of every key)
const systemButtons = [...document.querySelectorAll('[data-system]')];
for (const b of systemButtons) b.addEventListener('click', () => {
  settings.system = b.dataset.system;
  saveSettings();
  showIntonation();
  redraw();
});
$('keySelect').append(...['Major', 'Minor'].map((label, minor) => {
  const group = document.createElement('optgroup');
  group.label = label;
  group.append(...ALL_KEYS.filter((k) => k.key.minor === Boolean(minor)).map((k) => new Option(k.label, k.value)));
  return group;
}));
function setKey(key) {
  settings.key = keyValue(key);
  saveSettings();
  showIntonation();
  redraw();
}
$('keySelect').addEventListener('change', () => setKey(parseKey($('keySelect').value)));
for (const [id, delta] of [['keyDown', -1], ['keyUp', 1]]) {
  $(id).addEventListener('click', () => {
    const k = pickedKey();
    setKey(keyFor(pitchClassOf(k.tonic) + delta, k.minor));
  });
}
function showIntonation() {
  for (const b of systemButtons) b.setAttribute('aria-checked', String(b.dataset.system === settings.system));
  const scoreKey = practice.key();
  $('keyStep').hidden = Boolean(scoreKey);
  $('keyFromScore').hidden = !scoreKey;
  if (scoreKey) $('keyFromScore').textContent = `${keyName(scoreKey)}, from the score`;
  $('keyLabel').textContent = keyName(pickedKey());
  $('keySelect').value = settings.key;
}

$('toggle').addEventListener('click', () => (audio ? stop() : start(false)));
$('startBig').addEventListener('click', () => start(false));
$('demoBtn').addEventListener('click', () => start(true));
$('pause').addEventListener('click', () => setPaused(!paused));
$('mute').addEventListener('click', () => setMuted(!muted));
$('playBtn').addEventListener('click', togglePlayback);
$('scrub').addEventListener('input', () => {
  const pos = Number($('scrub').value);
  player.currentTime = pos;
  showTakeAt(pos);
});
$('closeTake').addEventListener('click', () => {
  discardTake();
  history = [];
  draw(performance.now() / 1000);
});
$('reviewBtn').addEventListener('click', () => { $('overlay').hidden = true; });
$('settingsBtn').addEventListener('click', () => {
  const panel = $('settings');
  panel.hidden = !panel.hidden;
  $('settingsBtn').setAttribute('aria-expanded', String(!panel.hidden));
});
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(e.target.tagName) || e.target.closest?.('dialog')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (settings.mode === 'drone') toggleDrone();
    else if (audio) setPaused(!paused);
    else togglePlayback();
  } else if (practice.active && (e.code === 'ArrowRight' || e.code === 'ArrowLeft')) {
    e.preventDefault();
    practice.step(e.code === 'ArrowRight' ? 1 : -1);
  }
});

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
// Redraw when idle (live listening and playback redraw every frame anyway)
const redraw = () => {
  if (audio) return;
  if (take) showTakeAt(Number($('scrub').value));
  else draw(performance.now() / 1000);
};
darkQuery.addEventListener('change', () => { readPalette(); practice.rerender(); redraw(); });

// ---------- modes ----------

const practice = createPractice({
  settings, saveSettings, centsColour, centsOff,
  palette: () => palette,
  // Listen plays each note where the chosen intonation system puts it
  soundOf: (midi, fifths) => midiToFreq(midi + offset(settings.system, currentKey(), pitchClass(midi), fifths) / 100),
  voiceOptions: () => ({ instrument: settings.instrument, lowestFreq: openStrings()[0].freq }),
  onChange: () => { showIntonation(); redraw(); },
});

const MODES = { trace: 'modeTrace', practice: 'modePractice', tune: 'modeTune', drone: 'modeDrone' };

async function setMode(mode) {
  if (!MODES[mode]) mode = 'trace';
  // The drone has its own screen, and the microphone would only hear it
  if (mode !== 'drone') drone.stop();
  if (mode === 'drone' && audio) stop();
  settings.mode = mode;
  saveSettings();
  for (const [m, id] of Object.entries(MODES)) $(id).setAttribute('aria-pressed', String(m === mode));
  document.body.dataset.mode = mode;
  document.body.classList.toggle('practising', mode === 'practice');
  KEYS_W = mode === 'drone' ? 96 : 46;
  BLACK_KEY_W = mode === 'drone' ? 60 : 28;
  if (mode === 'drone') $('overlay').hidden = true;
  await practice.show(mode === 'practice');
  showIntonation();
  showDrone();
  buildStrings();
  redraw();
}
for (const [m, id] of Object.entries(MODES)) $(id).addEventListener('click', () => setMode(m));
// From the start screen
$('tuneStart').addEventListener('click', async () => { await setMode('tune'); start(false); });
$('droneOpen').addEventListener('click', () => setMode('drone'));

// ---------- tune ----------

const nearestString = (midi) => openStrings().reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));

// The instrument drawn from the front, scroll at the top: pegbox, fingerboard, bridge and tailpiece with
// fine tuners. The string being heard lights up, with its peg and fine tuner, in its intonation colour.
// Pegs follow the usual layout: lowest string upper left, next lower left, next lower right, top string
// upper right. Tapping a string's peg or label plays its pitch.
const SVG_NS = 'http://www.w3.org/2000/svg';
const CX = 190;
const PEGS = [{ side: -1, y: 96 }, { side: -1, y: 152 }, { side: 1, y: 152 }, { side: 1, y: 96 }];
const NUT_Y = 202, BRIDGE_Y = 500, TUNER_Y = 556;
const nutX = (i) => CX - 15 + i * 10;
const bridgeX = (i) => CX - 24 + i * 16;
const tunerX = (i) => CX - 18 + i * 12;

function svgEl(tag, attrs, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
}

// Half of the body outline (left side, top to bottom) as cubic segments, mirrored for the right.
const BODY_LEFT = [
  [CX - 20, 318],
  [[CX - 70, 320], [CX - 122, 342], [CX - 124, 398]],
  [[CX - 126, 440], [CX - 96, 452], [CX - 88, 470]],
  [[CX - 80, 488], [CX - 84, 504], [CX - 100, 518]],
  [[CX - 132, 540], [CX - 146, 580], [CX - 146, 660]],
];
function bodyPath() {
  const [start, ...segs] = BODY_LEFT;
  const m = ([x, y]) => [2 * CX - x, y];
  let d = `M${start} `;
  for (const [c1, c2, end] of segs) d += `C${c1} ${c2} ${end} `;
  d += `L${m(segs[segs.length - 1][2])} `;
  // Back up the right side: each segment reversed and mirrored
  const points = [start, ...segs.map((sg) => sg[2])];
  for (let k = segs.length - 1; k >= 0; k--) {
    const [c1, c2] = segs[k];
    d += `C${m(c2)} ${m(c1)} ${m(points[k])} `;
  }
  return `${d}Z`;
}

function spiral() {
  let d = '';
  for (let a = 0; a <= Math.PI * 5; a += 0.2) {
    const r = 22 - a * 1.25;
    d += `${a ? 'L' : 'M'}${(CX + r * Math.cos(a - 1)).toFixed(1)},${(40 + r * Math.sin(a - 1)).toFixed(1)} `;
  }
  return d;
}

function buildStrings() {
  if (settings.mode !== 'tune') return;
  const strings = openStrings();
  const svg = svgEl('svg', { viewBox: '0 0 380 640', class: 'headstock', role: 'img', 'aria-label': `${settings.instrument[0].toUpperCase()}${settings.instrument.slice(1)} strings and pegs` });
  svgEl('path', { d: bodyPath(), class: 'wood' }, svg);
  // Scroll and pegbox
  svgEl('circle', { cx: CX, cy: 40, r: 25, class: 'wood' }, svg);
  svgEl('path', { d: spiral(), class: 'grain' }, svg);
  svgEl('rect', { x: CX - 21, y: 58, width: 42, height: 148, rx: 10, class: 'wood-dark' }, svg);
  svgEl('rect', { x: CX - 13, y: 68, width: 26, height: 130, rx: 6, class: 'ebony' }, svg);
  // Fingerboard, bridge and tailpiece
  svgEl('path', { d: `M${CX - 17},${NUT_Y} L${CX + 17},${NUT_Y} L${CX + 27},440 L${CX - 27},440 Z`, class: 'ebony' }, svg);
  svgEl('rect', { x: CX - 18, y: NUT_Y - 3, width: 36, height: 5, rx: 2, class: 'bone' }, svg);
  svgEl('path', { d: `M${CX - 38},${BRIDGE_Y + 5} Q${CX},${BRIDGE_Y - 8} ${CX + 38},${BRIDGE_Y + 5} L${CX + 34},${BRIDGE_Y + 9} L${CX - 34},${BRIDGE_Y + 9} Z`, class: 'bridge' }, svg);
  svgEl('path', { d: `M${CX - 28},532 Q${CX},526 ${CX + 28},532 L${CX + 18},640 L${CX - 18},640 Z`, class: 'ebony' }, svg);

  strings.forEach((s, i) => {
    const peg = PEGS[i];
    const g = svgEl('g', { class: 'peg', 'data-note': s.note, tabindex: 0, role: 'button', 'aria-label': `Hear ${NOTE_NAMES[pitchClass(s.note)]} string, ${s.freq.toFixed(1)} Hz` }, svg);
    // Peg: shaft through the pegbox, collar and thumb grip outside it
    svgEl('rect', { x: CX - 13, y: peg.y - 3, width: 26, height: 6, class: 'peg-shaft' }, svg);
    const outer = CX + peg.side * 21;
    svgEl('rect', { x: Math.min(outer, outer + peg.side * 40), y: peg.y - 5, width: 40, height: 10, rx: 3, class: 'ebony' }, g);
    svgEl('circle', { cx: CX + peg.side * 62, cy: peg.y, r: 7, class: 'ebony' }, g);
    svgEl('ellipse', { cx: CX + peg.side * 78, cy: peg.y, rx: 13, ry: 21, class: 'peg-head' }, g);
    // Label beside the peg
    const anchor = peg.side < 0 ? 'end' : 'start';
    const lx = CX + peg.side * 98;
    const name = svgEl('text', { x: lx, y: peg.y + 2, 'text-anchor': anchor, class: 'peg-name' }, g);
    name.textContent = `${NOTE_NAMES[pitchClass(s.note)]}${octaveOf(s.note)}`;
    const freq = svgEl('text', { x: lx, y: peg.y + 22, 'text-anchor': anchor, class: 'peg-freq' }, g);
    freq.textContent = `${s.freq.toFixed(1)} Hz`;
    // A generous invisible tap target over the peg and its label
    svgEl('rect', { x: peg.side < 0 ? 0 : CX + 21, y: peg.y - 27, width: CX - 21, height: 54, fill: 'transparent' }, g);
    g.addEventListener('click', () => playReference(s, g));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playReference(s, g); } });
  });

  // Strings (drawn after the pegs' shafts so they run over them), then the fine tuners
  strings.forEach((s, i) => {
    const peg = PEGS[i];
    const end = CX + (nutX(i) - CX) * 0.5;
    svgEl('polyline', {
      points: `${tunerX(i)},${TUNER_Y} ${bridgeX(i)},${BRIDGE_Y} ${nutX(i)},${NUT_Y} ${end},${peg.y}`,
      class: 'string', 'data-note': s.note, 'stroke-width': (2.3 - i * 0.4).toFixed(2),
    }, svg);
  });
  strings.forEach((s, i) => {
    svgEl('circle', { cx: tunerX(i), cy: TUNER_Y + 6, r: 5, class: 'tuner', 'data-note': s.note }, svg);
    svgEl('rect', { x: tunerX(i) - 1.5, y: TUNER_Y + 10, width: 3, height: 22, rx: 1.5, class: 'tuner', 'data-note': s.note }, svg);
  });
  $('tuneStrings').replaceChildren(svg);
  for (const b of document.querySelectorAll('[data-strings]')) b.setAttribute('aria-checked', String(b.dataset.strings === settings.tuning));
  stringsShown = null;
  showStrings(null, 0);
}
let stringsShown = '';
function showStrings(s, cents) {
  const state = s ? `${s.note}:${Math.round(cents)}` : '';
  if (state === stringsShown) return;
  stringsShown = state;
  const colour = s ? centsColour(cents) : '';
  for (const el of $('tuneStrings').querySelectorAll('[data-note]')) {
    const on = Boolean(s) && Number(el.dataset.note) === s.note;
    el.classList.toggle('on', on);
    el.style.setProperty('--lit', on ? colour : '');
  }
  $('tuneHint').textContent = !s ? 'Play a string, or tap a peg to hear it.'
    : Math.abs(cents) <= settings.tolerance ? `${NOTE_NAMES[pitchClass(s.note)]} is in tune.`
    : cents < 0 ? `${NOTE_NAMES[pitchClass(s.note)]} is flat: tune up.` : `${NOTE_NAMES[pitchClass(s.note)]} is sharp: tune down.`;
  $('tuneHint').style.color = s ? colour : '';
}
for (const b of document.querySelectorAll('[data-strings]')) b.addEventListener('click', () => {
  settings.tuning = b.dataset.strings;
  $('tuning').value = settings.tuning;
  saveSettings();
  stringsShown = null;
  buildStrings();
  redraw();
});
$('tuning').addEventListener('change', () => buildStrings());
$('instrument').addEventListener('change', () => { buildStrings(); showDrone(); });

// Tapping a string card plays its pitch for a few seconds, to tune by ear against.
const REFERENCE_SECONDS = 4;
let reference = null;
function playReference(s, peg) {
  reference?.stop();
  const card = peg;
  card.classList.add('sounding');
  reference = playSequence([{ freqs: [s.freq], start: 0, dur: REFERENCE_SECONDS }], {
    instrument: settings.instrument,
    lowestFreq: openStrings()[0].freq,
    onEnd: () => card.classList.remove('sounding'),
  });
}

// ---------- drone ----------

// Drone notes are tuned as the open strings are: in pure fifths from A (the same note as the key
// note in Pythagorean and just intonation), or equal tempered if the strings are set that way.
function droneFreq(m) {
  const cents = settings.tuning === 'pure' ? offset('pythagorean', keyFor(pitchClass(m), false), pitchClass(m)) : 0;
  return midiToFreq(m + cents / 100);
}
const DURATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 45, 60];
const noteLabel = (m) => `${NOTE_NAMES[pitchClass(m)]}${octaveOf(m)}`;
function droneNote() {
  const [lo, hi] = midiRange();
  const fallback = INSTRUMENTS[settings.instrument].find((m) => pitchClass(m) === 2); // the D string
  const m = settings.droneNote ?? fallback;
  return m >= Math.ceil(lo) && m <= Math.floor(hi) ? m : fallback;
}
const droneKeys = () => (drone.playing || settings.mode === 'drone' ? [droneNote(), ...(settings.droneFifth ? [droneNote() + 7] : [])] : []);

const drone = createDrone({
  onTick: (left) => {
    const s = Math.ceil(left);
    $('droneLeft').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`;
  },
  onEnd: () => {
    releaseWakeLock();
    showDrone();
  },
});

function playDrone() {
  const m = droneNote();
  drone.play({
    freq: droneFreq(m),
    fifth: settings.droneFifth,
    minutes: settings.droneMinutes,
    instrument: settings.instrument,
    lowestFreq: Math.min(openStrings()[0].freq, droneFreq(m)),
  });
  requestWakeLock();
  showDrone();
}
function toggleDrone() {
  if (drone.playing) drone.stop();
  else playDrone();
}
function setDroneNote(m) {
  settings.droneNote = m;
  saveSettings();
  if (drone.playing) playDrone();
  showDrone();
  redraw();
}

function showDrone() {
  if (settings.mode !== 'drone') return;
  const m = droneNote();
  const [lo, hi] = midiRange();
  $('droneName').textContent = NOTE_NAMES[pitchClass(m)];
  $('droneOct').textContent = octaveOf(m);
  $('droneFreq').textContent = `${droneFreq(m).toFixed(1)} Hz${settings.droneFifth ? ` + ${(droneFreq(m) * 1.5).toFixed(1)} Hz` : ''}`;
  $('droneNoteLabel').textContent = noteLabel(m);
  const notes = [];
  for (let n = Math.floor(hi); n >= Math.ceil(lo); n--) notes.push(new Option(noteLabel(n), n));
  $('droneNoteSelect').replaceChildren(...notes);
  $('droneNoteSelect').value = m;
  $('droneStringBtns').replaceChildren(...INSTRUMENTS[settings.instrument].map((n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = noteLabel(n);
    b.setAttribute('aria-pressed', String(n === m));
    b.addEventListener('click', () => setDroneNote(n));
    return b;
  }));
  $('droneMinutesLabel').textContent = `${settings.droneMinutes} min`;
  $('droneMinutesSelect').value = settings.droneMinutes;
  $('droneFifth').checked = settings.droneFifth;
  $('droneGo').textContent = drone.playing ? 'Stop' : 'Play drone';
  $('droneGo').classList.toggle('primary', !drone.playing);
  $('droneLeft').hidden = !drone.playing;
  $('dronePanel').classList.toggle('playing', drone.playing);
}

$('droneMinutesSelect').append(...DURATIONS.map((d) => new Option(`${d} min`, d)));
function setDroneMinutes(d) {
  settings.droneMinutes = d;
  saveSettings();
  drone.setMinutes(d);
  showDrone();
}
$('droneMinutesSelect').addEventListener('change', () => setDroneMinutes(Number($('droneMinutesSelect').value)));
for (const [id, delta] of [['droneLess', -1], ['droneMore', 1]]) {
  $(id).addEventListener('click', () => {
    const i = DURATIONS.indexOf(settings.droneMinutes);
    const next = i < 0 ? DURATIONS.find((d) => d >= settings.droneMinutes) ?? 6 : DURATIONS[Math.max(0, Math.min(DURATIONS.length - 1, i + delta))];
    setDroneMinutes(next);
  });
}
$('droneNoteSelect').addEventListener('change', () => setDroneNote(Number($('droneNoteSelect').value)));
for (const [id, delta] of [['droneDown', -1], ['droneUp', 1]]) {
  $(id).addEventListener('click', () => {
    const [lo, hi] = midiRange();
    setDroneNote(Math.max(Math.ceil(lo), Math.min(Math.floor(hi), droneNote() + delta)));
  });
}
$('droneFifth').addEventListener('change', () => {
  settings.droneFifth = $('droneFifth').checked;
  saveSettings();
  if (drone.playing) playDrone();
  showDrone();
  redraw();
});
$('droneGo').addEventListener('click', toggleDrone);

// Tapping a key plays it; tapping the note already playing stops it.
pitchCanvas.addEventListener('pointerdown', (e) => {
  if (settings.mode !== 'drone') return;
  const rect = pitchCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left, yPx = e.clientY - rect.top;
  if (x > KEYS_W) return;
  const [lo, hi] = midiRange();
  const pad = 8;
  const at = hi - ((yPx - pad) / (rect.height - 2 * pad)) * (hi - lo); // fractional MIDI under the finger
  let m = Math.round(at);
  // Beyond the black keys' width, a black key's row belongs to the white keys either side
  if (isBlack(m) && x > BLACK_KEY_W) m = at > m ? m + 1 : m - 1;
  if (m < Math.ceil(lo) || m > Math.floor(hi)) return;
  if (drone.playing && m === droneNote()) {
    drone.stop();
    return;
  }
  settings.droneNote = m;
  saveSettings();
  playDrone();
  redraw();
});

new ResizeObserver(redraw).observe(document.querySelector('.charts'));
readPalette();
setMode(settings.mode);

// ?demo starts the demo straight away (handy for a quick look, or for screenshots)
if (new URLSearchParams(location.search).has('demo')) start(true);
