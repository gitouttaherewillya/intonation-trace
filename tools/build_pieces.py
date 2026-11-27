"""Generates pieces.js, the built-in practice library, from the melodies below.

Each melody is written once (at the octave noted) and shifted by whole octaves for each
instrument, so the versions can't drift apart. Run: python tools/build_pieces.py
"""
import json
import re
from pathlib import Path

CLEF = {'violin': '', 'viola': ' clef=alto', 'cello': ' clef=bass'}
NOTE = re.compile(r"([\^=_]*)([A-Ga-g])([,']*)")


def shift_octaves(body, octaves):
    """Moves every note in simple ABC music (no chord symbols or decorations) by whole octaves."""
    def move(m):
        acc, letter, marks = m.groups()
        octave = (5 if letter.islower() else 4) + marks.count("'") - marks.count(',') + octaves
        if octave >= 5:
            return acc + letter.lower() + "'" * (octave - 5)
        return acc + letter.upper() + ',' * (4 - octave)
    return NOTE.sub(move, body)


def abc(title, composer, meter, length, key, body, instrument, origin=''):
    lines = ['X:1', f'T:{title}']
    if composer:
        lines.append(f'C:{composer}')
    if origin:
        lines.append(f'O:{origin}')
    lines += [f'M:{meter}', f'L:{length}', f'K:{key}{CLEF[instrument]}', body.strip()]
    return '\n'.join(lines)


# Melodies, written at cello pitch (middle C = "C", so "D," is D3).
TWINKLE = """
D,D,A,A, | B,B,A,2 | G,G,F,F, | E,E,D,2 |
A,A,G,G, | F,F,E,2 | A,A,G,G, | F,F,E,2 |
D,D,A,A, | B,B,A,2 | G,G,F,F, | E,E,D,2 |]
"""
LIGHTLY_ROW = """
A,F,F,2 | G,E,E,2 | D,E,F,G, | A,A,A,2 |
A,F,F,2 | G,E,E,2 | D,F,A,A, | D,4 |
E,E,E,E, | E,F,G,2 | F,F,F,F, | F,G,A,2 |
A,F,F,2 | G,E,E,2 | D,F,A,A, | D,4 |]
"""
ODE_TO_JOY = """
F,F,G,A, | A,G,F,E, | D,D,E,F, | F,3/2E,/2E,2 |
F,F,G,A, | A,G,F,E, | D,D,E,F, | E,3/2D,/2D,2 |
E,E,F,D, | E,F,/2G,/2F,D, | E,F,/2G,/2F,E, | D,E,A,,2 |
F,F,G,A, | A,G,F,E, | D,D,E,F, | E,3/2D,/2D,2 |]
"""
# Minuet in G (Christian Petzold, from the Anna Magdalena Bach notebook), first section, two octaves
# below the original keyboard/violin pitch.
MINUET = """
|: D,2G,,A,,B,,C, | D,2G,,2G,,2 | E,2C,D,E,F, | G,2G,,2G,,2 |
C,2D,C,B,,A,, | B,,2C,B,,A,,G,, | F,,2G,,A,,B,,G,, | A,,6 |
D,2G,,A,,B,,C, | D,2G,,2G,,2 | E,2C,D,E,F, | G,2G,,2G,,2 |
C,2D,C,B,,A,, | B,,2C,B,,A,,G,, | A,,2B,,A,,G,,F,, | G,,6 :|
"""
# J. S. Bach, Cello Suite No. 1 in G major, BWV 1007, Prelude: opening bars.
BACH_PRELUDE = """
G,,D,B,A, B,D,B,D, G,,D,B,A, B,D,B,D, |
G,,E,CB, CE,CE, G,,E,CB, CE,CE, |
G,,F,CB, CF,CF, G,,F,CB, CF,CF, |]
"""

LETTERS = 'CDEFGAB'


def scale(key_letter, start_octave):
    """Two octaves up and down in quarter notes, ending on a whole note; the key signature supplies sharps."""
    i0 = LETTERS.index(key_letter)
    up = [(LETTERS[(i0 + k) % 7], start_octave + (i0 + k) // 7) for k in range(15)]
    notes = up + up[-2::-1]
    def name(letter, octave):
        return letter.lower() + "'" * (octave - 5) if octave >= 5 else letter + ',' * (4 - octave)
    tokens = [name(*n) for n in notes[:-1]] + [name(*notes[-1]) + '4']
    bars = [' '.join(tokens[i:i + 4]) for i in range(0, len(tokens), 4)]
    return ' | '.join(bars) + ' |]'


# (id, title, composer, meter, length, key, cello-pitch body, octave shift per instrument, origin)
SONGS = [
    ('twinkle', 'Twinkle, Twinkle, Little Star', 'Traditional (French)', '4/4', '1/4', 'D', TWINKLE,
     {'cello': 0, 'viola': 1, 'violin': 1}, ''),
    ('lightly-row', 'Lightly Row', 'Traditional (German)', '4/4', '1/4', 'D', LIGHTLY_ROW,
     {'cello': 0, 'viola': 1, 'violin': 1}, ''),
    ('ode-to-joy', 'Ode to Joy', 'Ludwig van Beethoven', '4/4', '1/4', 'D', ODE_TO_JOY,
     {'cello': 0, 'viola': 1, 'violin': 1}, 'Symphony No. 9, theme'),
    ('minuet-g', 'Minuet in G (first section)', 'Christian Petzold', '3/4', '1/8', 'G', MINUET,
     {'cello': 0, 'viola': 1, 'violin': 2}, 'Notebook for Anna Magdalena Bach'),
    ('bach-prelude', 'Cello Suite No. 1, Prelude (opening)', 'J. S. Bach', '4/4', '1/16', 'G', BACH_PRELUDE,
     {'cello': 0}, 'BWV 1007'),
]
SCALES = {
    'cello': [('C', 2), ('G', 2), ('D', 2)],
    'viola': [('C', 3), ('G', 3), ('D', 3)],
    'violin': [('G', 3), ('D', 4), ('A', 3)],
}

library = {}
for instrument in ('violin', 'viola', 'cello'):
    pieces = []
    for letter, octave in SCALES[instrument]:
        pieces.append({
            'id': f'scale-{letter.lower()}',
            'title': f'{letter} major scale, two octaves',
            'abc': abc(f'{letter} major scale, two octaves', '', '4/4', '1/4', letter, scale(letter, octave), instrument),
        })
    for pid, title, composer, meter, length, key, body, shifts, origin in SONGS:
        if instrument in shifts:
            pieces.append({
                'id': pid,
                'title': title,
                'abc': abc(title, composer, meter, length, key, shift_octaves(body, shifts[instrument]), instrument, origin),
            })
    library[instrument] = pieces

out = Path(__file__).resolve().parent.parent / 'pieces.js'
out.write_text(
    '// Built-in practice library: public-domain melodies in ABC notation.\n'
    '// Generated by tools/build_pieces.py — edit the melodies there, not here.\n\n'
    f'export const LIBRARY = {json.dumps(library, indent=2, ensure_ascii=False)};\n',
    encoding='utf-8',
)
print(f'wrote {out} ({sum(len(p) for p in library.values())} pieces)')
