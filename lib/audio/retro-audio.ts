export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "blocked" | "error";

type AudioDependencies = {
  createContext: () => AudioContext | null;
  loadBuffer: (context: AudioContext, url: string) => Promise<AudioBuffer>;
  onStatus?: (status: PlaybackStatus) => void;
};

/** One source and one gain during music playback; no beat timers or live effects. */
export function createRetroAudioController(dependencies: AudioDependencies) {
  let context: AudioContext | null = null;
  let disposed = false;
  let visible = true;
  let wanted = false;
  let intent = 0;
  let status: PlaybackStatus = "idle";
  let source: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;
  let buffer: AudioBuffer | null = null;
  let startedAt = 0;
  let offset = 0;
  const oneShots = new Set<AudioScheduledSourceNode>();
  const cleanupShots = new Map<AudioScheduledSourceNode, () => void>();
  const pendingResumes = new Set<() => void>();

  const report = (next: PlaybackStatus) => {
    if (disposed || status === next) return;
    status = next;
    dependencies.onStatus?.(next);
  };
  const suspendIdle = () => {
    if (!source && oneShots.size === 0 && context?.state === "running") {
      void context.suspend().catch(() => {});
    }
  };
  const resume = (audio: AudioContext): Promise<boolean> => {
    if (audio.state === "running") return Promise.resolve(true);
    // Some autoplay policies leave resume() pending until a future user gesture.
    // Bound that wait so the UI can ask the user to enable playback explicitly.
    return new Promise(resolve => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true; clearTimeout(timeout); pendingResumes.delete(cancel); resolve(ok);
      };
      const cancel = () => finish(false);
      const timeout = setTimeout(cancel, 1200);
      pendingResumes.add(cancel);
      void audio.resume().then(() => {
        if (disposed || !visible || (settled && !wanted && oneShots.size === 0)) suspendIdle();
        finish(audio.state === "running");
      }, () => finish(false));
    });
  };
  const ensureAudioContext = async () => {
    if (disposed || !visible) return null;
    try {
      context ??= dependencies.createContext();
      if (!context || context.state === "closed") return null;
      if (context.state === "suspended" && !await resume(context)) {
        if (wanted && visible) report("blocked");
        return null;
      }
      if (disposed || !visible) { suspendIdle(); return null; }
      return context;
    } catch { report("blocked"); return null; }
  };
  const releaseMusic = (preservePosition: boolean) => {
    if (source) {
      if (preservePosition && context && buffer) offset = (offset + context.currentTime - startedAt) % buffer.duration;
      source.onended = null;
      source.stop(); source.disconnect(); source = null;
      gain?.disconnect(); gain = null;
    }
    if (!preservePosition) offset = 0;
    suspendIdle();
  };
  const startAmbient = async () => {
    if (disposed) return;
    wanted = true;
    if (!visible) { report("paused"); return; }
    if (source) return;
    const request = ++intent;
    report("loading");
    const audio = await ensureAudioContext();
    if (!audio) { if (request === intent) report("blocked"); return; }
    if (disposed || request !== intent || !wanted || !visible) { suspendIdle(); return; }
    try {
      const decoded = buffer ?? await dependencies.loadBuffer(audio, "/audio/retro-lofi.wav");
      if (disposed || request !== intent || !wanted || !visible) { suspendIdle(); return; }
      buffer = decoded;
      // The context may have suspended while the lazy asset was loading.
      if (audio.state === "suspended" && !await resume(audio)) { report("blocked"); return; }
      if (disposed || request !== intent || !wanted || !visible) { suspendIdle(); return; }
      const next = audio.createBufferSource();
      const volume = audio.createGain();
      next.buffer = decoded; next.loop = true;
      volume.gain.setValueAtTime(0, audio.currentTime);
      volume.gain.linearRampToValueAtTime(1, audio.currentTime + 0.03);
      next.connect(volume); volume.connect(audio.destination);
      source = next; gain = volume; startedAt = audio.currentTime;
      next.start(0, offset % decoded.duration);
      report("playing");
    } catch {
      if (!disposed && request === intent) { releaseMusic(false); report("error"); }
    }
  };
  const stopAmbient = () => {
    wanted = false; intent++;
    for (const cancel of pendingResumes) cancel();
    releaseMusic(false); report("idle");
  };
  const trackOneShot = (node: AudioScheduledSourceNode, cleanup: () => void) => {
    oneShots.add(node); cleanupShots.set(node, cleanup);
    node.onended = () => {
      node.onended = null; oneShots.delete(node); cleanupShots.delete(node);
      cleanup(); suspendIdle();
    };
  };
  const playJazzPreview = async () => {
    const audio = await ensureAudioContext();
    if (!audio) return;
    try {
      const preview = await dependencies.loadBuffer(audio, "/audio/retro-preview.wav");
      if (disposed || !visible) { suspendIdle(); return; }
      if (audio.state === "suspended" && !await resume(audio)) { report("blocked"); return; }
      if (disposed || !visible) { suspendIdle(); return; }
      const node = audio.createBufferSource(); node.buffer = preview;
      node.connect(audio.destination);
      trackOneShot(node, () => node.disconnect()); node.start();
    } catch { suspendIdle(); report("error"); }
  };
  const playTing = async () => {
    const audio = await ensureAudioContext();
    if (!audio || disposed || !visible) return;
    const node = audio.createOscillator();
    const volume = audio.createGain(); node.frequency.value = 880;
    volume.gain.value = 0.05;
    // A short release prevents a click without changing the familiar completion tone.
    volume.gain.setValueAtTime(0.05, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.35);
    node.connect(volume); volume.connect(audio.destination);
    trackOneShot(node, () => { node.disconnect(); volume.disconnect(); });
    node.start(); node.stop(audio.currentTime + 0.35);
  };
  const clearOneShots = () => {
    for (const node of oneShots) {
      node.onended = null;
      try { node.stop(); } catch { /* A naturally ended source is already stopped. */ }
      cleanupShots.get(node)?.();
    }
    oneShots.clear(); cleanupShots.clear();
  };
  const setVisible = (next: boolean) => {
    if (visible === next || disposed) return;
    visible = next; intent++;
    if (!next) {
      for (const cancel of pendingResumes) cancel();
      releaseMusic(true); clearOneShots(); suspendIdle();
      report(wanted ? "paused" : "idle");
    } else if (wanted) void startAmbient();
  };
  const dispose = () => {
    disposed = true; wanted = false; intent++;
    for (const cancel of pendingResumes) cancel();
    releaseMusic(false); clearOneShots(); buffer = null;
    if (context && context.state !== "closed") void context.close().catch(() => {});
    context = null;
  };
  return { ensureAudioContext, startAmbient, stopAmbient, playJazzPreview, playTing, setVisible, dispose };
}
