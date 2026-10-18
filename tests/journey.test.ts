import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { PoolClient } from 'pg';
import pool from '../lib/db';
import { defaultRoomState, parseRoomCommand, RoomError, type RoomCommand } from '../lib/realtime-model';
import { newJourney } from '../lib/journey';
import { executeRoomCommand, getRoomBootstrap } from '../lib/realtime-server';
import { deletePrivateDraft, getPrivateDrafts, parseDraftDeletion, savePrivateDraft } from '../lib/private-drafts';
import { drainOutbox, type PublicRoomEvent } from '../lib/realtime-outbox';
import type { SessionUser } from '../lib/session';

const db = new PGlite();
const originalConnect = pool.connect;
const originalEnv = { ...process.env };
delete process.env.ABLY_API_KEY;
delete process.env.LIVEBLOCKS_SECRET_KEY;
delete process.env.RETRO_REALTIME_PROVIDER;
let tail = Promise.resolve();
pool.connect = async () => {
  let release!: () => void;
  const previous = tail;
  tail = new Promise<void>(resolve => { release = resolve; });
  await previous;
  return { query: async (sql: string, values?: unknown[]) => { const r = await db.query(sql, values); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; }, release } as unknown as PoolClient;
};
before(async () => {
  await db.exec(await readFile('schema.sql', 'utf8'));
  for (const id of ['owner', 'alice', 'bob']) {
    await db.query('INSERT INTO users(id,email,name,password_hash,created_at) VALUES($1,$2,$1,\'unused\',1)', [id, `${id}@test.invalid`]);
    await db.query('INSERT INTO memberships(user_id,group_id,role,created_at) VALUES($1,\'group\',\'member\',1)', [id]);
  }
});
after(async () => { pool.connect = originalConnect; process.env = originalEnv; await db.close(); await pool.end(); });
const user = (id: string): SessionUser => ({ id, name: id, email: `${id}@test.invalid`, groups: [], activeGroup: null });
let sequence = 0;
async function command(slug: string, actor: string, command: RoomCommand, commandId = `cmd-${++sequence}`) { return executeRoomCommand(slug, user(actor), { epoch: 1, commandId, command }); }
async function fixture(slug: string, journey = true) {
  const state = { ...defaultRoomState('Retro', 'owner', [], 'voyage'), ...(journey ? { journey: newJourney() } : {}) };
  await db.query("INSERT INTO boards(id,slug,title,group_id,creator_user_id,created_at) VALUES($1,$1,'Retro','group','owner',1)", [slug]);
  await db.query("INSERT INTO board_realtime_state(board_id,provider,epoch,revision,state_json,updated_at) VALUES($1,'ably',1,0,$2,1)", [slug, JSON.stringify(state)]);
  return getRoomBootstrap(slug, user('owner'), false);
}
async function save(slug: string, actor: string, id: string, category: 'well' | 'didnt', text: string, expectedVersion = 0, energy: 'low' | 'mid' | 'high' = 'mid', submit = true) {
  return savePrivateDraft(slug, user(actor), { id, category, text, expectedVersion, energy, submit });
}
async function reveal(slug: string, category: 'well' | 'didnt', actor = 'owner') {
  const room = await getRoomBootstrap(slug, user(actor), false);
  return command(slug, actor, { type: 'journey.reveal', category, expectedVersion: room.state.journey!.version });
}
async function switchReveal(slug: string, category: 'well' | 'didnt', enabled: boolean, actor = 'owner') {
  const room = await getRoomBootstrap(slug, user(actor), false);
  return command(slug, actor, { type: 'journey.reveal.set', category, enabled, expectedVersion: room.state.journey!.version });
}

