import type { RoomCommand } from './realtime-model';

export type PublicRoomEventType = RoomCommand['type'] | 'board.changed' | 'journey.activity' | 'journey.enabled';
export const publicRoomEventTypes: readonly PublicRoomEventType[] = [
  'game.start', 'game.finish', 'game.reopen', 'board.changed', 'note.add', 'note.text', 'note.vote', 'note.reaction', 'note.action',
  'title.set', 'theme.set', 'sort.set', 'timer.start', 'timer.pause', 'timer.reset',
  'timer.duration', 'timer.music', 'crew.set', 'admin.set', 'journey.start',
  'journey.advance', 'journey.reveal', 'journey.reveal.set', 'journey.ready', 'commitment.edit',
  'commitment.merge', 'commitment.commit', 'commitment.status', 'journey.activity', 'journey.enabled',
];
const publicTypes = new Set<PublicRoomEventType>(publicRoomEventTypes);

// Hints contain metadata only. Always fetch authoritative state, including across gaps.
export function roomEventRevision(value: unknown, current: { roomId: string; epoch: number; revision: number }, seen: Set<string>): number | null {
  if (!value || typeof value !== 'object') return null;
  const event = value as Record<string, unknown>;
  if (!publicTypes.has(event.type as PublicRoomEventType) || event.epoch !== current.epoch ||
      !Number.isSafeInteger(event.revision) || (event.revision as number) <= current.revision) return null;
  const legacy = event.type === 'board.changed' && event.eventId === undefined;
  if (event.roomId !== current.roomId && !(legacy && event.roomId === undefined)) return null;
  if (!legacy) {
    if (typeof event.eventId !== 'string' || !event.eventId || seen.has(event.eventId) ||
        typeof event.serverTime !== 'number' || !Number.isFinite(event.serverTime) ||
        ![event.entityVersion, event.revealPosition].every(v => v === null || (Number.isSafeInteger(v) && (v as number) >= 0))) return null;
    seen.add(event.eventId);
    if (seen.size > 256) seen.delete(seen.values().next().value!);
  }
  return event.revision as number;
}
