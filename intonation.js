// Where each note should sit under different intonation systems, as cents above or below equal temperament.
//
// Notes are placed on the line of fifths, counted from A (A = 0, E = 1, B = 2, F♯ = 3 ... D = -1, G = -2,
// C = -3, F = -4, B♭ = -5 ...). A stays at the reference pitch, so in Pythagorean intonation the open
// strings, tuned in pure fifths from A, are exactly in tune and every other note is a chain of pure fifths
// from them. That is also why spelling matters: F♯ is 3 fifths up (+5.9 cents) while G♭ is 9 fifths down
// (−17.6 cents), a Pythagorean comma apart, though both are the same piano key.

export const SYSTEMS = ['equal', 'pythagorean', 'just'];
export const SYSTEM_NAMES = { equal: 'Equal', pythagorean: 'Pythagorean', just: 'Just' };

const FIFTH = 1200 * Math.log2(3 / 2) - 700; // how much wider a pure fifth is than an equal one (1.955 cents)
const LETTERS = 'FCGDAEB'; // in fifths order, F = -4 from A
const mod = (n, m) => ((n % m) + m) % m;

// Pitch class (C = 0) of a line-of-fifths position.
export const pitchClassOf = (fifths) => mod(9 + 7 * fifths, 12);

// Line-of-fifths position of a letter (A–G) with a number of sharps (+) or flats (−).
export const fifthsOf = (letter, accidentals = 0) => LETTERS.indexOf(letter.toUpperCase()) - 4 + 7 * accidentals;

// The note's name as written: "F♯", "B♭", "C𝄪".
export function spell(fifths) {
  const i = fifths + 4;
  const acc = Math.floor(i / 7);
  const sign = acc > 0 ? (acc === 2 ? '𝄪' : '♯'.repeat(acc)) : acc < 0 ? (acc === -2 ? '𝄫' : '♭'.repeat(-acc)) : '';
  return LETTERS[mod(i, 7)] + sign;
}

// A key is { tonic: fifths position of its key note, minor: boolean }.
// Without a written spelling, a pitch is read as the spelling that suits the key: the scale's own notes,
// then the usual chromatic ones (raised 4th and 1st and lowered 3rd, 6th and 7th in major; raised 6th, 7th,
// 4th and 1st and lowered 2nd in minor).
export function fifthsInKey(key, pc) {
  const lo = key.tonic + (key.minor ? -5 : -4);
  for (let k = lo; k < lo + 12; k++) if (pitchClassOf(k) === pc) return k;
  return 0; // unreachable: any 12 consecutive fifths cover every pitch class
}

// Just intervals above the key note (cents), by semitones: 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 9/5, 15/8.
const JUST = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8].map((r) => 1200 * Math.log2(r));

// Cents from equal temperament at which pitch class `pc` should sit. `fifths` is the written spelling
// when known (from a score); otherwise the key decides it.
export function offset(system, key, pc, fifths = null) {
  if (system === 'pythagorean') return (fifths ?? fifthsInKey(key, pc)) * FIFTH;
  if (system === 'just') {
    // Pure intervals above the key note, which itself sits where a pure-fifths chain from A puts it
    const steps = mod(pc - pitchClassOf(key.tonic), 12);
    return key.tonic * FIFTH + JUST[steps] - 100 * steps;
  }
  return 0;
}

// ---------- keys ----------

// The usual spelling of each key note, by pitch class
const MAJOR_TONICS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR_TONICS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const parseName = (name) => fifthsOf(name[0], name.includes('♯') ? 1 : name.includes('♭') ? -1 : 0);

// The key with the usual spelling for a key note's pitch class.
export function keyFor(pc, minor) {
  return { tonic: parseName((minor ? MINOR_TONICS : MAJOR_TONICS)[mod(pc, 12)]), minor };
}

export const keyName = (key) => `${spell(key.tonic)} ${key.minor ? 'minor' : 'major'}`;

// Every key, for the key picker: [{ value, label, key }], majors then minors.
export const ALL_KEYS = [false, true].flatMap((minor) =>
  [...Array(12).keys()].map((pc) => {
    const key = keyFor(pc, minor);
    return { value: `${key.tonic}${minor ? 'm' : ''}`, label: keyName(key), key };
  }));

export const parseKey = (value) => ({ tonic: parseInt(value, 10), minor: String(value).endsWith('m') });
export const keyValue = (key) => `${key.tonic}${key.minor ? 'm' : ''}`;

// A key from an abcjs key signature ({ root: 'D', acc: '#' | 'b' | '', mode: 'm' | 'Dor' | ... }).
export function keyFromAbc(sig) {
  if (!/^[A-G]$/i.test(sig?.root ?? '')) return null;
  const tonic = fifthsOf(sig.root, sig.acc === '#' ? 1 : sig.acc === 'b' ? -1 : 0);
  const mode = (sig.mode || '').toLowerCase();
  return { tonic, minor: mode === 'm' || mode.startsWith('min') || mode.startsWith('aeo') };
}
