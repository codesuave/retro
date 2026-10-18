import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRoomState, projectRoomState, type RoomBootstrap } from '../lib/realtime-model';
import { createRosterRefresh, projectLocalRoomState, reconcileRoomSnapshot, reconcileRoster, sameRenderedSnapshot, type RoomMember } from '../lib/room-reconciliation';
import { newJourney } from '../lib/journey';

function fixture(): RoomBootstrap {
  return {
    mode: 'managed', provider: 'ably', roomId: 'room', channel: 'retro:room', epoch: 1, revision: 4,
    serverTime: 1000, maxParticipants: 50, canFacilitate: true,
    state: { ...defaultRoomState('Retro', 'owner', [
      { id: 'one', category: 'well', text: 'Public', authorId: 'owner', author: 'Owner', avatar: '🌿', color: '#FCA54C', createdAt: 1000, energy: 'mid', voters: [], reactions: {} },
      { id: 'two', category: 'didnt', text: 'Also public', authorId: 'owner', author: 'Owner', avatar: '🌿', color: '#FCA54C', createdAt: 1001, energy: 'mid', voters: [], reactions: {} },
    ]), journey: newJourney(), crew: { owner: { userId: 'owner', name: 'Owner', avatar: '🌿', color: '#FCA54C' } } },
  };
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test('unchanged polling snapshots retain board data and do not need a rendered update', () => {
  const before = fixture();
  const incoming = { ...clone(before), serverTime: 2000 };
  const next = reconcileRoomSnapshot(before, incoming)!;
  assert.equal(next.state, before.state);
  assert.equal(next.serverTime, 2000);
  assert.equal(sameRenderedSnapshot(before, next), true);
  assert.equal(projectLocalRoomState(next.state, 123), next.state);
});

test('a reaction changes only its card; reordered and removed cards are reconciled by identity', () => {
  const before = fixture();
  const incoming = clone(before);
  incoming.revision++;
  incoming.state.notes[1].reactions = { '✨': ['member'] };
  const next = reconcileRoomSnapshot(before, incoming)!;
  assert.notEqual(next.state.notes, before.state.notes);
  assert.equal(next.state.notes[0], before.state.notes[0]);
  assert.notEqual(next.state.notes[1], before.state.notes[1]);
  for (const key of ['settings', 'crew', 'access', 'journey', 'timer'] as const) assert.equal(next.state[key], before.state[key]);
  const reorder = { ...clone(next), revision: next.revision + 1 };
  reorder.state.notes.reverse();
  const reordered = reconcileRoomSnapshot(next, reorder)!;
  assert.equal(reordered.state.notes[0], next.state.notes[1]);
  assert.equal(reordered.state.notes[1], next.state.notes[0]);
  const removed = { ...clone(reordered), revision: reordered.revision + 1 };
  removed.state.notes.splice(0, 1);
  const final = reconcileRoomSnapshot(reordered, removed)!;
  assert.equal(final.state.notes.length, 1);
  assert.equal(final.state.notes[0], before.state.notes[0]);
});

test('authorized payload removals never retain a removed card, identifying field, or permission', () => {
  const before = fixture();
  const incoming = clone(before);
  incoming.revision++;
  incoming.canFacilitate = false;
  delete incoming.state.journey;
  Reflect.deleteProperty(incoming.state.notes[0], 'authorId');
  incoming.state.notes[0].author = '';
  incoming.state.notes[0].text = '';
  incoming.state.notes.pop();
  const next = reconcileRoomSnapshot(before, incoming)!;
  assert.equal(next.canFacilitate, false);
  assert.equal('journey' in next.state, false);
  assert.equal('authorId' in next.state.notes[0], false);
  assert.equal(next.state.notes[0].text, '');
  assert.equal(next.state.notes.length, 1);
});

test('older revisions, epochs, wrong rooms and out-of-order equal-revision responses are discarded', () => {
  const before = fixture();
  for (const change of [
    { revision: 3 }, { epoch: 0, revision: 100 }, { roomId: 'other' }, { serverTime: 999 }, { mode: 'legacy' as const },
  ]) assert.equal(reconcileRoomSnapshot(before, { ...clone(before), ...change }), null);
  const rollover = { ...clone(before), roomId: 'other', epoch: 2, revision: 0 };
  assert.equal(reconcileRoomSnapshot(before, rollover), rollover);
  const duplicate = reconcileRoomSnapshot(before, clone(before))!;
  assert.equal(duplicate.state, before.state);
});

test('equal-revision running timer rebases retain notes and project the latest server clock accurately', () => {
  const before = fixture();
  before.state.timer = { ...before.state.timer, running: true, remainingMs: 10000, lastTickAt: 1000 };
  const incoming = { ...clone(before), serverTime: 3000, state: projectRoomState(clone(before.state), 3000) };
  const next = reconcileRoomSnapshot(before, incoming)!;
  assert.equal(next.revision, before.revision);
  assert.equal(next.state.notes, before.state.notes);
  assert.equal(next.state.timer.remainingMs, 8000);
  const local = projectLocalRoomState(next.state, 5000 - next.serverTime);
  assert.equal(local.timer.lastTickAt, 5000);
  assert.equal(local.timer.remainingMs + local.timer.lastTickAt!, 13000);
  assert.equal(local.notes, before.state.notes);
  const expired = reconcileRoomSnapshot(next, { ...clone(next), serverTime: 11000, state: projectRoomState(clone(next.state), 11000) })!;
  assert.equal(expired.state.timer.running, false);
  assert.equal(expired.state.timer.remainingMs, 0);
  assert.equal(expired.state.notes, before.state.notes);
});

function member(connectionId: string, name = 'Member'): RoomMember {
  return { connectionId, presence: { userId: 'same-user', name, avatar: '🌿', color: '#FCA54C' } };
}
test('presence snapshots have stable ordering, deduplicate connections and preserve multiple browser sessions', () => {
  const before = reconcileRoster([], [member('b'), member('a')]);
  assert.deepEqual(before.map(entry => entry.connectionId), ['a', 'b']);
  assert.equal(reconcileRoster(before, [member('b'), member('a'), member('a')]), before);
  const changed = reconcileRoster(before, [member('b', 'Updated'), member('a')]);
  assert.equal(changed[0], before[0]);
  assert.notEqual(changed[1], before[1]);
  assert.equal(reconcileRoster(changed, [member('a')])[0], before[0]);
});

test('presence bursts share one request and superseded responses never replace the latest roster', async () => {
  const requests: Array<(value: number) => void> = [];
  const accepted: number[] = [];
  const refresh = createRosterRefresh({
    load: () => new Promise<number>(resolve => requests.push(resolve)),
    accept: value => accepted.push(value), isActive: () => true, onError: () => assert.fail('unexpected failure'),
  });
  const first = refresh();
  assert.equal(refresh(), first);
  assert.equal(refresh(), first);
  assert.equal(requests.length, 1);
  requests[0](1);
  await Promise.resolve();
  assert.deepEqual(accepted, []);
  assert.equal(requests.length, 2);
  requests[1](2);
  await first;
  assert.deepEqual(accepted, [2]);
});

test('late presence responses and failures are ignored after transport cleanup', async () => {
  let active = true;
  let resolve!: (value: number) => void;
  const refresh = createRosterRefresh({
    load: () => new Promise<number>(yes => { resolve = yes; }),
    accept: () => assert.fail('accepted after cleanup'), isActive: () => active,
    onError: () => assert.fail('reported after cleanup'),
  });
  const pending = refresh();
  active = false;
  resolve(1);
  await pending;
  await refresh(); // A completed enter callback after cleanup must not restart a request.
});
