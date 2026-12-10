// A sustained drone on one note (optionally with a pure fifth above) for a set time, using the
// same string sound as the demo. Its own audio context, so it never feeds the pitch detector.

import { createBody } from './voice.js';

const LEVEL = 0.7;       // master volume while sounding
const FIFTH_LEVEL = 0.6; // the fifth, relative to the note

export function createDrone({ onTick, onEnd }) {
  let ctx = null;
  let voice = null; // { body, root: { osc, gain }, fifth: { osc, gain } }
  let startedAt = 0; // performance.now() when it started
  let endsAt = 0;    // ...and when it stops
  let timer = null;
  let ending = false;

  function tone(freq, level) {
    const osc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: freq });
    const gain = new GainNode(ctx, { gain: level });
    osc.connect(gain).connect(voice.body.input);
    osc.start();
    return { osc, gain };
  }

  // Starts (or retunes) the drone. `freq` in Hz; `fifth` adds a pure 3:2 fifth above.
  async function play({ freq, fifth, minutes, instrument, lowestFreq }) {
    if (!ctx) {
      ctx = new AudioContext();
      voice = { body: createBody(ctx, instrument, lowestFreq) };
      // A slow, slight swell, like a long bow, so the sound doesn't feel frozen
      const swell = new OscillatorNode(ctx, { frequency: 0.13 });
      const depth = new GainNode(ctx, { gain: 0.05 });
      const level = new GainNode(ctx, { gain: 1 });
      swell.connect(depth).connect(level.gain);
      swell.start();
      level.connect(voice.body.input);
      voice.body = { ...voice.body, input: level };
      voice.root = tone(freq, 0.22);
      voice.fifth = tone(freq * 1.5, 0);
      await ctx.resume();
      voice.body.out.gain.setTargetAtTime(LEVEL, ctx.currentTime, 0.25);
      startedAt = performance.now();
      endsAt = startedAt + minutes * 60000;
      timer = setInterval(check, 250);
    }
    const t = ctx.currentTime;
    // Glide to a new note rather than jumping, as a player would
    voice.root.osc.frequency.setTargetAtTime(freq, t, 0.03);
    voice.fifth.osc.frequency.setTargetAtTime(freq * 1.5, t, 0.03);
    voice.fifth.gain.gain.setTargetAtTime(fifth ? 0.22 * FIFTH_LEVEL : 0, t, 0.08);
    onTick(remaining());
  }

  function remaining() {
    return ctx ? Math.max(0, (endsAt - performance.now()) / 1000) : 0;
  }

  function check() {
    const left = remaining();
    onTick(left);
    // Fade over the last three seconds
    if (!ending && left <= 3) {
      ending = true;
      voice.body.out.gain.setTargetAtTime(0, ctx.currentTime, 0.8);
    }
    if (left <= 0) stop();
  }

  function stop() {
    if (!ctx) return;
    clearInterval(timer);
    const closing = ctx;
    voice.body.out.gain.setTargetAtTime(0, closing.currentTime, 0.08);
    setTimeout(() => closing.close().catch(() => {}), 500);
    ctx = null;
    voice = null;
    ending = false;
    onEnd();
  }

  return {
    play,
    stop,
    get playing() { return ctx !== null; },
    // Change the length while it plays: the total time from when it started (at least a few seconds more)
    setMinutes(minutes) {
      if (!ctx) return;
      endsAt = Math.max(startedAt + minutes * 60000, performance.now() + 5000);
      if (ending) {
        ending = false;
        voice.body.out.gain.setTargetAtTime(LEVEL, ctx.currentTime, 0.25);
      }
      onTick(remaining());
    },
  };
}
