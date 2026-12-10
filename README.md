# Intonation Trace

A real-time intonation display for violin, viola and cello practice. Play into your device's microphone and see:

- **Tuner needle**: how far the current note is from where it should be, moving left when flat and right when sharp, with the in-tune zone shaded green. Small marks show where the note would sit in the other intonation systems (see [Intonation](#intonation)).
- **Pitch trace**: your pitch over time beside a piano keyboard, with the open strings drawn as bold lines. It is green when in tune, red when flat and blue when sharp, and the ribbon gets thicker as you play louder. Each semitone has its own evenly spaced line. On the keyboard, black keys sit on their line and white keys stretch to meet them, so the keys either side of B–C and E–F look a little different from a real keyboard. The key you are playing lights up in its intonation colour.

Colours, the needle and the cents number follow the centre of your vibrato (averaged over about two cycles). The trace still shows the vibrato itself.

There are four modes:

- **Free play**: play anything and watch the display.
- **Practise a piece**: sheet music scrolls past and waits for each note. Play the highlighted note and the score moves on to the next one, colouring the note you played green, red or blue for how in tune it was. See [Practise a piece](#practise-a-piece).
- **Tune**: tune your open strings. See [Tune](#tune).
- **Drone**: hold a note for a set time to play against. See [Drone](#drone).

It runs entirely in the browser. Audio never leaves your device.

## Use it

Open the GitHub Pages site, press **Start listening** and allow microphone access. **Watch a demo** plays a short tune through the display, with notes that land out of tune and are then corrected, so you can see how it works without an instrument. The demo starts muted. Tap **Sound off** to hear it through a simple synthesised violin-family voice.

- **Instrument** sets the open-string reference lines and the lowest pitch the detector looks for.
- **A4** sets the reference pitch (e.g. 442).
- **Pause** (or the space bar) freezes the display so you can look at a passage.
- **Playback** (optional, off by default): tick *Record this session so I can play it back* on the start screen, or *Record sessions for playback* in Settings. A red **● Rec** badge shows while recording. Press **Stop** and a playback bar appears. Play it back to hear yourself with the trace scrolling in sync, drag the slider to any moment, or **Save** the recording as an audio file. Recordings stay in your browser, are visible only to you, and are never uploaded. They are cleared when you close the page or record again, and ✕ discards one straight away.
- **Settings**
  - *Open strings*: draw the string lines in pure 3:2 fifths tuned from the A string, which is how string players tune, or in equal temperament.
  - *Green (in-tune) zone*: how many cents either side of a note counts as in tune (default ±5, about the smallest difference most people can hear on a sustained note).
  - *Time window*: how many seconds of history are shown.
  - *Mic sensitivity*: the level below which sound is ignored. Play a note and watch the meter. The marker should sit below your playing level and above the room noise.
  - *Stop listening after*: switch the microphone off after this many minutes without playing (default 10).

The microphone is always switched off as soon as you leave the page, for example when you switch apps, lock the phone or change tab.

Tips: put the phone or laptop on your music stand, about a metre away. The screen stays awake while the display is listening, in browsers that support it.

## Intonation

What counts as in tune depends on the music, so you choose what notes are judged against. The choice sits beside the mode switch.

- **Equal**: equal temperament, as on a piano. Every semitone is the same size.
- **Pythagorean** (*Pyth.* on small screens): every note is a chain of pure fifths from the open strings, which stay exactly in tune. Sharps sit high and flats sit low. For example, in D major F♯ is about 6 cents above the piano and C♯ about 8 cents above it, and a B♭ is about 10 cents below it. This suits scales and melodic playing.
- **Just**: pure intervals above the key note, as when playing against a drone. Major thirds and sixths sit low (14–16 cents below the piano) and minor ones high.

**Key** (`− D major +`): − and + move the key note down or up a semitone, and tapping the name lists every major and minor key. The key decides how each pitch is spelled, which matters in Pythagorean intonation: F♯ and G♭ are the same piano key but about 23 cents apart. It also sets the key note for just intonation, and the note names shown (G♯ in A major, A♭ in F minor).

In **Practise a piece** the key comes from the score, and each note is judged as it is written, so a piece that modulates is followed note by note in Pythagorean intonation.

On the needle's scale, the centre line is the chosen system. Thin marks labelled *equal*, *Pyth.* and *just* show where the note would sit in the others. Systems within a few cents of each other share a mark. These marks are a guide, not a verdict: expressive intonation (a leading note pushed higher still, or adjusting to a piano) is the player's call.

The demo plays in whichever system is selected. The pitch chart's lines stay evenly spaced, one per semitone, so a Pythagorean F♯ draws slightly above its line while showing green.

## Tune

Choose **Tune** (or *tune your strings* on the start screen) and play an open string. The app finds the nearest string and shows its name, the needle and the cents for that string only. A drawing of the instrument (scroll, pegs, fingerboard, bridge and fine tuners) labels each peg with its string's target pitch. The string you are playing lights up in its intonation colour, with its peg and fine tuner, and a line below says *in tune*, *flat: tune up* or *sharp: tune down*. The last reading stays up for 2½ seconds after the string stops sounding, so a plucked note can be read before it dies away. Tap a peg or its label to hear that string's pitch for four seconds, to tune by ear against. The pegs follow the usual layout seen from the front: lowest string upper left, second string lower left, third string lower right, top string upper right.

Strings are tuned in **pure fifths** by default: A at your A4 and each other string a beatless 3:2 fifth from its neighbour, the way string players tune (on a violin, G 195.6, D 293.3, A 440, E 660). These are also the pitches Pythagorean intonation is built on. Choose **Equal** to match a piano instead. This is the same setting as *Open strings* in Settings.

## Drone

Choose **Drone** (or *play a drone* on the start screen) for a sustained note to practise intonation against. It doesn't use the microphone.

- **Pick the note** by tapping a key on the keyboard (now wider, with every key named), with **− / +** to move a semitone, by tapping the note name for a list, or with the instrument's string buttons. Tap the sounding key again to stop.
- **Length** (default 6 minutes): − and + step through 1–10, 12, 15, 20, 25, 30, 40, 45 and 60 minutes, and tapping the length lists them. Changing it while the drone plays sets its total length. The drone fades out at the end, and a countdown shows the time left.
- **Add a pure fifth above** for an open-fifth drone.
- **Play drone / Stop**, or the space bar.

The drone uses the demo's string sound. Its notes are tuned as the open strings are (pure fifths from A by default), so a D drone matches your D string. Leaving Drone mode stops it, and the screen stays awake while it plays.

## Practise a piece

Choose **Practise a piece**, pick something from the list and start listening. A gold band marks the note to play, and the same note is highlighted on the keyboard and pitch chart. The score waits until it hears that note held steadily (about a tenth of a second) and then moves on. There is no tempo, so take each note at your own pace. A repeated note needs a fresh bow stroke (a change of note, a lift, or a re-attack).

- **♫ Listen** plays the piece from the current note in the demo's string voice, with the gold cursor following, so you can hear how it goes. It plays in the chosen intonation system. The tempo control beside it (`− 72 bpm +`) starts at the tempo in the score's `Q:` line, or 72 beats a minute if there isn't one. − and + step through metronome markings, tapping the tempo lists them, and **Reset** returns to the score's tempo. A change applies straight away, and each piece starts at its own tempo. Your place in the piece doesn't change, and the score ignores the microphone while it plays. Press **Stop** to end it early.
- **◀ / ▶** (or the arrow keys) go back a note or skip one if you get stuck. You can also tap a note on the score to jump to it.
- **Restart** starts the piece again. At the end you get a summary of how many notes were in the green zone.
- Notes outside the instrument's range are greyed out and skipped automatically.
- **Watch a demo** plays the selected piece, so you can hear how it goes and watch the score follow.

### The library

Public-domain pieces, in a version for each instrument (the Bach is cello only):

- G, D, C or A major scales over two octaves (depending on the instrument)
- Twinkle, Twinkle, Little Star
- Lightly Row
- Ode to Joy (Beethoven)
- Minuet in G, first section (Petzold, from the Anna Magdalena Bach notebook)
- Cello Suite No. 1 in G, Prelude: opening bars (J. S. Bach)

### Adding your own

Pieces are written in [ABC notation](https://abcnotation.com/learn), a plain-text music format that AI assistants know well. Choose **Add your own…**, copy the prompt shown (it is tailored to your instrument's range and clef), and give it to an AI assistant with a photo or PDF of the music. Paste the ABC it returns, or load a `.abc` file. The app checks the piece straight away and tells you how many notes it found, their range, and any that are outside your instrument's range. Your pieces are saved in this browser only.

The format the app expects:

```abc
X:1
T:Title
C:Composer
M:3/4
L:1/8
K:G clef=bass
|: D,2 G,,A,,B,,C, | D,2 G,,2 G,,2 :|
```

- One melodic line. For chords and double stops, any of the notes counts.
- Repeats (`|: :|`) and first and second endings (`[1`, `[2`) are followed in playing order, and tied notes count once.
- Grace notes are ignored. Chord symbols, lyrics and other text are fine but not shown.
- Use `clef=bass` for cello, `clef=alto` for viola, and the default treble clef for violin.

## How it works

- `pitch.js`: a [YIN](http://audition.ens.fr/adc/pdf/2002_JASA_YIN.pdf) fundamental-frequency detector. It uses parabolic interpolation, and high notes are measured across several periods for sub-cent accuracy.
- `app.js`: microphone capture (echo cancellation, noise suppression and auto-gain are turned off), median smoothing, and the canvas drawing. The first ~45 ms of each note are held back until the analysis window holds only that note, because a window straddling the onset reads several cents sharp. Recording uses `MediaRecorder`.
- `practice.js` and `score.js`: practice mode. Pieces are drawn with [abcjs](https://github.com/paulrosen/abcjs) (MIT licence, version 6.7.2, kept in `vendor/` and loaded only when practice mode is opened). The notes to play come from abcjs's playback sequence, so key signatures, accidentals, ties and repeats are handled the same way a player reads them.
- `intonation.js`: where each note should sit in equal, Pythagorean and just intonation, worked out on the line of fifths from A, plus key spelling. `score.js` reads each note's written spelling from the letter on the staff, so F♯ and G♭ are told apart.
- `voice.js`: the synthesised string sound (body resonances and room reverb) shared by the demo and the drone. `drone.js`: the drone, with its own audio context so it never reaches the pitch detector.
- `pieces.js`: the built-in library, generated by `tools/build_pieces.py`. Each melody is written once and shifted by whole octaves for each instrument.
- No build step. It is a static site.

## Develop

```sh
python -m http.server 8000   # then open http://localhost:8000 (localhost counts as secure, so the mic works)
node test/pitch.test.mjs     # detector accuracy checks from cello C2 to violin C7
node test/intonation.test.mjs # Pythagorean and just targets, key spelling
python tools/build_pieces.py # regenerate pieces.js after editing the library
```

Open `test/library-check.html` to render every library piece and list its key, its notes as spelled, its range and any notation problems.

Add `?demo` to the URL to start the demo straight away.
