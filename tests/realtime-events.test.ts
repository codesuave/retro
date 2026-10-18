import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roomEventRevision } from '../lib/realtime-events';
const current = { roomId: 'room', epoch: 2, revision: 4 };
const event = { ...current, revision: 5, type: 'journey.reveal', eventId: 'event', serverTime: 100, entityVersion: 2, revealPosition: 1 };
test('private activity and privacy-enablement hints trigger reconciliation without private payloads', () => {
  for (const type of ['journey.activity', 'journey.enabled']) {
    const seen = new Set<string>();
    const hint = { ...event, type, entityVersion: null, revealPosition: null };
    assert.equal(roomEventRevision(hint, current, seen), 5);
    assert.equal(roomEventRevision(hint, current, seen), null);
    assert.equal(roomEventRevision({ ...hint, revision: 4 }, current, new Set()), null);
  }
});
test('typed public hints refresh immediately, deduplicate and accept revision gaps', () => {
  const seen = new Set<string>();
  assert.equal(roomEventRevision(event, current, seen), 5);
  assert.equal(roomEventRevision(event, current, seen), null);
  assert.equal(roomEventRevision({ ...event, eventId: 'gap', revision: 20 }, current, seen), 20);
  assert.equal(roomEventRevision({ type: 'board.changed', epoch: 2, revision: 6 }, current, seen), 6);
});
test('stale, wrong room, wrong epoch, unknown and malformed hints cannot refresh', () => {
  for (const value of [null, {}, { ...event, revision: 4 }, { ...event, revision: -1 }, { ...event, revision: 5.5 }, { ...event, epoch: 1 }, { ...event, epoch: 3 }, { ...event, roomId: 'other' }, { ...event, type: 'private.draft' }, { ...event, eventId: '' }, { ...event, serverTime: NaN }, { ...event, entityVersion: '2' }]) {
    assert.equal(roomEventRevision(value, current, new Set()), null);
  }
});