test('reveal switches default off, enforce facilitator permissions and CAS, and support empty columns', async () => {
  const room = await fixture('switch-empty');
  assert.deepEqual(room.state.journey!.revealEnabled, { well: false, didnt: false });
  await assert.rejects(switchReveal('switch-empty', 'well', true, 'alice'), (error: unknown) => error instanceof RoomError && error.status === 403);
  const enabled = await switchReveal('switch-empty', 'well', true);
  assert.deepEqual(enabled.state.journey!.revealEnabled, { well: true, didnt: false });
  assert.equal(enabled.state.notes.length, 0);
  assert.equal(enabled.state.journey!.version, room.state.journey!.version + 1);
  await assert.rejects(command('switch-empty', 'owner', { type: 'journey.reveal.set', category: 'didnt', enabled: true, expectedVersion: room.state.journey!.version }), (error: unknown) => error instanceof RoomError && error.status === 409);
  const refreshed = await getRoomBootstrap('switch-empty', user('bob'), false);
  assert.deepEqual(refreshed.state.journey!.revealEnabled, { well: true, didnt: false });
  assert.equal(refreshed.revision, enabled.revision);
  for (const invalid of [{ category: 'action', enabled: true }, { category: 'well', enabled: 'true' }, { category: 'didnt' }]) assert.throws(() => parseRoomCommand({ type: 'journey.reveal.set', expectedVersion: 0, ...invalid }), RoomError);
});

test('switching a column on reveals its submitted snapshot and later submissions exactly once', async () => {
  await fixture('switch-submit');
  await save('switch-submit', 'alice', 'positive', 'well', 'Submitted positive');
  await save('switch-submit', 'bob', 'challenge', 'didnt', 'Private challenge');
  await save('switch-submit', 'alice', 'unfinished', 'well', 'Unfinished positive', 0, 'mid', false);
  const enabled = await switchReveal('switch-submit', 'well', true);
  assert.deepEqual(enabled.state.notes.map(note => note.text), ['Submitted positive']);
  assert.equal(JSON.stringify(enabled).includes('Private challenge'), false);
  assert.equal(JSON.stringify(enabled).includes('Unfinished positive'), false);
  assert.deepEqual(enabled.state.journey!.activity, { well: 0, didnt: 1 });
  const autosaved = await save('switch-submit', 'alice', 'unfinished', 'well', 'Still typing', 1, 'mid', false);
  assert.equal(autosaved.draft.revealed, false);
  assert.equal(autosaved.room.state.notes.length, 1);
  const published = await save('switch-submit', 'alice', 'unfinished', 'well', 'Ready now', 2, 'high', true);
  assert.equal(published.draft.revealed, true);
  assert.equal(published.draft.frozen, true);
  assert.equal(published.draft.publicNoteId, published.room.state.notes[1].id);
  assert.deepEqual(published.room.state.notes.map(note => note.text), ['Submitted positive', 'Ready now']);
  assert.deepEqual(published.room.state.notes.map(note => note.revealPosition), [1, 2]);
  assert.equal(published.room.state.journey!.version, enabled.state.journey!.version + 1);
  const replay = await switchReveal('switch-submit', 'well', true);
  assert.equal(replay.state.notes.length, 2, 'Enabling an already enabled switch never duplicates public notes');
  await assert.rejects(save('switch-submit', 'alice', 'unfinished', 'well', 'Changed after reveal', 3), /already been revealed/);
  assert.equal((await getRoomBootstrap('switch-submit', user('bob'), false)).state.notes[1].text, 'Ready now');
  const outbox = (await db.query<{ type: string; entity_version: number; reveal_position: number; next_attempt_at: number }>('SELECT * FROM board_realtime_outbox WHERE board_id=$1 AND revision=$2', ['switch-submit', published.room.revision])).rows[0];
  assert.equal(outbox.type, 'journey.reveal');
  assert.equal(JSON.stringify(outbox).includes('Private challenge'), false);
  const events: PublicRoomEvent[] = [];
  await drainOutbox({ boardId: 'switch-submit', now: Number(outbox.next_attempt_at), limit: 100, publish: async (_provider, event) => { events.push(event); } });
  assert.ok(events.some(event => event.revision === published.room.revision && event.revealPosition === 2 && event.entityVersion === published.room.state.journey!.version));
  assert.equal(JSON.stringify(events).includes('Ready now'), false, 'Realtime hints have metadata only');
});

