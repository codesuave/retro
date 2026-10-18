import assert from "node:assert/strict";
import test from "node:test";
import { createRetroAudioController } from "../lib/audio/retro-audio";

function fixture() {
  const sources: any[] = [];
  const gains: any[] = [];
  const statuses: string[] = [];
  const context = {
    state: "suspended", currentTime: 0, destination: {}, resumes: 0, suspends: 0, closes: 0,
    async resume() { this.resumes++; this.state = "running"; },
    async suspend() { this.suspends++; this.state = "suspended"; },
    async close() { this.closes++; this.state = "closed"; },
    createBufferSource() {
      const source = { buffer: null, loop: false, onended: null, starts: [] as number[][], stopped: 0, disconnected: 0,
        connect() {}, start(...args: number[]) { this.starts.push(args); }, stop() { this.stopped++; }, disconnect() { this.disconnected++; } };
      sources.push(source); return source;
    },
    createGain() {
      const gain = { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        disconnected: 0, connect() {}, disconnect() { this.disconnected++; } };
      gains.push(gain); return gain;
    },
    createOscillator() { const oscillator = this.createBufferSource() as any; oscillator.frequency = { value: 0 }; return oscillator; }
  };
  const buffer = { duration: 13 } as AudioBuffer;
  let loader: (url: string) => Promise<AudioBuffer> = async () => buffer;
  const audio = createRetroAudioController({
    createContext: () => context as unknown as AudioContext,
    loadBuffer: (_context, url) => loader(url),
    onStatus: next => statuses.push(next)
  });
  return { audio, context, sources, gains, statuses, buffer, setLoader(next: typeof loader) { loader = next; } };
}

test("music creates a constant-size graph and frees it across repeated toggles", async () => {
  const f = fixture();
  for (let i = 0; i < 20; i++) {
    await f.audio.startAmbient();
    await f.audio.startAmbient();
    assert.equal(f.sources.length, i + 1);
    assert.equal(f.sources[i].loop, true);
    f.audio.stopAmbient();
    assert.equal(f.sources[i].stopped, 1);
    assert.equal(f.sources[i].disconnected, 1);
    assert.equal(f.gains[i].disconnected, 1);
    assert.equal(f.context.state, "suspended");
  }
  f.audio.dispose(); assert.equal(f.context.closes, 1);
});

test("stopping or disposing during a lazy load prevents late playback", async () => {
  for (const action of ["stopAmbient", "dispose"] as const) {
    const f = fixture();
    let resolve!: (buffer: AudioBuffer) => void;
    f.setLoader(() => new Promise(done => { resolve = done; }));
    const start = f.audio.startAmbient();
    await new Promise(done => setImmediate(done));
    f.audio[action](); resolve(f.buffer); await start;
    assert.equal(f.sources.length, 0);
    assert.notEqual(f.context.state, "running");
    f.audio.dispose();
  }
});

test("hidden tabs stop audio, preserve position, and resume only requested music", async () => {
  const f = fixture();
  await f.audio.startAmbient();
  f.context.currentTime = 5;
  f.audio.setVisible(false);
  assert.equal(f.sources[0].stopped, 1);
  assert.equal(f.context.state, "suspended");
  assert.equal(f.statuses.at(-1), "paused");
  await f.audio.playTing(); await f.audio.playJazzPreview();
  assert.equal(f.sources.length, 1);
  f.audio.setVisible(true);
  await new Promise(done => setImmediate(done));
  assert.deepEqual(f.sources[1].starts, [[0, 5]]);
  f.audio.setVisible(false); f.audio.stopAmbient(); f.audio.setVisible(true);
  await new Promise(done => setImmediate(done));
  assert.equal(f.sources.length, 2);
  f.audio.dispose();
});

test("music and previews clean up without suspending a still-active source", async () => {
  const f = fixture();
  await f.audio.startAmbient(); await f.audio.playJazzPreview();
  f.sources[1].onended();
  assert.equal(f.sources[1].disconnected, 1);
  assert.equal(f.context.state, "running");
  f.audio.stopAmbient(); assert.equal(f.context.state, "suspended");
  await f.audio.playTing();
  f.sources[2].onended();
  assert.equal(f.sources[2].disconnected, 1);
  assert.equal(f.context.state, "suspended");
  f.audio.dispose();
});

test("failed asset load is recoverable and leaves the audio context idle", async () => {
  const f = fixture();
  f.setLoader(async () => { throw new Error("offline"); });
  await f.audio.startAmbient();
  assert.equal(f.statuses.at(-1), "error");
  assert.equal(f.context.state, "suspended");
  f.setLoader(async () => f.buffer);
  await f.audio.startAmbient(); assert.equal(f.statuses.at(-1), "playing");
  f.audio.dispose();
});

test("a pending autoplay resume can be cancelled without creating audio later", async () => {
  const f = fixture();
  let allow!: () => void;
  f.context.resume = () => new Promise<void>(done => { allow = () => { f.context.state = "running"; done(); }; });
  const start = f.audio.startAmbient();
  f.audio.stopAmbient(); await start;
  allow(); await new Promise(done => setImmediate(done));
  assert.equal(f.sources.length, 0);
  assert.equal(f.context.state, "suspended");
  assert.equal(f.statuses.at(-1), "idle");
  f.audio.dispose();
});
