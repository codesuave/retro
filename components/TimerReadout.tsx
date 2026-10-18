"use client";

import { memo, useEffect, useRef, useState } from 'react';
import type { RetroTimer } from '@/lib/retro';
import { formatTimer, timerDeadline, timerRemaining } from '@/lib/timer-clock';
import { isDocumentVisible, subscribeBrowserEffects } from '@/lib/browser-effects';

/** A board needs one update at expiry, not one full render for every second. */
export function useTimerRunning(timer: RetroTimer | null) {
  const [, expired] = useState(0);
  const deadline = timerDeadline(timer);
  useEffect(() => {
    if (deadline === null || deadline <= Date.now()) return;
    const id = window.setTimeout(() => expired(value => value + 1), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(id);
  }, [deadline]);
  return Boolean(timer?.running && timerRemaining(timer) > 0);
}

/** Countdown ticks affect just these few spans. Closed tools and hidden tabs do no ticking. */
export const TimerReadout = memo(function TimerReadout({ timer, variant = 'time', className }: {
  timer: RetroTimer; variant?: 'time' | 'minutes' | 'progress'; className?: string;
}) {
  const [now, setNow] = useState(Date.now);
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let tick: number | undefined;
    const node = element.current;
    const details = node?.closest('details');
    const inSummary = Boolean(node?.closest('summary'));
    const update = () => {
      window.clearTimeout(tick);
      if (!isDocumentVisible() || (details && !details.open && !inSummary)) return;
      const current = Date.now();
      setNow(current);
      if (timer.running && timerRemaining(timer, current) > 0) tick = window.setTimeout(update, 1000);
    };
    const unsubscribe = subscribeBrowserEffects(update);
    details?.addEventListener('toggle', update);
    update();
    return () => { window.clearTimeout(tick); unsubscribe(); details?.removeEventListener('toggle', update); };
  }, [timer]);
  const remaining = timerRemaining(timer, now);
  if (variant === 'progress') return <span ref={element} className={className} style={{ width: `${Math.min(1, Math.max(0, remaining / (timer.durationMs || 600000))) * 100}%`, display: 'block' }} />;
  return <span ref={element} className={className}>{variant === 'minutes' ? `${Math.ceil(remaining / 60000)} min` : formatTimer(remaining)}</span>;
});