test('switching off keeps public cards public while independently controlling subsequent private submissions', async () => {
  await fixture('switch-off');
  await switchReveal('switch-off', 'well', true);
  await save('switch-off', 'alice', 'public', 'well', 'Already public');
  await switchReveal('switch-off', 'didnt', true);
  const off = await switchReveal('switch-off', 'well', false);
  assert.deepEqual(off.state.journey!.revealEnabled, { well: false, didnt: true });
  assert.deepEqual(off.state.notes.map(note => note.text), ['Already public']);
  const hidden = await save('switch-off', 'alice', 'later', 'well', 'Later private positive');
  assert.equal(hidden.draft.revealed, false);
  assert.equal(JSON.stringify(hidden.room).includes('Later private positive'), false);
  const challenge = await save('switch-off', 'bob', 'public-challenge', 'didnt', 'Public challenge');
  assert.equal(challenge.draft.revealed, true);
  assert.deepEqual(challenge.room.state.notes.map(note => note.text), ['Already public', 'Public challenge']);
  const reopened = await switchReveal('switch-off', 'well', true);
  assert.equal(reopened.state.notes.filter(note => note.text === 'Already public').length, 1);
  assert.equal(reopened.state.notes.filter(note => note.text === 'Later private positive').length, 1);
});

test('an autosave after an empty submitted card is not exposed by another author submitting to an open column', async () => {
  await fixture('switch-autosave');
  await save('switch-autosave', 'alice', 'empty', 'well', '   ');
  await switchReveal('switch-autosave', 'well', true);
  await save('switch-autosave', 'alice', 'empty', 'well', 'New private editing', 1, 'mid', false);
  const other = await save('switch-autosave', 'bob', 'other', 'well', 'Bob ready');
  assert.deepEqual(other.room.state.notes.map(note => note.text), ['Bob ready']);
  assert.equal((await getPrivateDrafts('switch-autosave', user('alice'))).drafts[0].revealed, false);
});

test('private reflections stay author-only while shared activity exposes counts without content', async () => {
  await fixture('privacy');
  const secret = 'Never publish this challenge';
  const saved = await save('privacy', 'alice', 'private-1', 'didnt', secret);
  assert.equal(saved.draft.version, 1);
  assert.equal(saved.room.state.journey!.activity.didnt, 1);
  await save('privacy', 'bob', 'private-2', 'well', 'Bob private positive');
  assert.equal((await getPrivateDrafts('privacy', user('alice'))).drafts[0].text, secret);
  assert.equal((await getPrivateDrafts('privacy', user('bob'))).drafts[0].text, 'Bob private positive');
  assert.equal((await getPrivateDrafts('privacy', user('owner'))).drafts.length, 0);
  await assert.rejects(getPrivateDrafts('privacy', user('outsider')), /Forbidden/);
  const room = await getRoomBootstrap('privacy', user('bob'), false);
  assert.equal(JSON.stringify(room).includes(secret), false);
  assert.equal(JSON.stringify(room).includes('Bob private positive'), false);
  assert.equal(room.state.journey!.activity.didnt, 1);
  const persisted = await db.query('SELECT state_json FROM board_realtime_state UNION ALL SELECT state_json FROM board_snapshots');
  assert.equal(JSON.stringify(persisted.rows).includes(secret), false);
  const outbox = await db.query('SELECT * FROM board_realtime_outbox');
  assert.equal(JSON.stringify(outbox.rows).includes(secret), false);
});

