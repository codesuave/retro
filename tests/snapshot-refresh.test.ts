import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSnapshotRefresh } from '../lib/snapshot-refresh';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
async function eventually(check: () => boolean) {
  const deadline = Date.now() + 500;
  while (!check() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal(check(), true, 'refresh did not recover within 500 ms');
}

test('a hint received during a snapshot request is reconciled before settling', async () => {
  const first = deferred<number>();
  const second = deferred<number>();
  let calls = 0;
  let accepted = 0;
  let target = 1;
  const refresh = createSnapshotRefresh({
    load: () => ++calls === 1 ? first.promise : second.promise,
    accept: value => { accepted = Math.max(accepted, value); },
    needsRefresh: () => accepted < target,
    isActive: () => true,
    onError: () => assert.fail('unexpected error'),
    retryDelay: 1
  });
  try {
    const loading = refresh.refresh();
    target = 2;
    assert.equal(refresh.refresh(), loading);
    first.resolve(1);
    await settle();
    assert.equal(calls, 2);
    assert.equal(accepted, 1);
    second.resolve(2);
    await loading;
    assert.equal(accepted, 2);
  } finally { refresh.cancel(); }
});

test('stale snapshots exhaust the bounded burst but retry until the latest target arrives', async () => {
  let calls = 0;
  let accepted = 0;
  const refresh = createSnapshotRefresh({
    load: async () => ++calls < 5 ? 2 : 5,
    accept: value => { accepted = Math.max(accepted, value); },
    needsRefresh: () => accepted < 5,
    isActive: () => true,
    onError: () => assert.fail('unexpected error'),
    retryDelay: 1
  });
  try {
    await refresh.refresh();
    assert.equal(calls, 3);
    assert.equal(accepted, 2);
    await eventually(() => accepted === 5);
    assert.equal(calls, 5);
  } finally { refresh.cancel(); }
});

test('failed requests recover through a scheduled retry', async () => {
  let calls = 0;
  let accepted = 0;
  const errors: unknown[] = [];
  const refresh = createSnapshotRefresh({
    load: async () => { if (++calls <= 2) throw new Error('Temporary failure'); return 7; },
    accept: value => { accepted = value; },
    needsRefresh: () => accepted < 7,
    isActive: () => true,
    onError: error => { errors.push(error); },
    retryDelay: 1
  });
  try {
    await assert.rejects(refresh.refresh(), /Temporary failure/);
    await eventually(() => accepted === 7);
    assert.equal(calls, 3);
    assert.equal(errors.length, 1);
  } finally { refresh.cancel(); }
});

test('cancellation with an inactive room ignores an in-flight snapshot and does not retry', async () => {
  const pending = deferred<number>();
  let active = true;
  let calls = 0;
  let accepted = 0;
  const refresh = createSnapshotRefresh({
    load: () => { calls++; return pending.promise; },
    accept: value => { accepted = value; },
    needsRefresh: () => true,
    isActive: () => active,
    onError: () => assert.fail('unexpected error'),
    retryDelay: 1
  });
  try {
    const loading = refresh.refresh();
    active = false;
    refresh.cancel();
    pending.resolve(10);
    await loading;
    await refresh.refresh();
    assert.equal(calls, 1);
    assert.equal(accepted, 0);
  } finally { refresh.cancel(); }
});
