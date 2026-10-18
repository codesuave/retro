'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { DraftInput, PrivateDraft } from './journey';
import type { RoomBootstrap } from './realtime-model';
import { DraftRequestError, JourneyDraftStore, type LocalDraft } from './journey-draft-store';

export function useJourneyDrafts(slug: string, actorId: string, enabled = true, onRoomChange?: (room?: RoomBootstrap) => void) {
  const key = `retro-journey-drafts:v1:${slug}:${actorId}`;
  const store = useMemo(() => {
    const request = async <T,>(input?: DraftInput | { id: string; expectedVersion: number }, method = 'POST'): Promise<T> => {
      const response = await fetch(`/api/boards/${encodeURIComponent(slug)}/drafts`, {
        credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000),
        ...(input ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
      });
      if (!response.ok) throw new DraftRequestError(response.status);
      return response.json() as Promise<T>;
    };
    return new JourneyDraftStore({
      load: () => request<{ drafts: PrivateDraft[] }>(),
      save: input => request<{ draft: PrivateDraft; room: RoomBootstrap }>(input),
      remove: input => request<{ room: RoomBootstrap }>(input, 'DELETE'),
      online: () => typeof navigator === 'undefined' || navigator.onLine,
      onRoomChange,
      persist: drafts => { try { localStorage.setItem(key, JSON.stringify({ version: 1, drafts })); } catch { /* Server persistence still works if storage is unavailable. */ } },
    });
  }, [slug, key, onRoomChange]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    if (!enabled) return;
    store.start();
    const frame = requestAnimationFrame(() => {
      try { const cache = JSON.parse(localStorage.getItem(key) || 'null'); if (cache?.version === 1 && Array.isArray(cache.drafts)) store.restore(cache.drafts as LocalDraft[]); } catch { /* Ignore invalid caches. */ }
      void store.refresh().catch(() => {});
    });
    const online = () => { void store.reconnect().catch(() => {}); };
    window.addEventListener('online', online);
    window.addEventListener('offline', store.offline);
    return () => { cancelAnimationFrame(frame); store.cancel(); window.removeEventListener('online', online); window.removeEventListener('offline', store.offline); };
  }, [enabled, key, store]);
  return { ...state, add: store.add, edit: store.edit, setEnergy: store.setEnergy, submit: store.submit, remove: store.remove, flush: store.flush, refresh: store.refresh, retry: store.retry, reloadVersion: store.reloadVersion };
}
