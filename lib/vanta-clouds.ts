import type { CloudsPalette } from './clouds-palette';

const speed = 1.6;

export type CloudsController = {
  pause(): void;
  resume(): void;
  destroy(): void;
};

export async function createClouds({
  host,
  palette,
  signal,
  onFallback
}: {
  host: HTMLDivElement;
  palette: CloudsPalette;
  signal: AbortSignal;
  onFallback(): void;
}): Promise<CloudsController | null> {
  const [three, { default: clouds }] = await Promise.all([
    import('three'),
    import('vanta/dist/vanta.clouds.min')
  ]);

  if (signal.aborted) return null;

  // Vanta mutates Color.prototype and assumes a DPR of one in its shader resolution.
  class CloudsColor extends three.Color {}
  const allocated: { renderer: InstanceType<typeof three.WebGLRenderer> | null } = { renderer: null };
  class CloudsRenderer extends three.WebGLRenderer {
    constructor() {
      super({ alpha: true, antialias: false, powerPreference: 'low-power' });
      allocated.renderer = this;
    }
    override setPixelRatio(value: number) {
      super.setPixelRatio(value / (window.devicePixelRatio || 1));
    }
  }

  const scale = Math.max(3, Math.sqrt(window.innerWidth * window.innerHeight / 160_000));
  let effect: ReturnType<typeof clouds>;
  try {
    effect = clouds({
      el: host,
      THREE: { ...three, Color: CloudsColor, WebGLRenderer: CloudsRenderer },
      ...palette,
      mouseControls: true,
      touchControls: true,
      gyroControls: false,
      mouseEase: false,
      minHeight: 200,
      minWidth: 200,
      scale,
      scaleMobile: Math.max(4, scale),
      speed
    });
  } catch (error) {
    // The upstream constructor can fail after allocating its renderer.
    const renderer = allocated.renderer;
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    }
    throw error;
  }
  cancelAnimationFrame(effect.req);
  const renderer = effect.renderer;
  if (!renderer || !effect.scene?.children.length || !effect.uniforms) {
    try { effect.destroy(); } finally {
      renderer?.dispose();
      renderer?.forceContextLoss();
    }
    throw new Error('Cloud renderer unavailable');
  }

  let destroyed = false;
  let paused = true;
  let frame = 0;
  let timer = 0;
  let previous = 0;
  let samples = 0;
  let slowSamples = 0;
  let consecutiveSlowFrames = 0;
  let sampleStarted = 0;
  let frames = 1;
  host.dataset.cloudsFrames = String(frames);
  const interval = 1000 / 24;

  function stop() {
    paused = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    previous = 0;
  }

  function draw(now: number) {
    if (destroyed || paused) return;
    const elapsed = previous ? now - previous : interval;
    previous = now;
    effect.uniforms.iTime.value += Math.min(elapsed, 100) / 1000 * speed;
    const started = performance.now();
    if (effect.scene) renderer?.render(effect.scene, effect.camera);
    const cost = performance.now() - started;
    host.dataset.cloudsFrames = String(++frames);
    samples++;
    if (elapsed > 90 || cost > 18) {
      slowSamples++;
      consecutiveSlowFrames++;
    } else {
      consecutiveSlowFrames = 0;
    }
    if (consecutiveSlowFrames >= 3) {
      stop();
      onFallback();
      return;
    }
    if (now - sampleStarted >= 5000) {
      if (slowSamples / samples >= 0.25) {
        stop();
        onFallback();
        return;
      }
      sampleStarted = now;
      samples = 0;
      slowSamples = 0;
      consecutiveSlowFrames = 0;
    }
    timer = window.setTimeout(() => {
      frame = requestAnimationFrame(draw);
    }, Math.max(0, interval - cost));
  }

  function contextLost(event: Event) {
    event.preventDefault();
    stop();
    onFallback();
  }
  renderer.domElement.addEventListener('webglcontextlost', contextLost);

  return {
    pause: stop,
    resume() {
      if (destroyed || !paused) return;
      paused = false;
      sampleStarted = performance.now();
      samples = 0;
      slowSamples = 0;
      consecutiveSlowFrames = 0;
      frame = requestAnimationFrame(draw);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      try { effect.destroy(); } finally {
        renderer.dispose();
        renderer.forceContextLoss();
      }
    }
  };
}
