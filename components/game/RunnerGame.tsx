'use client';

import { useEffect, useRef, useState } from 'react';
import { createRunner, runnerDifficulty, RUNNER_HZ, stepRunner } from '@/lib/runner';
import { createRunnerScene } from './runner-scene';

export type RunnerResult = { ticks: number; jumps: number[]; completed?: boolean };

type Props = {
  seed: number;
  onFinish: (result: RunnerResult) => void;
  onProgress?: (result: RunnerResult) => void;
};

export default function RunnerGame({ seed, onFinish, onProgress }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const jump = useRef(false);
  const paused = useRef(false);
  const callbacks = useRef({ onFinish, onProgress });
  const [mode, setMode] = useState<'running' | 'paused' | 'finished' | 'unavailable'>('running');
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  useEffect(() => { callbacks.current = { onFinish, onProgress }; }, [onFinish, onProgress]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let scene: ReturnType<typeof createRunnerScene>;
    try {
      scene = createRunnerScene(element, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch {
      const failedFrame = requestAnimationFrame(() => setMode('unavailable'));
      return () => cancelAnimationFrame(failedFrame);
    }
    let state = createRunner(seed);
    let previous = state;
    let frame = 0;
    let lastTime = 0;
    let accumulator = 0;
    let finished = false;
    const jumps: number[] = [];
    const pause = () => {
      if (finished) return;
      paused.current = true;
      jump.current = false;
      accumulator = 0;
      setMode('paused');
    };
    const visibility = () => { if (document.hidden) pause(); };
    const contextLost = (event: Event) => {
      event.preventDefault();
      pause();
      setMode('unavailable');
    };
    element.addEventListener('webglcontextlost', contextLost, true);
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibility);
    callbacks.current.onProgress?.({ ticks: 0, jumps: [] });
    controls.current?.focus({ preventScroll: true });
    const animate = (now: number) => {
      frame = requestAnimationFrame(animate);
      const delta = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
      lastTime = now;
      if (!paused.current && !finished) {
        accumulator += delta;
        while (accumulator >= 1 / RUNNER_HZ && !finished) {
          previous = state;
          const acceptedJump = jump.current && state.y === 0;
          if (acceptedJump) jumps.push(state.tick + 1);
          jump.current = false;
          state = stepRunner(state, acceptedJump);
          accumulator -= 1 / RUNNER_HZ;
          callbacks.current.onProgress?.({ ticks: state.tick, jumps: [...jumps] });
          if (state.tick % 6 === 0 || state.status !== 'running') {
            setScore(Math.floor(state.distance * 10));
            setLevel(runnerDifficulty(state.tick, Math.floor(state.distance * 10)).level);
          }
          if (state.status !== 'running') {
            finished = true;
            setMode('finished');
            callbacks.current.onFinish({ ticks: state.tick, jumps: [...jumps], completed: state.status === 'complete' });
          }
        }
      }
      if (!paused.current) scene.render(state, previous, finished ? 1 : accumulator * RUNNER_HZ);
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('webglcontextlost', contextLost, true);
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
      scene.dispose();
    };
  }, [seed]);

  const resume = () => {
    paused.current = false;
    setMode('running');
    controls.current?.focus({ preventScroll: true });
  };
  const requestJump = () => { if (mode === 'running') jump.current = true; };

  return (
    <div ref={controls} tabIndex={0} data-runner-state={mode} aria-label="Dinosaur runner. Press Space or Arrow Up to jump."
      onKeyDown={event => {
        if ((event.key === ' ' || event.key === 'ArrowUp') && event.target === event.currentTarget) {
          event.preventDefault();
          if (!event.repeat) requestJump();
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          paused.current = true;
          jump.current = false;
          if (mode === 'running') setMode('paused');
        }
      }}
      className="relative overflow-hidden rounded-2xl bg-[#172c3d] text-white outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      style={{ minHeight: 300, aspectRatio: '4 / 3' }}>
      <div ref={host} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/50 to-transparent p-4 pb-10">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-200">Wild little detour</p><p data-runner-level className="mt-1 text-xs text-white/80">{level === 6 ? 'Expert stretch · 20,000 is the goal' : `Level ${level} / 5 · ${['Find your feet', 'Picking up pace', 'Quick on your feet', 'Into the wild', 'Full sprint'][level - 1]}`}</p></div>
        <div className="text-right"><span className="text-[10px] uppercase tracking-widest text-white/70">Distance</span><p data-runner-score className="font-mono text-2xl font-semibold tabular-nums">{score.toLocaleString()}</p></div>
      </div>
      {mode === 'paused' && <div className="absolute inset-0 grid place-items-center bg-[#10272b]/65 p-6 backdrop-blur-sm"><div className="text-center"><p className="text-lg font-semibold">Take your time</p><p className="mt-1 text-sm text-white/75">Your run is paused.</p><button type="button" onClick={resume} className="mt-4 rounded-full bg-emerald-200 px-6 py-3 text-sm font-semibold text-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">Resume run</button></div></div>}
      {mode === 'unavailable' && <div role="status" className="absolute inset-0 grid place-items-center bg-[#172c3d] p-6 text-center text-sm text-white/85">This device couldn’t start the 3D game. Your retro board is ready whenever you are.</div>}
      {mode === 'finished' && <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/30"><p className="rounded-2xl bg-[#173d36]/90 px-5 py-3 text-lg font-semibold">{score.toLocaleString()} points · Nice run!</p></div>}
      {mode === 'running' && <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-black/55 to-transparent p-4 pt-10"><span className="text-xs text-white/75">Space / ↑ to jump</span><button type="button" aria-label="Jump" onPointerDown={event => { event.preventDefault(); controls.current?.focus({ preventScroll: true }); requestJump(); }} onClick={event => { if (event.detail === 0) requestJump(); }} className="min-h-12 rounded-full border border-white/30 bg-white/15 px-6 text-sm font-semibold backdrop-blur-md transition-colors hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200" style={{ touchAction: 'manipulation' }}>Jump ↑</button></div>}
    </div>
  );
}
