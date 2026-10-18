// Development only: bake the original FM instruments and effects, not browser timers.
// Run: node scripts/render-retro-audio.mjs
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import ts from "typescript";

const source = await readFile(new URL("../lib/audio/lofi-synth.ts", import.meta.url), "utf8");
const instrumentCode = ts.transpileModule(source.replaceAll("export ", ""), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None }
}).outputText;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const rendered = await page.evaluate(async (code) => {
    const instruments = new Function(`${code}; return { lofiProgression, scheduleLofiPad, scheduleLofiSub, scheduleLofiKick, scheduleLofiSnare, scheduleLofiHat };`)();
    // Seed the room's original random noise/reverb so regeneration is reproducible.
    let seed = 124398;
    Math.random = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
    const sampleRate = 44100;
    const loopFrames = Math.round(sampleRate * 16 * 60 / 74);
    const loopSeconds = loopFrames / sampleRate;
    const beatSeconds = loopSeconds / 16;
    const ctx = new OfflineAudioContext(2, loopFrames * 3, sampleRate);
    const pad = ctx.createGain(); pad.gain.value = 0.11;
    const drums = ctx.createGain(); drums.gain.value = 0.11;
    const pre = ctx.createGain();
    const saturation = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = i * 2 / 256 - 1;
      curve[i] = (Math.PI + 10) * x / (Math.PI + 10 * Math.abs(x));
    }
    saturation.curve = curve; saturation.oversample = "2x";
    const filter = ctx.createBiquadFilter(); filter.type = "lowpass";
    filter.frequency.value = 3000; filter.Q.value = 0.22;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18; compressor.knee.value = 12;
    compressor.ratio.value = 3; compressor.attack.value = 0.004; compressor.release.value = 0.18;
    const convolution = ctx.createConvolver();
    const impulse = ctx.createBuffer(2, Math.floor(sampleRate * 1.8), sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.6);
    }
    convolution.buffer = impulse;
    const reverb = ctx.createGain(); reverb.gain.value = 0.28;
    pad.connect(pre); pad.connect(convolution); convolution.connect(reverb); reverb.connect(pre);
    drums.connect(pre); pre.connect(saturation); saturation.connect(filter);
    filter.connect(compressor); compressor.connect(ctx.destination);
    const noise = ctx.createBuffer(1, sampleRate, sampleRate);
    const noiseData = noise.getChannelData(0);
    for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;
    // Three exact cycles allow tails and the compressor to settle before extraction.
    for (let index = 0; index < 48; index++) {
      const beat = index % 4;
      const step = instruments.lofiProgression[Math.floor(index / 4) % 4];
      const when = index * beatSeconds;
      instruments.scheduleLofiHat(ctx, drums, noise, when);
      instruments.scheduleLofiHat(ctx, drums, noise, when + beatSeconds * 0.55);
      if (beat === 0) {
        instruments.scheduleLofiKick(ctx, drums, when);
        instruments.scheduleLofiPad(ctx, pad, step.pad, when, beatSeconds * 3.2, 1);
        instruments.scheduleLofiSub(ctx, pad, step.bass, when, 1);
      } else if (beat === 1) {
        instruments.scheduleLofiSnare(ctx, drums, noise, when);
        instruments.scheduleLofiHat(ctx, drums, noise, when, true);
      } else if (beat === 2) {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.frequency.setValueAtTime(100, when); osc.frequency.exponentialRampToValueAtTime(44, when + 0.07);
        gain.gain.setValueAtTime(0.28, when); gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
        osc.connect(gain); gain.connect(drums); osc.start(when); osc.stop(when + 0.32);
        instruments.scheduleLofiPad(ctx, pad, step.pad, when, beatSeconds * 1.6, 0.52);
      } else instruments.scheduleLofiSnare(ctx, drums, noise, when, true);
    }
    const buffer = await ctx.startRendering();
    const previewContext = new OfflineAudioContext(2, sampleRate * 1.6, sampleRate);
    const previewGain = previewContext.createGain(); previewGain.gain.value = 0.18;
    previewGain.connect(previewContext.destination);
    instruments.scheduleLofiPad(previewContext, previewGain, [60, 64, 67, 71], 0, 1.4, 1);
    const preview = await previewContext.startRendering();
    function wav(audio, offset, frames) {
      const channels = audio.numberOfChannels;
      const output = new ArrayBuffer(44 + frames * channels * 2);
      const view = new DataView(output);
      const text = (at, value) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
      text(0, "RIFF"); view.setUint32(4, output.byteLength - 8, true); text(8, "WAVE");
      text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, channels, true); view.setUint32(24, audio.sampleRate, true);
      view.setUint32(28, audio.sampleRate * channels * 2, true);
      view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
      text(36, "data"); view.setUint32(40, output.byteLength - 44, true);
      for (let i = 0; i < frames; i++) for (let channel = 0; channel < channels; channel++) {
        const sample = Math.max(-1, Math.min(1, audio.getChannelData(channel)[offset + i]));
        view.setInt16(44 + (i * channels + channel) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      }
      // Base64 avoids serializing millions of individual sample numbers over CDP.
      const bytes = new Uint8Array(output); let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binary);
    }
    const seam = Array.from({ length: 2 }, (_, channel) => {
      const data = buffer.getChannelData(channel);
      return Math.abs(data[loopFrames] - data[loopFrames * 2 - 1]);
    });
    return { loop: wav(buffer, loopFrames, loopFrames), preview: wav(preview, 0, preview.length), seam, duration: loopSeconds };
  }, instrumentCode);
  await writeFile(new URL("../public/audio/retro-lofi.wav", import.meta.url), Buffer.from(rendered.loop, "base64"));
  await writeFile(new URL("../public/audio/retro-preview.wav", import.meta.url), Buffer.from(rendered.preview, "base64"));
  console.log(JSON.stringify({ duration: rendered.duration, seamDelta: rendered.seam }));
} finally { await browser.close(); }
