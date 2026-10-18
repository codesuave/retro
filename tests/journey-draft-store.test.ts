import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JourneyDraftStore, DraftRequestError, type LocalDraft } from '../lib/journey-draft-store';
import type { DraftInput, PrivateDraft } from '../lib/journey';
import type { RoomBootstrap } from '../lib/realtime-model';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const room = { revision: 1 } as RoomBootstrap;
function remote(input: DraftInput, submitted = !!input.submit): PrivateDraft {
  return { id: input.id, category: input.category, text: input.text, energy: input.energy ?? 'mid',
    linkedNoteIds: input.linkedNoteIds ?? [], submitted, version: input.expectedVersion + 1,
    createdAt: 1, updatedAt: 2, frozen: false, revealed: false };
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness() {
  const rows = new Map<string, PrivateDraft>();
  const calls: DraftInput[] = [];
  let online = true;
  let persisted: LocalDraft[] = [];
  const roomChanges: (RoomBootstrap | undefined)[] = [];
  const options = {
    load: async () => ({ drafts: [...rows.values()] }),
    save: async (input: DraftInput) => {
      calls.push(input);
      const prior = rows.get(input.id);
      if ((prior?.version ?? 0) !== input.expectedVersion) throw new DraftRequestError(409);
      const draft = remote(input, !!prior?.submitted || !!input.submit);
      rows.set(input.id, draft);
      return { draft, room };
    },
    remove: async (input: { id: string; expectedVersion: number }) => {
      const old = rows.get(input.id);
      if (old && old.version !== input.expectedVersion) throw new DraftRequestError(409);
      rows.delete(input.id);
      return { room };
    },
    online: () => online,
    persist: (drafts: LocalDraft[]) => { persisted = drafts; },
    onRoomChange: (snapshot?: RoomBootstrap) => { roomChanges.push(snapshot); },
    debounceMs: 60_000
  };
  const store = new JourneyDraftStore(options);
  return { store, rows, calls, options, roomChanges, setOnline: (value: boolean) => { online = value; }, getPersisted: () => persisted };
}
const card = (store: JourneyDraftStore, id: string) => store.getSnapshot().drafts.find(d => d.id === id)!;

test('empty composers are reused and never show saving or send requests', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    assert.equal(h.store.add('well'), id);
    assert.notEqual(h.store.add('didnt'), id);
    assert.equal(card(h.store, id).saveState, 'idle');
    h.store.setEnergy(id, 'high');
    await h.store.submit(id);
    await h.store.flush();
    assert.equal(h.calls.length, 0);
    assert.equal(card(h.store, id).saveState, 'idle');
  } finally { h.store.cancel(); }
});

test('autosave and immediate double-click submission serialize without duplicate submit', async () => {
  const h = harness();
  const first = deferred<{ draft: PrivateDraft; room: RoomBootstrap }>();
  const originalSave = h.options.save;
  let active = 0;
  let peak = 0;
  h.options.save = async input => {
    active++; peak = Math.max(peak, active);
    try {
      if (!h.calls.length) { h.calls.push(input); return await first.promise; }
      return await originalSave(input);
    } finally { active--; }
  };
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    h.store.edit(id, 'First private text');
    const saving = h.store.flush();
    await settle();
    assert.equal(h.calls.length, 1);
    h.store.edit(id, 'Final private text');
    const submitting = h.store.submit(id);
    await h.store.submit(id);
    const saved = remote(h.calls[0]);
    h.rows.set(id, saved);
    first.resolve({ draft: saved, room });
    await Promise.all([saving, submitting]);
    assert.equal(peak, 1);
    assert.deepEqual(h.calls.map(call => [call.text, call.expectedVersion, call.submit]), [
      ['First private text', 0, false], ['Final private text', 1, true]
    ]);
    assert.equal(card(h.store, id).dirty, false);
    assert.equal(card(h.store, id).saveState, 'submitted');
    assert.equal(h.roomChanges.length, 2);
    assert.equal(h.getPersisted()[0].text, 'Final private text');
  } finally { h.store.cancel(); }
});

