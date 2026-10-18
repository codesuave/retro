'use client';

import dynamic from 'next/dynamic';
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRetroRoom } from '@/lib/realtime-room';
import { gameAvailable, gameRanking, writingStage } from '@/lib/side-mission';
import { RUNNER_MAX_TICKS, RUNNER_MAX_SCORE } from '@/lib/runner';
import type { UserProfile } from '@/lib/profile';
import './side-mission.css';

const RunnerGame = dynamic(() => import('./RunnerGame'), { ssr: false, loading: () => <p className="side-mission-loading">Preparing your prehistoric escape…</p> });
type Replay = { ticks: number; jumps: number[] };
type PendingScore = Replay & { runId: string };
class GameBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? <p role="alert">The game could not start on this device. Your board is ready to use.</p> : this.props.children; }
}
function readPending(key: string): PendingScore | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && typeof value === 'object' && 'runId' in value && typeof value.runId === 'string' && 'ticks' in value && typeof value.ticks === 'number' && Number.isSafeInteger(value.ticks) && value.ticks >= 0 && value.ticks <= RUNNER_MAX_TICKS && 'jumps' in value && Array.isArray(value.jumps) && value.jumps.length <= RUNNER_MAX_TICKS && value.jumps.every(tick => typeof tick === 'number' && Number.isSafeInteger(tick) && tick > 0 && tick <= Number(value.ticks))) return { runId: value.runId, ticks: value.ticks, jumps: value.jumps };
  } catch {}
  return null;
}

