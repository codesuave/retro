import type { Presence } from './liveblocks';
import type { RoomBootstrap, RoomState } from './realtime-model';

/** Reuse equal JSON branches, but never retain keys absent from the authorized response. */
export function shareJSON<T>(previous: T, next: T): T {
  if (Object.is(previous, next)) return previous;
  if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return next;
  if (Array.isArray(previous) !== Array.isArray(next)) return next;
  if (Array.isArray(next)) {
    const before = previous as unknown as unknown[];
    let equal = before.length === next.length;
    const result = next.map((value, index) => {
      const shared = shareJSON(before[index], value);
      if (shared !== before[index]) equal = false;
      return shared;
    });
    return (equal ? previous : result) as T;
  }
  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  const keys = Object.keys(after);
  let equal = Object.keys(before).length === keys.length;
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const shared = shareJSON(before[key], after[key]);
    if (!Object.hasOwn(before, key) || shared !== before[key]) equal = false;
    // Responses are JSON, but define properties safely even for user-supplied IDs.
    Object.defineProperty(result, key, { value: shared, enumerable: true, configurable: true, writable: true });
  }
  return (equal ? previous : result) as T;
}

function shareState(previous: RoomState, next: RoomState): RoomState {
  const byId = new Map(previous.notes.map(note => [note.id, note]));
  const notes = next.notes.map(note => shareJSON(byId.get(note.id), note)!);
  const unchanged = previous.notes.length === notes.length && notes.every((note, index) => note === previous.notes[index]);
  const rest = shareJSON(previous, { ...next, notes: previous.notes });
  return unchanged ? rest : { ...rest, notes };
}

/** Older transport generations/revisions cannot replace an authorized current snapshot. */
export function reconcileRoomSnapshot(previous: RoomBootstrap, next: RoomBootstrap): RoomBootstrap | null {
  if (next.mode !== 'managed'
    || (next.roomId !== previous.roomId && next.epoch <= previous.epoch)
    || next.epoch < previous.epoch
    || (next.epoch === previous.epoch && next.revision < previous.revision)
    || (next.epoch === previous.epoch && next.revision === previous.revision && next.serverTime < previous.serverTime)) return null;
  if (next.epoch !== previous.epoch || next.roomId !== previous.roomId) return next;
  return { ...next, state: shareState(previous.state, next.state) };
}

/** Server time is bookkeeping unless a running timer needs a new clock projection. */
export function sameRenderedSnapshot(previous: RoomBootstrap, next: RoomBootstrap): boolean {
  return previous.state === next.state && previous.mode === next.mode && previous.provider === next.provider
    && previous.epoch === next.epoch && previous.revision === next.revision && previous.roomId === next.roomId
    && previous.channel === next.channel && previous.maxParticipants === next.maxParticipants
    && previous.canFacilitate === next.canFacilitate;
}

export function projectLocalRoomState(state: RoomState, clockOffset: number): RoomState {
  const lastTickAt = state.timer.lastTickAt;
  return lastTickAt == null || clockOffset === 0 ? state
    : { ...state, timer: { ...state.timer, lastTickAt: lastTickAt + clockOffset } };
}

export type RoomMember = { connectionId: string; presence: Presence };

/** Multiple browser connections remain distinct; duplicate transport entries do not. */
export function reconcileRoster(previous: RoomMember[], entries: RoomMember[]): RoomMember[] {
  const unique = new Map(entries.map(entry => [entry.connectionId, entry]));
  const byId = new Map(previous.map(entry => [entry.connectionId, entry]));
  const next = Array.from(unique.values()).sort((a, b) => a.connectionId < b.connectionId ? -1 : a.connectionId > b.connectionId ? 1 : 0)
    .map(entry => shareJSON(byId.get(entry.connectionId), entry)!);
  return previous.length === next.length && next.every((entry, index) => entry === previous[index]) ? previous : next;
}

/** Presence bursts share one request; a response superseded by a newer hint is discarded. */
export function createRosterRefresh<T>({ load, accept, isActive, onError }: {
  load: () => Promise<T>; accept: (value: T) => void; isActive: () => boolean; onError: (cause: unknown) => void;
}) {
  let generation = 0;
  let inFlight: Promise<void> | null = null;
  return function refresh(): Promise<void> {
    if (!isActive()) return Promise.resolve();
    generation++;
    if (inFlight) return inFlight;
    const drain = async () => {
      let requested: number;
      do {
        requested = generation;
        try {
          const value = await load();
          if (isActive() && requested === generation) accept(value);
        } catch (cause) {
          if (isActive() && requested === generation) onError(cause);
        }
      } while (isActive() && requested !== generation);
    };
    inFlight = drain().finally(() => { inFlight = null; });
    return inFlight;
  };
}