test('autosaved cards stay private and uncounted until the author submits them', async () => {
  await fixture('submit-flow');
  const autosaved = await save('submit-flow', 'alice', 'not-ready', 'well', 'Still being edited', 0, 'mid', false);
  assert.equal(autosaved.draft.submitted, false);
  assert.equal(autosaved.room.state.journey!.activity.well, 0);
  assert.equal((await getPrivateDrafts('submit-flow', user('alice'))).drafts[0].text, 'Still being edited');
  await assert.rejects(reveal('submit-flow', 'well'), /no new private notes/);
  const submitted = await save('submit-flow', 'alice', 'not-ready', 'well', 'Ready for the reveal', 1, 'high', true);
  assert.equal(submitted.draft.submitted, true);
  assert.equal(submitted.room.state.journey!.activity.well, 1);
  const room = await reveal('submit-flow', 'well');
  assert.deepEqual(room.state.notes.map(note => note.text), ['Ready for the reveal']);
  assert.equal(room.state.notes[0].energy, 'high');
});

test('activity resets when the last submitted card becomes empty and repairs stale room counters', async () => {
  await fixture('activity-repair');
  await save('activity-repair', 'alice', 'one', 'well', 'One submitted card');
  assert.equal((await getRoomBootstrap('activity-repair', user('bob'), false)).state.journey!.activity.well, 1);
  const saved = await save('activity-repair', 'alice', 'one', 'well', '   ', 1, 'mid', false);
  assert.equal(saved.room.state.journey!.activity.well, 0);
  const row = (await db.query<{ state_json: string }>("SELECT state_json FROM board_realtime_state WHERE board_id='activity-repair'")).rows[0];
  const stale = JSON.parse(row.state_json);
  stale.journey.activity = { well: 8, didnt: 9 };
  await db.query("UPDATE board_realtime_state SET state_json=$1 WHERE board_id='activity-repair'", [JSON.stringify(stale)]);
  const repaired = await getRoomBootstrap('activity-repair', user('bob'), false);
  assert.deepEqual(repaired.state.journey!.activity, { well: 0, didnt: 0 });
  await assert.rejects(reveal('activity-repair', 'well'), /no new private notes/);
});

test('authors can delete submitted private cards, removing activity without revealing their contents', async () => {
  await fixture('delete-private');
  const secret = 'A private card to remove';
  const first = await save('delete-private', 'alice', 'remove-me', 'well', secret);
  await save('delete-private', 'alice', 'keep-me', 'didnt', 'Keep this private challenge');
  await command('delete-private', 'alice', { type: 'journey.ready', ready: true });
  const before = await getRoomBootstrap('delete-private', user('bob'), false);
  const result = await deletePrivateDraft('delete-private', user('alice'), { id: 'remove-me', expectedVersion: first.draft.version });
  assert.equal(result.room.revision, before.revision + 1);
  assert.deepEqual(result.room.state.journey!.activity, { well: 0, didnt: 1 });
  assert.equal(result.room.state.journey!.ready.alice, false);
  assert.equal(JSON.stringify(result.room).includes(secret), false);
  assert.deepEqual((await getPrivateDrafts('delete-private', user('alice'))).drafts.map(d => d.id), ['keep-me']);
  assert.equal((await getRoomBootstrap('delete-private', user('bob'), false)).state.journey!.activity.well, 0);
  await assert.rejects(reveal('delete-private', 'well'), /no new private notes/);
  const event = (await db.query<{ type: string }>('SELECT * FROM board_realtime_outbox WHERE board_id=$1 ORDER BY revision DESC LIMIT 1', ['delete-private'])).rows[0];
  assert.equal(event.type, 'journey.activity');
  assert.equal(JSON.stringify(event).includes(secret), false);
  const repeat = await deletePrivateDraft('delete-private', user('alice'), { id: 'remove-me', expectedVersion: first.draft.version });
  assert.equal(repeat.room.revision, result.room.revision, 'An accepted deletion can safely be retried');
  await assert.rejects(save('delete-private', 'alice', 'remove-me', 'well', secret, first.draft.version), (error: unknown) => error instanceof RoomError && error.status === 409);
  await assert.rejects(save('delete-private', 'alice', 'remove-me', 'well', secret, 0), (error: unknown) => error instanceof RoomError && error.status === 409);
  const tombstone = (await db.query<{ text: string; linked_note_ids: string; deleted_at: number; version: number }>('SELECT text,linked_note_ids,deleted_at,version FROM board_private_drafts WHERE board_id=$1 AND author_id=$2 AND id=$3', ['delete-private', 'alice', 'remove-me'])).rows[0];
  assert.equal(tombstone.text, '');
  assert.equal(tombstone.linked_note_ids, '[]');
  assert.ok(Number(tombstone.deleted_at) > 0);
  assert.equal(Number(tombstone.version), first.draft.version + 1);
  const events: PublicRoomEvent[] = [];
  const pending = (await db.query<{ next_attempt_at: number }>('SELECT next_attempt_at FROM board_realtime_outbox WHERE board_id=$1 AND revision=$2', ['delete-private', result.room.revision])).rows[0];
  await drainOutbox({ boardId: 'delete-private', now: Number(pending.next_attempt_at), limit: 100, publish: async (_provider, update) => { events.push(update); } });
  assert.ok(events.some(update => update.type === 'journey.activity' && update.revision === result.room.revision), 'The accepted deletion remains publishable after the initial publication fails');
  assert.equal(JSON.stringify(events).includes(secret), false);
});

