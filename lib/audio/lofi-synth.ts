// Original retro instruments, used only when generating the bundled audio assets.
export const lofiProgression = [
  { pad: [62, 65, 69, 72], bass: 38 },  // Dm7
  { pad: [55, 59, 62, 65], bass: 43 },  // G7
  { pad: [60, 64, 67, 71], bass: 36 },  // Cmaj7
  { pad: [57, 60, 64, 67], bass: 33 },  // Am7
];

export function midiToFrequency(note: number) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export function createNoiseBuffer(context: BaseAudioContext) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.random() * 2 - 1;
  }
  return buffer;
}

// FM synthesis Rhodes electric piano — modulator at 1:1 ratio gives the
// characteristic bell transient that decays into a warm sine sustain.
export function scheduleLofiPad(
  ctx: BaseAudioContext,
  dest: AudioNode,
  notes: number[],
  when: number,
  duration: number,
  velocity = 1
) {
  notes.forEach((midi, i) => {
    const freq = midiToFrequency(midi);
    const vel = (i === 0 ? 0.055 : 0.038) * velocity;

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modDepth = ctx.createGain();
    const envGain = ctx.createGain();

    carrier.type = "sine";
    modulator.type = "sine";
    carrier.frequency.value = freq;
    modulator.frequency.value = freq; // 1:1 ratio = Rhodes character

    // Modulation index falls from high→low: bright attack, warm sustain
    const modIdx = freq * 1.1;
    modDepth.gain.setValueAtTime(modIdx, when);
    modDepth.gain.exponentialRampToValueAtTime(modIdx * 0.07, when + 0.16);
    modDepth.gain.exponentialRampToValueAtTime(modIdx * 0.012, when + duration);

    // Amplitude: fast attack, sustain, long tail
    envGain.gain.setValueAtTime(0.0001, when);
    envGain.gain.linearRampToValueAtTime(vel, when + 0.012);
    envGain.gain.exponentialRampToValueAtTime(vel * 0.58, when + 0.22);
    envGain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    modulator.connect(modDepth);
    modDepth.connect(carrier.frequency); // FM modulation
    carrier.connect(envGain);
    envGain.connect(dest);

    modulator.start(when);
    carrier.start(when);
    modulator.stop(when + duration + 0.1);
    carrier.stop(when + duration + 0.1);
    modulator.onended = () => { modulator.disconnect(); modDepth.disconnect(); };
    carrier.onended = () => { carrier.disconnect(); envGain.disconnect(); };
  });
}

export function scheduleLofiSub(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  when: number,
  velocity = 1
) {
  // Sub sine + very faint octave-up harmonic for body
  [0, 12].forEach((octShift, i) => {
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = midiToFrequency(midi + octShift);
    filt.type = "lowpass";
    filt.frequency.value = i === 0 ? 280 : 600;
    filt.Q.value = 0.6;
    const peak = i === 0 ? 0.20 * velocity : 0.05 * velocity;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.04);
    g.gain.exponentialRampToValueAtTime(peak * 0.38, when + 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 1.35);
    osc.connect(filt);
    filt.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + 1.45);
    osc.onended = () => { osc.disconnect(); filt.disconnect(); g.disconnect(); };
  });
}

export function scheduleLofiKick(ctx: BaseAudioContext, dest: AudioNode, when: number) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(130, when);
  osc.frequency.exponentialRampToValueAtTime(44, when + 0.09);
  g.gain.setValueAtTime(0.6, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.36);
  osc.connect(g);
  g.connect(dest);
  osc.start(when);
  osc.stop(when + 0.40);
  osc.onended = () => { osc.disconnect(); g.disconnect(); };
}

export function scheduleLofiSnare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  when: number,
  accent = false
) {
  const src = ctx.createBufferSource();
  const hp = ctx.createBiquadFilter();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuffer;
  hp.type = "highpass";
  hp.frequency.value = 900;
  lp.type = "lowpass";
  lp.frequency.value = 4500;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(accent ? 0.016 : 0.009, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.12);
  src.connect(hp);
  hp.connect(lp);
  lp.connect(g);
  g.connect(dest);
  src.start(when);
  src.stop(when + 0.14);
  src.onended = () => { src.disconnect(); hp.disconnect(); lp.disconnect(); g.disconnect(); };
}

export function scheduleLofiHat(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  when: number,
  open = false
) {
  const src = ctx.createBufferSource();
  const hp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuffer;
  hp.type = "highpass";
  hp.frequency.value = 8000;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(open ? 0.005 : 0.003, when + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, when + (open ? 0.14 : 0.055));
  src.connect(hp);
  hp.connect(g);
  g.connect(dest);
  src.start(when);
  src.stop(when + (open ? 0.16 : 0.07));
  src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); };
}