export default function SideMission({ slug, profile }: { slug: string; profile: UserProfile }) {
  const room = useRetroRoom();
  const { state, dispatch, status } = room;
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingScore, setPendingScore] = useState<PendingScore | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const progress = useRef<Replay>({ ticks: 0, jumps: [] });
  const activeRef = useRef<string | null>(null);
  const saving = useRef(false);
  const starting = useRef(false);
  const startAttempt = useRef(0);
  const mounted = useRef(true);
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const storageKey = `retro:side-mission:${slug}:${profile.id}`;
  const available = state ? gameAvailable(state) : false;
  const rankings = gameRanking(state?.sideMission);
  const mine = rankings.find(entry => entry.userId === profile.id);
  const run = state?.sideMission?.runs[profile.id];
  const canReopen = !!state && state.sideMission?.closedAt != null && writingStage(state) && room.canFacilitate === true;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => { setPendingScore(readPending(storageKey)); }, [storageKey]);
  const save = useCallback(async (result: PendingScore, reason = 'Your best score is saved.') => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      await dispatch({ type: 'game.finish', ...result });
      try { localStorage.removeItem(storageKey); } catch {}
      setPendingScore(null); setNotice(reason);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your run.');
      setNotice('Score waiting to save. Reconnect or retry.');
    } finally { saving.current = false; setBusy(false); }
  }, [dispatch, storageKey]);
  const finish = useCallback((replay: Replay, discussion = false, completed = false) => {
    const id = activeRef.current;
    if (!id) return;
    activeRef.current = null; setActiveId(null);
    const result = { runId: id, ticks: replay.ticks, jumps: [...replay.jumps] };
    setPendingScore(result);
    try { localStorage.setItem(storageKey, JSON.stringify(result)); } catch {}
    void save(result, discussion ? 'Discussion started · best score saved.' : completed ? `Run complete! ${RUNNER_MAX_SCORE.toLocaleString()} points · best score saved.` : 'Your best score is saved.');
  }, [save, storageKey]);
  const close = useCallback(() => {
    startAttempt.current++;
    finish(progress.current); setOpen(false);
  }, [finish]);

  useEffect(() => {
    if (!available) {
      startAttempt.current++;
      if (activeRef.current) { finish(progress.current, true); setOpen(false); }
    }
  }, [available, activeId, finish]);
  useEffect(() => {
    if (status === 'live' && pendingScore && !saving.current) void save(pendingScore);
  }, [status, pendingScore, save]);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const trigger = launcher.current;
    element?.showModal();
    return () => { element?.close(); trigger?.focus(); };
  }, [open]);
  useEffect(() => {
    const handleHidden = () => { if (document.hidden && activeRef.current) finish(progress.current); };
    const persistBeforeLeave = () => {
      const id = activeRef.current;
      if (id) try { localStorage.setItem(storageKey, JSON.stringify({ runId: id, ...progress.current })); } catch {}
    };
    document.addEventListener('visibilitychange', handleHidden);
    window.addEventListener('pagehide', persistBeforeLeave);
    return () => { persistBeforeLeave(); document.removeEventListener('visibilitychange', handleHidden); window.removeEventListener('pagehide', persistBeforeLeave); };
  }, [finish, storageKey]);

  async function play() {
    if (!available || status !== 'live' || busy || pendingScore || starting.current) return;
    starting.current = true;
    const attempt = ++startAttempt.current;
    setBusy(true); setError(''); setNotice('');
    const id = crypto.randomUUID();
    try {
      await room.refreshSnapshot?.();
      await dispatch({ type: 'game.start', runId: id });
      if (!mounted.current) {
        try { localStorage.setItem(storageKey, JSON.stringify({ runId: id, ticks: 0, jumps: [] })); } catch {}
        return;
      }
      progress.current = { ticks: 0, jumps: [] }; activeRef.current = id; setActiveId(id);
      if (attempt !== startAttempt.current) finish(progress.current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start the game.'); }
    finally { starting.current = false; if (mounted.current && !saving.current) setBusy(false); }
  }
  function discardPending() {
    if (saving.current) return;
    try { localStorage.removeItem(storageKey); } catch {}
    setPendingScore(null); setError(''); setNotice('Unsaved run discarded. Your saved best is unchanged.');
  }
  if (room.mode !== 'managed' || !state?.journey) return null;
  return <div className="side-mission" data-side-mission>
    <div className="side-mission-entry">
      <button ref={launcher} type="button" data-side-mission-launcher className="side-mission-launcher" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span aria-hidden="true">🦖</span><span>Side mission</span><span className="side-mission-entry-detail">{mine ? `#${mine.rank} · ${mine.score.toLocaleString()}` : available ? 'A little adventure while you wait' : 'Leaderboard'}</span>
      </button>
      <span data-game-status role="status" className="side-mission-status">{notice || (!available ? 'Paused for discussion' : '')}</span>
      {!open && pendingScore && !busy && <button type="button" className="side-mission-text-button" onClick={() => void save(pendingScore)}>Retry saving score</button>}
    </div>
    {open && createPortal(<dialog ref={dialog} className="side-mission-dialog" aria-labelledby="side-mission-title" onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="side-mission-panel">
        <header className="side-mission-header"><div><p className="side-mission-eyebrow">A little adventure while you wait</p><h2 id="side-mission-title">Side mission</h2></div><button type="button" className="side-mission-close" autoFocus onClick={close} aria-label="Close side mission">✕</button></header>
        <div className="side-mission-body">
          {activeId && run?.id === activeId ? <GameBoundary key={activeId} onFailure={() => finish(progress.current)}><RunnerGame seed={run.seed} onProgress={result => { progress.current = result; }} onFinish={result => finish(result, false, result.completed === true)} /></GameBoundary> : <section className="side-mission-intro"><span className="side-mission-dino" aria-hidden="true">🦖</span><h3>One more tiny adventure.</h3><p>Leap through a prehistoric world. Short rounds, unlimited tries. Only your personal best counts.</p><p className="side-mission-instructions">Space or ↑ to jump. On your phone, tap Jump.</p><button type="button" className="side-mission-play" disabled={!available || status !== 'live' || busy || !!pendingScore} onClick={() => void play()}>{busy ? 'Saving…' : 'Play'}</button><p className="side-mission-hint">{!available ? 'Play returns when an admin reopens the writing stage.' : status !== 'live' ? 'Reconnect to start a run.' : 'When discussion starts, your current score is saved and play stops.'}</p></section>}
          {error && <p role="alert" className="side-mission-error">{error}</p>}
          {pendingScore && !busy && <div className="flex flex-wrap gap-4"><button type="button" className="side-mission-text-button" onClick={() => void save(pendingScore)}>Retry saving score</button><button type="button" className="side-mission-text-button" onClick={discardPending}>Discard unsaved run</button></div>}
          {notice && <p role="status" className="side-mission-hint">{notice}</p>}
          <section data-game-leaderboard className="side-mission-leaderboard" aria-label="Personal best leaderboard"><h3>This retro’s best runs</h3>{rankings.length ? <ol>{rankings.map(entry => <li key={entry.userId} data-you={entry.userId === profile.id}><span className="side-mission-rank">#{entry.rank}</span><span>{state.crew[entry.userId]?.name || entry.name || 'Teammate'}{entry.userId === profile.id ? ' (you)' : ''}</span><strong>{entry.score.toLocaleString()}</strong></li>)}</ol> : <p>Your first adventure starts the leaderboard.</p>}</section>
          {canReopen && <button type="button" className="side-mission-text-button" disabled={busy || status !== 'live'} onClick={async () => { setBusy(true); setError(''); try { await dispatch({ type: 'game.reopen' }); setNotice('Side mission reopened for writing.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reopen the game.'); } finally { setBusy(false); } }}>Reopen side mission</button>}
        </div>
      </div>
    </dialog>, document.body)}
  </div>;
}