test('private deletion is scoped to its author, rejects stale versions, and never deletes another author with the same ID', async () => {
  await fixture('delete-author');
  await save('delete-author', 'alice', 'shared-id', 'well', 'Alice original');
  await save('delete-author', 'bob', 'shared-id', 'well', 'Bob original');
  const updated = await save('delete-author', 'alice', 'shared-id', 'well', 'Alice latest', 1);
  await assert.rejects(deletePrivateDraft('delete-author', user('alice'), { id: 'shared-id', expectedVersion: 1 }), (error: unknown) => error instanceof RoomError && error.status === 409);
  await deletePrivateDraft('delete-author', user('owner'), { id: 'shared-id', expectedVersion: 2 });
  assert.equal((await getPrivateDrafts('delete-author', user('alice'))).drafts[0].text, 'Alice latest');
  assert.equal((await getPrivateDrafts('delete-author', user('bob'))).drafts[0].text, 'Bob original');
  await assert.rejects(deletePrivateDraft('delete-author', user('outsider'), { id: 'shared-id', expectedVersion: 2 }), (error: unknown) => error instanceof RoomError && error.status === 403);
  await deletePrivateDraft('delete-author', user('alice'), { id: 'shared-id', expectedVersion: updated.draft.version });
  assert.equal((await getPrivateDrafts('delete-author', user('alice'))).drafts.length, 0);
  assert.equal((await getPrivateDrafts('delete-author', user('bob'))).drafts[0].text, 'Bob original');
});

test('frozen and revealed cards cannot be removed through the private draft endpoint', async () => {
  await fixture('delete-frozen');
  const saved = await save('delete-frozen', 'alice', 'frozen', 'well', 'Frozen reflection');
  await db.query('INSERT INTO board_frozen_drafts(board_id,category,position,author_id,draft_id,note_json,revealed) VALUES($1,$2,1,$3,$4,$5,FALSE)', ['delete-frozen', 'well', 'alice', 'frozen', JSON.stringify({ id: 'frozen-public', category: 'well', text: 'Frozen reflection', authorId: 'alice', author: 'Alice', avatar: '', color: '', createdAt: 1, energy: 'mid', voters: [], reactions: {}, version: 1 })]);
  await assert.rejects(deletePrivateDraft('delete-frozen', user('alice'), { id: 'frozen', expectedVersion: saved.draft.version }), (error: unknown) => error instanceof RoomError && error.status === 409);
  const revealed = await reveal('delete-frozen', 'well');
  await assert.rejects(deletePrivateDraft('delete-frozen', user('alice'), { id: 'frozen', expectedVersion: saved.draft.version }), (error: unknown) => error instanceof RoomError && error.status === 409);
  assert.equal((await getPrivateDrafts('delete-frozen', user('alice'))).drafts.length, 1);
  assert.equal(revealed.state.notes[0].text, 'Frozen reflection');
  assert.equal((await getRoomBootstrap('delete-frozen', user('bob'), false)).state.notes.length, 1);
});

