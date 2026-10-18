import assert from 'node:assert/strict';
import test from 'node:test';
import { reflectionNoteId, ownUnrevealedDrafts, otherPrivateCardCount } from '../lib/private-card-view';
import type { PrivateDraft } from '../lib/journey';
import type { RetroNote } from '../lib/retro';
const draft = (id: string, extra: Partial<PrivateDraft> = {}): PrivateDraft => ({ id, category: 'well', text: 'Own text', submitted: true, energy: 'mid', version: 1, linkedNoteIds: [], createdAt: 1, updatedAt: 1, frozen: false, revealed: false, ...extra });
test('only other participants produce blurred placeholders, independently per column', () => {
  const own = [draft('a'), draft('b'), draft('empty', { text: ' ' }), draft('typing', { submitted: false }), draft('challenge', { category: 'didnt' })];
  assert.equal(otherPrivateCardCount(5, own, 'well'), 3);
  assert.equal(otherPrivateCardCount(1, own, 'didnt'), 0);
  assert.equal(otherPrivateCardCount(0, own, 'well'), 0);
});
test('public reveal replaces own private copy before private refetch settles', () => {
  const own = [draft('a'), draft('b')];
  const publicNotes = [{ id: reflectionNoteId('author', 'a') }] as RetroNote[];
  assert.deepEqual(ownUnrevealedDrafts(own, publicNotes, 'author').map(d => d.id), ['b']);
  assert.equal(otherPrivateCardCount(2, ownUnrevealedDrafts(own, publicNotes, 'author'), 'well'), 1);
  assert.deepEqual(ownUnrevealedDrafts([draft('a', { revealed: true })], [], 'author'), []);
  assert.equal(ownUnrevealedDrafts(own, publicNotes, 'other').length, 2);
  assert.deepEqual(ownUnrevealedDrafts([draft('legacy', { publicNoteId: 'original-public-id' })], [{ id: 'original-public-id' }] as RetroNote[], 'author'), []);
  assert.notEqual(reflectionNoteId('a:b', 'c'), reflectionNoteId('a', 'b:c'));
});
