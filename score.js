// Reading ABC notation (via abcjs) into the notes a player is asked to play.

import { fifthsOf, keyFromAbc } from './intonation.js';

// Notes each instrument can play that the detector follows reliably (MIDI numbers).
export const RANGES = {
  violin: [55, 93], // G3 to A6
  viola: [48, 88],  // C3 to E6
  cello: [36, 81],  // C2 to A5
};

let abcjsLoading = null;
// abcjs is only needed for practice mode, so it is loaded the first time that mode is opened.
export function loadAbcjs() {
  if (window.ABCJS) return Promise.resolve();
  abcjsLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/abcjs-basic-min.js';
    script.onload = resolve;
    script.onerror = () => {
      abcjsLoading = null;
      reject(new Error('Could not load the music engraver. Check your connection and try again.'));
    };
    document.head.append(script);
  });
  return abcjsLoading;
}

// The notes to play, in playing order (repeats expanded, tied notes merged, grace notes left out):
// [{ pitches: [midi, ...], fifths: [written spelling of each, or null], start, duration, elem }]. Chords and double stops accept any of their notes.
export function readTargets(tune) {
  const { tracks } = tune.setUpAudio();
  // Chord symbols become a separate track with no link back to the music, so take the longest linked one
  const track = tracks
    .map((t) => t.filter((e) => e.cmd === 'note' && e.startChar != null))
    .sort((a, b) => b.length - a.length)[0] || [];
  const targets = [];
  for (const e of track) {
    const last = targets[targets.length - 1];
    if (last && Math.abs(last.start - e.start) < 1e-6) {
      if (!last.pitches.includes(e.pitch)) {
        last.pitches.push(e.pitch);
        last.fifths.push(spelling(last.elem, e.pitch));
      }
      continue;
    }
    const elem = tune.getElementFromChar(e.startChar);
    targets.push({ pitches: [e.pitch], fifths: [spelling(elem, e.pitch)], start: e.start, duration: e.duration, elem });
  }
  return targets;
}

const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11]; // C D E F G A B

// How a sounding pitch is written (its line-of-fifths position, so F♯ and G♭ differ), or null if unknown.
// The letter comes from the note's place on the staff; comparing the letter's natural pitch with the
// sounding pitch gives the accidental, whether it comes from the key signature, the bar or the note itself.
function spelling(elem, midi) {
  let best = null;
  for (const p of elem?.pitches || []) {
    if (!Number.isFinite(p.pitch)) continue;
    const step = ((p.pitch % 7) + 7) % 7;
    const acc = ((((midi - NATURAL_PC[step]) % 12) + 18) % 12) - 6;
    if (Math.abs(acc) <= 2 && (best === null || Math.abs(acc) < Math.abs(best.acc))) best = { step, acc };
  }
  return best ? fifthsOf('CDEFGAB'[best.step], best.acc) : null;
}

// Header fields that abcjs prints as text; the title is shown in the piece picker instead.
const TEXT_FIELDS = /^[ABCDFGHNORSTZ]:/;

// The first tune in the text, with its music joined onto one line so it renders as a single
// staff that scrolls sideways. Body field lines become inline fields; lyrics are dropped.
export function oneLine(abc) {
  const lines = abc.replace(/\r/g, '').split('\n');
  const header = [];
  const music = [];
  let inBody = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!inBody) {
      if (TEXT_FIELDS.test(line) || line.startsWith('%') || (!line && !header.length)) continue;
      header.push(line);
      if (/^K:/.test(line)) inBody = true;
      continue;
    }
    if (!line.trim()) {
      if (music.length) break; // a blank line ends the tune
      continue;
    }
    if (line.startsWith('%') || /^[wW]:/.test(line) || TEXT_FIELDS.test(line)) continue;
    if (/^[A-Za-z]:/.test(line)) music.push(`[${line}]`);
    else music.push(line.replace(/\\$/, ''));
  }
  return [...header, music.join(' ')].join('\n');
}

// Rough count of notes and rests in the music, used to size the staff before it is drawn.
export function noteCount(abc) {
  const body = oneLine(abc).split('\n').pop()
    .replace(/"[^"]*"/g, '')   // chord symbols and annotations
    .replace(/![^!]*!/g, '')   // decorations
    .replace(/\[[A-Za-z]:[^\]]*\]/g, ''); // inline fields
  return (body.match(/[A-Ga-gzx]/g) || []).length;
}

// "C2" style name, and the same note in ABC (C,, ... c').
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteName = (m) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
export function abcName(m) {
  const letters = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' };
  const pc = ((m % 12) + 12) % 12;
  const letter = letters[pc] ?? `^${letters[pc - 1]}`;
  const octave = Math.floor(m / 12) - 1;
  if (octave >= 5) return letter.toLowerCase() + "'".repeat(octave - 5);
  return letter + ','.repeat(4 - octave);
}

// The key the piece starts in, or null.
export function keyOf(tune) {
  try { return keyFromAbc(tune.getKeySignature()); } catch { return null; }
}
