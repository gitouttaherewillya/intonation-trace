// node test/intonation.test.mjs
import { ALL_KEYS, fifthsInKey, keyFor, keyFromAbc, keyName, offset, spell } from '../intonation.js';

let failed = 0;
function check(label, got, want, tol = 0.05) {
  const ok = typeof want === 'number' ? Math.abs(got - want) <= tol : got === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${typeof got === 'number' ? got.toFixed(2) : got}${ok ? '' : ` (want ${want})`}`);
}

const D = keyFor(2, false), Am = keyFor(9, true), Fm = keyFor(5, true), Eb = keyFor(3, false);
check('D major name', keyName(D), 'D major');
check('E♭ major name', keyName(Eb), 'E♭ major');
check('C♯ minor name', keyName(keyFor(1, true)), 'C♯ minor');
check('24 keys', ALL_KEYS.length, 24);

// Spelling follows the key
check('pc 8 in A minor', spell(fifthsInKey(Am, 8)), 'G♯');
check('pc 8 in F minor', spell(fifthsInKey(Fm, 8)), 'A♭');
check('pc 6 in D major', spell(fifthsInKey(D, 6)), 'F♯');
check('pc 10 in D major', spell(fifthsInKey(D, 10)), 'B♭');
check('pc 3 in E♭ major', spell(fifthsInKey(Eb, 3)), 'E♭');

// Pythagorean: open strings exact, sharps high, flats low
check('Pyth A', offset('pythagorean', D, 9), 0);
check('Pyth E (pure fifth above A)', offset('pythagorean', D, 4), 1.96);
check('Pyth G', offset('pythagorean', D, 7), -3.91);
check('Pyth F♯ in D', offset('pythagorean', D, 6), 5.87);
check('Pyth C♯ in D (leading note)', offset('pythagorean', D, 1), 7.82);
check('Pyth B♭ in D', offset('pythagorean', D, 10), -9.78);
check('Pyth G♭ spelled', offset('pythagorean', D, 6, -9), -17.6);
check('F♯ − G♭ = Pythagorean comma', offset('pythagorean', D, 6, 3) - offset('pythagorean', D, 6, -9), 23.46);
check('Pyth major third D–F♯ wider than equal', offset('pythagorean', D, 6) - offset('pythagorean', D, 2), 7.82);

// Just: pure intervals above the key note
check('Just D (tonic, pure fifths from A)', offset('just', D, 2), -1.96);
check('Just A (fifth of D)', offset('just', D, 9), 0);
check('Just F♯ third is pure 5:4', offset('just', D, 6) - offset('just', D, 2), -13.69);
check('Just B sixth is 5:3', offset('just', D, 11) - offset('just', D, 2), -15.64);
check('Just C minor third in A minor', offset('just', Am, 0) - offset('just', Am, 9), 15.64);
check('Equal is zero', offset('equal', D, 6), 0);

// Keys from ABC key signatures
check('K:D', keyName(keyFromAbc({ root: 'D', acc: '', mode: '' })), 'D major');
check('K:Bbm', keyName(keyFromAbc({ root: 'B', acc: 'b', mode: 'm' })), 'B♭ minor');
check('K:F#m', keyName(keyFromAbc({ root: 'F', acc: '#', mode: 'm' })), 'F♯ minor');
check('K:none', keyFromAbc({ root: 'none', acc: '', mode: '' }), null);

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all passed');