test('private deletion validates IDs and versions before connecting to storage', () => {
  for (const input of [null, {}, { id: '', expectedVersion: 1 }, { id: 'one', expectedVersion: -1 }, { id: 'one', expectedVersion: 1.1 }, { id: 'one', expectedVersion: '1' }, { id: 'x'.repeat(101), expectedVersion: 1 }]) {
    assert.throws(() => parseDraftDeletion(input), (error: unknown) => error instanceof RoomError && error.status === 400);
  }
  assert.deepEqual(parseDraftDeletion({ id: 'one', expectedVersion: 1 }), { id: 'one', expectedVersion: 1 });
});

test('facilitators reveal the two reflection columns separately and only revealed notes become public', async () => {
  await fixture('columns');
  await save('columns', 'alice', 'positive-1', 'well', 'A helpful review habit', 0, 'high');
  await save('columns', 'bob', 'challenge-1', 'didnt', 'A slow release');
  await assert.rejects(reveal('columns', 'well', 'alice'), /facilitator/);
  let room = await reveal('columns', 'well');
  assert.deepEqual(room.state.notes.map(note => note.text), ['A helpful review habit']);
  assert.equal(room.state.notes[0].energy, 'high', 'The private tone choice is preserved on reveal');
  assert.equal(room.state.journey!.activity.well, 0);
  assert.equal(room.state.journey!.activity.didnt, 1);
  assert.equal(JSON.stringify(room).includes('A slow release'), false);
  room = await reveal('columns', 'didnt');
  assert.deepEqual(room.state.notes.map(note => note.category), ['well', 'didnt']);
  assert.deepEqual(room.state.notes.map(note => note.text), ['A helpful review habit', 'A slow release']);
});

test('reveal publishes a frozen batch, leaves later private notes blurred, and permits future rounds', async () => {
  await fixture('rounds');
  await save('rounds', 'alice', 'one', 'well', 'Frozen text');
  await save('rounds', 'bob', 'two', 'well', 'Second frozen text');
  const first = await reveal('rounds', 'well');
  assert.equal(first.state.notes.length, 2);
  assert.deepEqual(first.state.notes.map(note => note.revealPosition), [1, 2]);
  await assert.rejects(save('rounds', 'alice', 'one', 'well', 'Changed after reveal', 1), /already been revealed/);
  await save('rounds', 'alice', 'three', 'well', 'Later reflection');
  const current = await getRoomBootstrap('rounds', user('bob'), false);
  assert.equal(current.state.journey!.activity.well, 1);
  assert.equal(JSON.stringify(current).includes('Later reflection'), false);
  const second = await reveal('rounds', 'well');
  assert.deepEqual(second.state.notes.map(note => note.text), ['Frozen text', 'Second frozen text', 'Later reflection']);
  assert.deepEqual(second.state.notes.map(note => note.revealPosition), [1, 2, 3]);
});