test('edits during autosave stay dirty until the newer text is acknowledged', async () => {
  const h = harness();
  const first = deferred<{ draft: PrivateDraft; room: RoomBootstrap }>();
  const second = deferred<{ draft: PrivateDraft; room: RoomBootstrap }>();
  h.options.save = async input => { h.calls.push(input); return h.calls.length === 1 ? first.promise : second.promise; };
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    h.store.edit(id, 'Original');
    const saving = h.store.flush();
    await settle();
    h.store.edit(id, 'Newer local edit');
    first.resolve({ draft: remote(h.calls[0]), room });
    await settle();
    assert.equal(h.calls.length, 2);
    assert.equal(card(h.store, id).text, 'Newer local edit');
    assert.equal(card(h.store, id).dirty, true);
    assert.equal(card(h.store, id).saveState, 'saving');
    assert.equal(h.calls[1].expectedVersion, 1);
    second.resolve({ draft: remote(h.calls[1]), room });
    await saving;
    assert.equal(card(h.store, id).dirty, false);
    assert.equal(card(h.store, id).saveState, 'saved');
  } finally { h.store.cancel(); }
});

test('a lost accepted submit response reconciles through GET without submitting twice', async () => {
  const h = harness();
  const save = h.options.save;
  h.options.save = async input => { await save(input); throw new Error('Response lost after commit'); };
  try {
    await h.store.refresh();
    const id = h.store.add('didnt');
    h.store.edit(id, 'Private challenge');
    await h.store.submit(id);
    assert.equal(h.calls.length, 1);
    assert.equal(card(h.store, id).saveState, 'submitted');
    assert.equal(card(h.store, id).dirty, false);
    assert.equal(card(h.store, id).uncertainInput, undefined);
    assert.deepEqual(h.roomChanges, [undefined]);
    await h.store.retry(id);
    assert.equal(h.calls.length, 1);
  } finally { h.store.cancel(); }
});

test('failed and offline saves settle honestly, retain text and can be retried', async () => {
  const h = harness();
  const save = h.options.save;
  h.options.save = async input => { h.calls.push(input); throw new Error('Network failure'); };
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    h.store.edit(id, 'Keep this text');
    await assert.rejects(h.store.flush());
    assert.equal(card(h.store, id).saveState, 'error');
    assert.equal(card(h.store, id).dirty, true);
    assert.equal(card(h.store, id).text, 'Keep this text');
    h.options.save = save;
    await h.store.retry(id);
    assert.equal(card(h.store, id).saveState, 'saved');
    h.setOnline(false);
    h.store.edit(id, 'Edited offline');
    await h.store.submit(id);
    assert.equal(card(h.store, id).saveState, 'offline');
    assert.equal(card(h.store, id).text, 'Edited offline');
    h.setOnline(true);
    await h.store.reconnect();
    assert.equal(card(h.store, id).saveState, 'submitted');
    assert.equal(card(h.store, id).text, 'Edited offline');
  } finally { h.store.cancel(); }
});

test('conflicts preserve edits and do not overwrite before reload plus explicit retry', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('didnt');
    h.store.edit(id, 'Initial');
    await h.store.flush();
    h.rows.set(id, { ...h.rows.get(id)!, version: 2, text: 'Another browser edit' });
    h.store.edit(id, 'My unsaved edit');
    await assert.rejects(h.store.flush());
    assert.equal(card(h.store, id).saveState, 'conflict');
    assert.equal(card(h.store, id).text, 'My unsaved edit');
    const count = h.calls.length;
    await h.store.retry(id);
    assert.equal(h.calls.length, count);
    await h.store.reloadVersion(id);
    assert.equal(card(h.store, id).version, 2);
    assert.equal(card(h.store, id).text, 'My unsaved edit');
    assert.equal(card(h.store, id).saveState, 'error');
    assert.equal(h.calls.length, count);
    await h.store.retry(id);
    assert.equal(h.rows.get(id)!.text, 'My unsaved edit');
    assert.equal(h.rows.get(id)!.version, 3);
    assert.equal(card(h.store, id).saveState, 'saved');
  } finally { h.store.cancel(); }
});

test('restored uncertain submission acknowledges remote version before saving newer local edits', async () => {
  const h = harness();
  const input: DraftInput = { id: 'restored', category: 'well', text: 'Accepted before refresh', energy: 'high', expectedVersion: 2, linkedNoteIds: [], submit: true };
  h.rows.set(input.id, remote(input));
  const local: LocalDraft = { ...remote(input), version: 2, text: 'Newer unsaved edit', submitted: false, dirty: true,
    submitRequested: true, uncertainInput: input, saveState: 'error' };
  try {
    h.store.restore([local]);
    await h.store.refresh();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].expectedVersion, 3);
    assert.equal(h.calls[0].submit, false);
    assert.equal(h.calls[0].text, 'Newer unsaved edit');
    assert.equal(card(h.store, input.id).version, 4);
    assert.equal(card(h.store, input.id).submitted, true);
    assert.equal(card(h.store, input.id).saveState, 'submitted');
  } finally { h.store.cancel(); }
});

