import { meetingPhases, newJourney, nextPhase, phaseRegistry, type Journey, type JourneyCommand, type MeetingState } from './journey';
import { RoomError, type RoomActor, type RoomState } from './realtime-model';
import type { RetroNote } from './retro';

export function normalizeJourney(value: unknown): Journey {
  const j = value as Journey;
  if (!j || !meetingPhases.includes(j.phase) || !Number.isSafeInteger(j.version) || j.version < 0 || !j.ready || !j.queues) throw new RoomError(400, 'Invalid journey');
  if (Object.values(j.ready).some(v => typeof v !== 'boolean')) throw new RoomError(400, 'Invalid readiness');
  for (const q of Object.values(j.queues)) if (!q || !Number.isSafeInteger(q.total) || !Number.isSafeInteger(q.revealed) || q.revealed < 0 || q.total < q.revealed) throw new RoomError(400, 'Invalid reveal queue');
  // Older managed rooms predate the public, content-free activity counters.
  return { ...j, activity: { well: Number.isSafeInteger(j.activity?.well) ? j.activity!.well! : 0, didnt: Number.isSafeInteger(j.activity?.didnt) ? j.activity!.didnt! : 0 }, revealEnabled: { well: j.revealEnabled?.well === true, didnt: j.revealEnabled?.didnt === true } };
}
export function isFacilitator(state: RoomState, actor: RoomActor) { return actor.groupRole === 'admin' || state.access.authorId === actor.id || state.access.admins.includes(actor.id); }
export function requireFacilitator(state: RoomState, actor: RoomActor) { if (!isFacilitator(state, actor)) throw new RoomError(403, 'Board facilitator required'); }
export function requireVersion(actual: number, expected: number) { if (actual !== expected) throw new RoomError(409, 'Version changed. Refresh before retrying.'); }
export function validateLinks(state: RoomState, ids: string[]) {
  if (ids.some(id => !state.notes.some(n => n.id === id && n.category !== 'action'))) throw new RoomError(400, 'Links must reference revealed reflection cards');
}
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function applyJourneyCommand(state: RoomState, command: JourneyCommand, actor: RoomActor, now: number): RoomState {
  if (command.type === 'journey.start') {
    requireFacilitator(state, actor);
    if (state.journey) throw new RoomError(409, 'Journey already started');
    return { ...state, journey: newJourney() };
  }
  const j = state.journey;
  if (!j) throw new RoomError(409, 'Start a journey first');
  if (command.type === 'journey.ready') {
    if (!phaseRegistry[j.phase].writing && j.phase !== 'LOBBY') throw new RoomError(409, 'Readiness is only available during writing');
    return { ...state, journey: { ...j, ready: { ...j.ready, [actor.id]: command.ready } } };
  }
  if (command.type === 'journey.advance') {
    requireFacilitator(state, actor);
    requireVersion(j.version, command.expectedVersion);
    if (j.phase !== command.expectedPhase) throw new RoomError(409, 'Phase changed');
    const phase = nextPhase(j.phase);
    if (!phase) throw new RoomError(409, 'Journey is complete');
    const category = phaseRegistry[j.phase].reveal;
    if (category && (j.queues[category]?.revealed ?? 0) < (j.queues[category]?.total ?? 0)) throw new RoomError(409, 'Reveal every queued card before advancing');
    if (phaseRegistry[j.phase].writing && Object.values(j.ready).some(v => !v) && !command.acknowledgeNotReady) throw new RoomError(409, 'Some crew members are not ready. Acknowledge to continue.');
    if (phase === 'COMPLETE' && state.notes.some(n => n.commitment && ['committed', 'in_progress', 'done'].includes(n.commitment.status) && (!n.commitment.ownerId || !n.commitment.checkInDate || !validDate(n.commitment.checkInDate)))) throw new RoomError(400, 'Committed actions need an owner and check-in date');
    // A new writing stage has a fresh attendance roster. Returning participants
    // re-register from the room; old, disconnected accounts are not carried as
    // permanently-not-ready attendees.
    return { ...state, journey: { ...j, phase, version: j.version + 1, ready: {} } };
  }
  if (command.type === 'journey.reveal' || command.type === 'journey.reveal.set') {
    requireFacilitator(state, actor);
    requireVersion(j.version, command.expectedVersion);
    if (command.category !== 'well' && command.category !== 'didnt') throw new RoomError(400, 'Invalid reflection column');
    if (command.type === 'journey.reveal.set') return { ...state, journey: { ...j, version: j.version + 1, revealEnabled: { ...j.revealEnabled, [command.category]: command.enabled } } };
    return state;
  }
  const note = state.notes.find(n => n.id === command.noteId);
  if (!note || note.category !== 'action' || !note.commitment) throw new RoomError(404, 'Action proposal not found');
  const c = note.commitment;
  requireVersion(c.version, command.expectedVersion);
  if (c.status === 'merged') throw new RoomError(409, 'Proposal has been merged');
  if (command.type === 'commitment.status') {
    if (j.phase !== 'COMPLETE') throw new RoomError(409, 'Follow-up status is available after completion');
    if (c.status === 'proposal') throw new RoomError(409, 'Select this proposal as a commitment first');
    if (actor.id !== c.ownerId && !isFacilitator(state, actor)) throw new RoomError(403, 'Action owner or facilitator required');
    return replace(state, { ...note, commitment: { ...c, status: command.status, version: c.version + 1 }, actionStatus: command.status === 'committed' ? 'open' : command.status, completed: command.status === 'done', completedAt: command.status === 'done' ? now : undefined });
  }
  if (j.phase !== 'COMMITMENT') throw new RoomError(409, 'Refine proposals during the commitment phase');
  if (command.type === 'commitment.edit') {
    if (command.linkedNoteIds) validateLinks(state, command.linkedNoteIds);
    if (command.checkInDate && !validDate(command.checkInDate)) throw new RoomError(400, 'Use a valid calendar date');
    const updated = { ...c, version: c.version + 1, ...(command.ownerId !== undefined ? { ownerId: command.ownerId || undefined, ownerName: undefined } : {}), ...(command.checkInDate !== undefined ? { checkInDate: command.checkInDate || undefined } : {}) };
    if (c.status !== 'proposal' && (!updated.ownerId || !updated.checkInDate)) throw new RoomError(400, 'Committed actions need an owner and check-in date');
    return replace(state, { ...note, ...(command.text !== undefined ? { text: command.text.trim(), editedAt: now } : {}), ...(command.linkedNoteIds !== undefined ? { linkedNoteIds: command.linkedNoteIds } : {}), version: (note.version ?? 0) + 1, commitment: updated });
  }
  if (command.type === 'commitment.commit') {
    if (!c.ownerId || !c.checkInDate || !validDate(c.checkInDate)) throw new RoomError(400, 'Choose an owner and a valid check-in date');
    return replace(state, { ...note, commitment: { ...c, status: 'committed', version: c.version + 1 }, actionStatus: 'open', completed: false });
  }
  const source = state.notes.find(n => n.id === command.sourceNoteId);
  if (!source?.commitment || source.category !== 'action' || source.id === note.id || source.commitment.status === 'merged') throw new RoomError(400, 'Choose a different active proposal');
  requireVersion(source.commitment.version, command.expectedSourceVersion);
  if (c.status !== 'proposal' || source.commitment.status !== 'proposal') throw new RoomError(409, 'Only uncommitted proposals can be merged');
  const target = { ...note, linkedNoteIds: [...new Set([...(note.linkedNoteIds ?? []), ...(source.linkedNoteIds ?? [])])], commitment: { ...c, version: c.version + 1, sourceIds: [...new Set([...c.sourceIds, source.id, ...source.commitment.sourceIds])] } };
  return replace(replace(state, target), { ...source, commitment: { ...source.commitment, version: source.commitment.version + 1, status: 'merged', mergedInto: note.id } });
}
function replace(state: RoomState, note: RetroNote): RoomState { return { ...state, notes: state.notes.map(n => n.id === note.id ? note : n) }; }
export function parseJourneyCommand(v: Record<string, unknown>): JourneyCommand {
  const str = (key: string, max = 300, empty = false) => { const s = v[key]; if (typeof s !== 'string' || s.length > max || (!empty && !s.trim())) throw new RoomError(400, 'Invalid command field'); return s; };
  const version = (key = 'expectedVersion') => { const n = v[key]; if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new RoomError(400, 'Invalid version'); return n; };
  const type = v.type as JourneyCommand['type'];
  switch (type) {
    case 'journey.start': return { type };
    case 'journey.ready': if (typeof v.ready !== 'boolean') throw new RoomError(400, 'Invalid readiness'); return { type, ready: v.ready };
    case 'journey.advance': {
      if (!meetingPhases.includes(v.expectedPhase as MeetingState) || (v.acknowledgeNotReady !== undefined && typeof v.acknowledgeNotReady !== 'boolean')) throw new RoomError(400, 'Invalid transition');
      return { type, expectedPhase: v.expectedPhase as MeetingState, expectedVersion: version(), acknowledgeNotReady: v.acknowledgeNotReady as boolean | undefined };
    }
    case 'journey.reveal': if (v.category !== 'well' && v.category !== 'didnt') throw new RoomError(400, 'Invalid reflection column'); return { type, category: v.category, expectedVersion: version() };
    case 'journey.reveal.set': if ((v.category !== 'well' && v.category !== 'didnt') || typeof v.enabled !== 'boolean') throw new RoomError(400, 'Invalid reveal switch'); return { type, category: v.category, enabled: v.enabled, expectedVersion: version() };
    case 'commitment.edit': {
      const result: Extract<JourneyCommand, {type: 'commitment.edit'}> = { type, noteId: str('noteId'), expectedVersion: version() };
      if (v.text !== undefined) result.text = str('text', 4000);
      if (v.ownerId !== undefined) result.ownerId = str('ownerId', 300, true);
      if (v.checkInDate !== undefined) result.checkInDate = str('checkInDate', 10, true);
      if (v.linkedNoteIds !== undefined) { if (!Array.isArray(v.linkedNoteIds) || v.linkedNoteIds.length > 200 || v.linkedNoteIds.some(id => typeof id !== 'string' || id.length > 300)) throw new RoomError(400, 'Invalid links'); result.linkedNoteIds = [...new Set(v.linkedNoteIds as string[])]; }
      return result;
    }
    case 'commitment.merge': return { type, noteId: str('noteId'), sourceNoteId: str('sourceNoteId'), expectedVersion: version(), expectedSourceVersion: version('expectedSourceVersion') };
    case 'commitment.commit': return { type, noteId: str('noteId'), expectedVersion: version() };
    case 'commitment.status': if (!['committed', 'in_progress', 'done'].includes(String(v.status))) throw new RoomError(400, 'Invalid status'); return { type, noteId: str('noteId'), expectedVersion: version(), status: v.status as 'committed' | 'in_progress' | 'done' };
  }
  throw new RoomError(400, 'Unknown journey command');
}
