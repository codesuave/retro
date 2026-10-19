'use client';

import { useEffect, useRef } from 'react';
import { cloudsPalette } from '@/lib/clouds-palette';
import type { CloudsController } from '@/lib/vanta-clouds';
import './clouds-background.css';

export default function CloudsBackground() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const abort = new AbortController();
    let controller: CloudsController | null = null;
    let failed = false;
    let loading = false;
    let timer = 0;
    let idle = 0;

    function fallback() {
      failed = true;
      controller?.destroy();
      controller = null;
      if (element) element.dataset.cloudsState = 'static';
    }

    async function load() {
      if (!element || abort.signal.aborted || failed || motion.matches || document.hidden || loading || controller) return;
      loading = true;
      element.dataset.cloudsState = 'loading';
      try {
        const { createClouds } = await import('@/lib/vanta-clouds');
        if (abort.signal.aborted) return;
        controller = await createClouds({ host: element, palette: cloudsPalette, signal: abort.signal, onFallback: fallback });
        if (abort.signal.aborted) {
          controller?.destroy();
          return;
        }
        sync();
      } catch {
        fallback();
      } finally {
        loading = false;
      }
    }

    function schedule() {
      if (idle || timer || loading || controller || failed || motion.matches || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if ('requestIdleCallback' in window) {
          idle = window.requestIdleCallback(() => { idle = 0; void load(); }, { timeout: 2500 });
        } else {
          void load();
        }
      }, 700);
    }

    function sync() {
      if (!element || abort.signal.aborted || failed) return;
      if (motion.matches || document.hidden) {
        window.clearTimeout(timer);
        timer = 0;
        if (idle) window.cancelIdleCallback(idle);
        idle = 0;
        if (motion.matches) {
          controller?.destroy();
          controller = null;
        } else {
          controller?.pause();
        }
        element.dataset.cloudsState = motion.matches ? 'static' : 'paused';
      } else if (controller) {
        controller.resume();
        element.dataset.cloudsState = 'running';
      } else {
        element.dataset.cloudsState = 'idle';
        schedule();
      }
    }

    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      controller?.destroy();
    };
  }, []);

  return <div ref={host} className="clouds-background" aria-hidden="true" data-clouds-state="idle" />;
}