test('restored unsaved cards leave saving state when initial loading fails offline', async () => {
  const h = harness();
  const id = h.store.add('well');
  h.store.edit(id, 'Unsaved text from this device');
  const cached = [...h.getPersisted()];
  h.store.cancel();
  h.store.start(); // A refreshed hook reactivates the store before restoring its cache.
  h.setOnline(false);
  h.options.load = async () => { throw new Error('Offline'); };
  try {
    h.store.restore(cached);
    await assert.rejects(h.store.refresh());
    assert.equal(card(h.store, id).text, 'Unsaved text from this device');
    assert.equal(card(h.store, id).saveState, 'offline');
    assert.equal(h.calls.length, 0);
    h.setOnline(true);
    h.options.load = async () => ({ drafts: [] });
    await h.store.reconnect();
    assert.equal(card(h.store, id).saveState, 'saved');
    assert.equal(h.rows.get(id)!.text, 'Unsaved text from this device');
  } finally { h.store.cancel(); }
});

test('restored uncertain submission leaves submitting state when initial loading fails', async () => {
  const h = harness();
  const input: DraftInput = { id: 'uncertain-load', category: 'didnt', text: 'Previously attempted submit',
    energy: 'mid', expectedVersion: 1, linkedNoteIds: [], submit: true };
  const local: LocalDraft = { ...remote(input), version: 1, submitted: false, dirty: false,
    submitRequested: true, uncertainInput: input, saveState: 'submitting' };
  h.options.load = async () => { throw new Error('Initial load failed'); };
  try {
    h.store.restore([local]);
    await assert.rejects(h.store.refresh());
    assert.equal(card(h.store, input.id).text, input.text);
    assert.equal(card(h.store, input.id).saveState, 'error');
    assert.deepEqual(card(h.store, input.id).uncertainInput, input);
    assert.equal(h.calls.length, 0);
  } finally { h.store.cancel(); }
});

test('failed submission of autosaved unchanged text stays error until explicit retry', async () => {
  const h = harness();
  const save = h.options.save;
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    h.store.edit(id, 'An already autosaved card');
    await h.store.flush();
    h.options.save = async input => { h.calls.push(input); throw new Error('Submission rejected by network'); };
    await assert.rejects(h.store.submit(id));
    assert.equal(card(h.store, id).submitted, false);
    assert.equal(card(h.store, id).saveState, 'error');
    assert.equal(card(h.store, id).text, 'An already autosaved card');
    assert.equal(h.rows.get(id)!.submitted, false);
    h.options.save = save;
    await h.store.retry(id);
    assert.equal(card(h.store, id).saveState, 'submitted');
    assert.equal(h.rows.get(id)!.submitted, true);
  } finally { h.store.cancel(); }
});

test('failure saving one card does not prevent other cards from saving', async () => {
  const h = harness();
  const save = h.options.save;
  try {
    await h.store.refresh();
    const failed = h.store.add('well');
    h.store.edit(failed, 'Keep failed card locally');
    const successful = h.store.add('well');
    h.store.edit(successful, 'Save this separate card');
    h.options.save = async input => {
      if (input.id === failed) { h.calls.push(input); throw new Error('Injected first-card failure'); }
      return save(input);
    };
    await assert.rejects(h.store.flush());
    assert.equal(card(h.store, failed).saveState, 'error');
    assert.equal(card(h.store, failed).text, 'Keep failed card locally');
    assert.equal(card(h.store, successful).saveState, 'saved');
    assert.equal(h.rows.get(successful)!.text, 'Save this separate card');
    assert.equal(h.calls.length, 2);
  } finally { h.store.cancel(); }
});


