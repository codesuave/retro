// Native Web Audio lifecycle/asset smoke check, with no database or board mutations.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import ts from "typescript";

const code = ts.transpileModule(
  (await readFile(new URL("../lib/audio/retro-audio.ts", import.meta.url), "utf8")).replaceAll("export ", ""),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }
).outputText;
const loop = await readFile(new URL("../public/audio/retro-lofi.wav", import.meta.url));
const preview = await readFile(new URL("../public/audio/retro-preview.wav", import.meta.url));
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const page = await browser.newPage();
  await page.route("https://retro-audio.test/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    return route.fulfill(pathname.endsWith(".wav")
      ? { contentType: "audio/wav", body: pathname.includes("preview") ? preview : loop }
      : { contentType: "text/html", body: "<!doctype html><title>Audio lifecycle check</title>" });
  });
  await page.goto("https://retro-audio.test/");
  const results = await page.evaluate(async code => {
    const create = new Function(`${code}; return createRetroAudioController;`)();
    const context = new AudioContext();
    let activeSources = 0; let activeGains = 0; let peakNodes = 0;
    const createSource = context.createBufferSource.bind(context);
    const createGain = context.createGain.bind(context);
    context.createBufferSource = () => {
      const node = createSource(); activeSources++; peakNodes = Math.max(peakNodes, activeSources + activeGains);
      const disconnect = node.disconnect.bind(node); let connected = true;
      node.disconnect = () => { if (connected) activeSources--; connected = false; disconnect(); };
      return node;
    };
    context.createGain = () => {
      const node = createGain(); activeGains++; peakNodes = Math.max(peakNodes, activeSources + activeGains);
      const disconnect = node.disconnect.bind(node); let connected = true;
      node.disconnect = () => { if (connected) activeGains--; connected = false; disconnect(); };
      return node;
    };
    const statuses = [];
    const cache = new Map(); let loads = 0;
    const audio = create({ createContext: () => context, onStatus: status => statuses.push(status),
      loadBuffer: (_ctx, url) => {
        if (!cache.has(url)) { loads++; cache.set(url, fetch(url).then(response => response.arrayBuffer()).then(bytes => context.decodeAudioData(bytes))); }
        return cache.get(url);
      } });
    const wait = ms => new Promise(done => setTimeout(done, ms));
    const initiallyLoaded = loads;
    for (let i = 0; i < 20; i++) { await audio.startAmbient(); audio.stopAmbient(); }
    await audio.startAmbient(); await wait(100);
    const playing = { activeSources, activeGains, state: context.state };
    audio.setVisible(false); await wait(50);
    const hidden = { activeSources, activeGains, state: context.state };
    audio.setVisible(true); await wait(100);
    const resumed = statuses.at(-1);
    audio.stopAmbient();
    await audio.playJazzPreview(); await wait(1750);
    const ended = { activeSources, activeGains, state: context.state };
    const buffer = await cache.get("/audio/retro-lofi.wav");
    let energy = 0;
    const samples = buffer.getChannelData(0);
    for (const sample of samples) energy += sample * sample;
    audio.dispose(); await wait(20);
    return { initiallyLoaded, loads, peakNodes, playing, hidden, resumed, ended, duration: buffer.duration,
      rms: Math.sqrt(energy / samples.length), disposedState: context.state };
  }, code);
  assert.equal(results.initiallyLoaded, 0);
  assert.equal(results.loads, 2);
  assert.deepEqual(results.playing, { activeSources: 1, activeGains: 1, state: "running" });
  assert.deepEqual(results.hidden, { activeSources: 0, activeGains: 0, state: "suspended" });
  assert.deepEqual(results.ended, { activeSources: 0, activeGains: 0, state: "suspended" });
  assert.equal(results.resumed, "playing");
  assert.equal(results.disposedState, "closed");
  assert.equal(results.peakNodes, 2);
  assert.ok(results.duration > 12.9 && results.duration < 13.1);
  assert.ok(results.rms > 0.001 && results.rms < 0.5);
  console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
