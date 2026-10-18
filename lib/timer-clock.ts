import type { RetroTimer } from './retro';

export function timerRemaining(timer: RetroTimer | null, now = Date.now()): number {
  if (!timer) return 0;
  return timer.running && timer.lastTickAt !== null
    ? Math.max(0, timer.remainingMs - Math.max(0, now - timer.lastTickAt))
    : timer.remainingMs;
}

export function timerDeadline(timer: RetroTimer | null): number | null {
  return timer?.running && timer.lastTickAt !== null ? timer.lastTickAt + timer.remainingMs : null;
}

export function formatTimer(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