test('edits retained after reveal become a new draft without its old public identity', async () => {
  const h = harness();
  try {
    const saved = { ...remote({ id: 'legacy', category: 'well', text: 'Frozen text', expectedVersion: 0, submit: true }), publicNoteId: 'old-public-id' };
    h.rows.set(saved.id, saved);
    await h.store.refresh();
    h.store.edit(saved.id, 'A newer private edit');
    h.rows.set(saved.id, { ...saved, revealed: true, frozen: true });
    await h.store.refresh();
    const carried = h.store.getSnapshot().drafts.find(d => d.id !== saved.id)!;
    assert.equal(carried.text, 'A newer private edit');
    assert.equal(carried.publicNoteId, undefined);
    assert.equal(carried.submitted, false);
    assert.equal(carried.revealed, false);
  } finally { h.store.cancel(); }
});


test('deletion waits for an in-flight autosave and duplicate clicks delete only once', async () => {
  const h = harness();
  const gate = deferred<{ draft: PrivateDraft; room: RoomBootstrap }>();
  const originalRemove = h.options.remove;
  let deletes = 0;
  h.options.remove = async input => { deletes++; assert.equal(input.expectedVersion, 1); return originalRemove(input); };
  h.options.save = async input => { h.calls.push(input); const saved = remote(input); h.rows.set(saved.id, saved); await gate.promise; return { draft: saved, room }; };
  try {
    await h.store.refresh();
    const id = h.store.add('well');
    h.store.edit(id, 'Card to remove');
    const saving = h.store.flush();
    await settle();
    const deleting = h.store.remove(id);
    await h.store.remove(id);
    h.store.edit(id, 'Ignored while deleting');
    gate.resolve({ draft: h.rows.get(id)!, room });
    await saving; await deleting; await h.store.flush();
    assert.equal(deletes, 1);
    assert.equal(h.calls.length, 1);
    assert.equal(h.store.getSnapshot().drafts.length, 0);
    assert.equal(h.rows.size, 0);
  } finally { h.store.cancel(); }
});

test('a lost delete response reconciles without resurrecting the submitted card', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('well'); h.store.edit(id, 'Submitted card'); await h.store.submit(id);
    h.options.remove = async input => { h.rows.delete(input.id); throw new DraftRequestError(503); };
    await h.store.remove(id); await h.store.refresh(); await h.store.flush();
    assert.equal(h.rows.size, 0);
    assert.equal(h.store.getSnapshot().drafts.length, 0);
  } finally { h.store.cancel(); }
});

test('failed offline deletion keeps the card and can be retried after reconnect', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('well'); h.store.edit(id, 'Keep until deleted'); await h.store.submit(id);
    h.setOnline(false);
    await assert.rejects(h.store.remove(id));
    assert.equal(card(h.store, id).text, 'Keep until deleted');
    assert.equal(card(h.store, id).deleting, false);
    h.setOnline(true); await h.store.remove(id);
    assert.equal(h.rows.size, 0);
  } finally { h.store.cancel(); }
});

test('refresh removes remotely deleted submissions but retains unsaved edits as a fresh private draft', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('well'); h.store.edit(id, 'Submitted card'); await h.store.submit(id);
    h.rows.delete(id); await h.store.refresh();
    assert.equal(h.store.getSnapshot().drafts.length, 0);
    const next = h.store.add('well'); h.store.edit(next, 'Original'); await h.store.submit(next);
    h.store.edit(next, 'Unsaved edit'); h.rows.delete(next); await h.store.refresh();
    const preserved = h.store.getSnapshot().drafts[0];
    assert.notEqual(preserved.id, next);
    assert.equal(preserved.text, 'Unsaved edit');
    assert.equal(preserved.submitted, false);
  } finally { h.store.cancel(); }
});

test('a delayed offline load failure cannot strand edits after reconnect', async () => {
  const h = harness();
  try {
    await h.store.refresh();
    const id = h.store.add('well'); h.store.edit(id, 'Original'); await h.store.flush();
    const delayed = deferred<{ drafts: PrivateDraft[] }>();
    const originalLoad = h.options.load;
    let first = true;
    h.options.load = () => { if (first) { first = false; return delayed.promise; } return originalLoad(); };
    h.setOnline(false); h.store.edit(id, 'Latest offline text');
    const loading = h.store.refresh();
    await settle();
    h.setOnline(true);
    const reconnecting = h.store.reconnect();
    delayed.reject(new Error('Previous offline request failed after reconnect'));
    await assert.rejects(loading);
    await reconnecting;
    assert.equal(card(h.store, id).saveState, 'saved');
    assert.equal(card(h.store, id).dirty, false);
    assert.equal(h.rows.get(id)?.text, 'Latest offline text');
  } finally { h.store.cancel(); }
});
