// The synthesised string sound shared by the demo and the drone. A bowed string vibrates close to a
// sawtooth; the speakers hear it through filters standing in for the instrument's body resonances,
// plus a little room reverb.

const BODY_SCALE = { violin: 1, viola: 0.8, cello: 0.45 };

// Body filters, reverb and a master gain (which starts silent) to the speakers.
// Connect tones to `input`; set `out.gain` for volume.
export function createBody(ctx, instrument, lowestFreq) {
  const k = BODY_SCALE[instrument] ?? 1;
  const filters = [
    ['highpass', lowestFreq * 0.7, 0.7, 0],
    ['peaking', 280 * k, 2, 5],
    ['peaking', 500 * k, 3, 4],
    ['peaking', 2600 * k, 1.2, 4],
    ['lowpass', 4500 * Math.sqrt(k), 0.5, 0],
    ['lowpass', 4500 * Math.sqrt(k), 0.5, 0],
  ].map(([type, frequency, Q, gain]) => new BiquadFilterNode(ctx, { type, frequency, Q, gain }));
  filters.reduce((prev, f) => prev.connect(f));
  const body = filters[filters.length - 1];

  const out = ctx.createGain();
  out.gain.value = 0;
  const reverb = new ConvolverNode(ctx, { buffer: roomImpulse(ctx) });
  const wet = new GainNode(ctx, { gain: 0.35 });
  body.connect(out);
  body.connect(reverb).connect(wet).connect(out);
  out.connect(ctx.destination);
  return { input: filters[0], out };
}

function roomImpulse(ctx, seconds = 1.8) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4;
  }
  return ir;
}

// Plays a sequence of notes once: [{ freqs: [Hz, ...], start: s, dur: s }], times from now.
// Returns { now(): seconds since the first note, stop() }; onEnd runs when it finishes or is stopped.
export function playSequence(notes, { instrument, lowestFreq, onEnd = () => {} }) {
  const ctx = new AudioContext();
  const body = createBody(ctx, instrument, lowestFreq);
  const t0 = ctx.currentTime + 0.12;
  // One shared vibrato, faded in on each longer note through its own depth
  const lfo = new OscillatorNode(ctx, { frequency: 5.5 });
  lfo.start(t0);
  for (const n of notes) {
    const start = t0 + n.start;
    const end = start + Math.max(0.12, n.dur);
    for (const freq of n.freqs) {
      const osc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: freq });
      const env = new GainNode(ctx, { gain: 0 });
      const level = 0.24 / Math.sqrt(n.freqs.length);
      env.gain.setTargetAtTime(level, start, 0.03);
      env.gain.setTargetAtTime(level * 0.8, start + 0.15, 0.2);
      env.gain.setTargetAtTime(0, end - 0.08, 0.025);
      if (n.dur > 0.6) {
        const depth = new GainNode(ctx, { gain: 0 });
        depth.gain.setValueAtTime(0, start + 0.25);
        depth.gain.linearRampToValueAtTime(10, start + Math.min(0.8, n.dur - 0.1));
        lfo.connect(depth).connect(osc.detune);
      }
      osc.connect(env).connect(body.input);
      osc.start(start);
      osc.stop(end + 0.3);
    }
  }
  body.out.gain.value = 0.7;
  const total = notes.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    body.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    setTimeout(() => ctx.close().catch(() => {}), 400);
    onEnd();
  };
  const timer = setTimeout(finish, (total + 0.8) * 1000);
  ctx.resume();
  return { now: () => ctx.currentTime - t0, stop: finish };
}