test('older managed rooms restore pending draft activity and reuse unrevealed frozen copies', async () => {
  const oldState = { ...defaultRoomState('Retro', 'owner', [], 'voyage'), journey: { phase: 'LOBBY', version: 0, ready: {}, queues: {} } };
  await db.query("INSERT INTO boards(id,slug,title,group_id,creator_user_id,created_at) VALUES('older-managed-room','older-managed-room','Retro','group','owner',1)");
  await db.query("INSERT INTO board_realtime_state(board_id,provider,epoch,revision,state_json,updated_at) VALUES('older-managed-room','ably',1,0,$1,1)", [JSON.stringify(oldState)]);
  await db.query(`INSERT INTO board_private_drafts(board_id,author_id,id,category,text,submitted,version,linked_note_ids,created_at,updated_at) VALUES('older-managed-room','alice','old-draft','well','A draft saved before this update',TRUE,1,'[]',10,20)`);
  const frozenNote = { id: 'old-public-id', category: 'well', text: 'Frozen copy from the earlier session', authorId: 'alice', author: 'alice', avatar: '🌿', color: '#abc', createdAt: 10, energy: 'mid', voters: [], reactions: {}, version: 1, revealPosition: 1, linkedNoteIds: [] };
  await db.query(`INSERT INTO board_frozen_drafts(board_id,category,position,author_id,draft_id,note_json) VALUES('older-managed-room','well',1,'alice','old-draft',$1)`, [JSON.stringify(frozenNote)]);
  assert.equal((await getPrivateDrafts('older-managed-room', user('alice'))).drafts[0].publicNoteId, 'old-public-id');
  let room = await getRoomBootstrap('older-managed-room', user('bob'), false);
  assert.deepEqual(room.state.journey!.revealEnabled, { well: false, didnt: false });
  const migrated = (await db.query<{ state_json: string }>("SELECT state_json FROM board_realtime_state WHERE board_id='older-managed-room'")).rows[0];
  assert.deepEqual(JSON.parse(migrated.state_json).journey.revealEnabled, { well: false, didnt: false });
  assert.equal(room.state.journey!.activity.well, 1);
  assert.equal(JSON.stringify(room).includes(frozenNote.text), false);
  room = await command('older-managed-room', 'owner', { type: 'journey.reveal', category: 'well', expectedVersion: room.state.journey!.version });
  assert.deepEqual(room.state.notes.map(note => note.text), [frozenNote.text]);
  assert.equal(room.state.journey!.activity.well, 0);
});

test('legacy reflection-card mutation cannot bypass privacy, while action cards keep working', async () => {
  const room = await fixture('bypass');
  await assert.rejects(command('bypass', 'alice', { type: 'note.add', note: { id: 'leak', category: 'well', text: 'leak', authorId: 'alice', author: 'Alice', avatar: '', color: '', energy: 'mid', createdAt: 0 } }), /private drafts/);
  const action = await command('bypass', 'alice', { type: 'note.add', note: { id: 'action', category: 'action', text: 'Document deploys', authorId: 'alice', author: 'Alice', avatar: '', color: '', energy: 'mid', createdAt: 0 } });
  assert.equal(action.state.notes[0].text, 'Document deploys');
  assert.equal(room.state.journey!.phase, 'LOBBY');
  assert.throws(() => parseRoomCommand({ type: 'journey.reveal', category: 'action', expectedVersion: 0 }), RoomError);
});

test('accepted board changes retain durable outbox retries and stable event metadata', async () => {
  await fixture('outbox');
  await command('outbox', 'owner', { type: 'title.set', value: 'Renamed' }, 'rename');
  let pending = (await db.query<{event_id:string; attempts:number; next_attempt_at:number; delivered_at:number|null}>("SELECT * FROM board_realtime_outbox WHERE board_id='outbox'")).rows;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].delivered_at, null);
  const events: PublicRoomEvent[] = [];
  const due = Number(pending[0].next_attempt_at);
  await drainOutbox({ boardId: 'outbox', now: due, publish: async (_provider, event) => { events.push(event); throw new Error('injected publish failure'); } });
  pending = (await db.query<typeof pending[number]>("SELECT * FROM board_realtime_outbox WHERE board_id='outbox'")).rows;
  assert.equal(pending[0].delivered_at, null);
  const delivered = await drainOutbox({ boardId: 'outbox', now: Number(pending[0].next_attempt_at), publish: async (_provider, event) => { events.push(event); } });
  assert.equal(delivered.delivered, 1);
  assert.equal(events[0].eventId, events[1].eventId);
  assert.deepEqual(Object.keys(events[0]).sort(), ['entityVersion', 'epoch', 'eventId', 'revealPosition', 'revision', 'roomId', 'serverTime', 'type'].sort());
});
