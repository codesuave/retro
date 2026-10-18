import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

const base = process.env.RETRO_TEST_URL ?? 'http://127.0.0.1:3011';
const browser = await chromium.launch({ headless: true });
const contexts = [];
const slug = `privacy-sync-${Date.now()}`;
let created = false;
const parse = async response => { assert.ok(response.ok(), `Request failed with HTTP ${response.status()}`); return response.json(); };
try {
  for (const email of ['demo@retro.local', 'user19@retro.local', 'user20@retro.local']) {
    const context = await browser.newContext({ reducedMotion: 'reduce' }); contexts.push(context);
    await parse(await context.request.post(`${base}/api/auth/login`, { data: { email, password: 'RetroLocal123!' } }));
  }
  const [facilitator, author, observer] = contexts.map(context => context.request);
  await parse(await facilitator.post(`${base}/api/boards`, { data: { slug, title: 'Private reflections sync check' } })); created = true;
  const get = async client => parse(await client.get(`${base}/api/boards/${slug}/realtime`));
  const command = async (client, body) => { const room = await get(client); return parse(await client.post(`${base}/api/boards/${slug}/commands`, { data: { commandId: randomUUID(), epoch: room.epoch, command: body } })); };
  const save = async (id, category, text, expectedVersion = 0) => parse(await author.post(`${base}/api/boards/${slug}/drafts`, { data: { id, category, text, expectedVersion, submit: true } }));
  const reveal = async (category) => { const room = await get(facilitator); return command(facilitator, { type: 'journey.reveal', category, expectedVersion: room.state.journey.version }); };
  await command(facilitator, { type: 'theme.set', themeId: 'voyage' });
  let room = await get(facilitator);
  assert.equal(room.state.themeId, 'voyage', 'New private boards preserve the selected classic theme');
  assert.equal(room.state.journey.activity.well, 0);
  const positives = Array.from({ length: 5 }, (_, index) => `Private sync positive ${index + 1}`);
  const challenges = Array.from({ length: 5 }, (_, index) => `Private sync challenge ${index + 1}`);
  const challenge = challenges[0];
  // Autosave must persist privately without creating a revealable activity card.
  await parse(await author.post(`${base}/api/boards/${slug}/drafts`, { data: { id: 'unfinished', category: 'well', text: 'Unsubmitted private draft', expectedVersion: 0 } }));
  assert.equal((await get(observer)).state.journey.activity.well, 0);
  for (let index = 0; index < 5; index++) {
    await save(`positive-${index}`, 'well', positives[index]);
    await save(`challenge-${index}`, 'didnt', challenges[index]);
  }
  for (const client of [facilitator, observer]) {
    assert.equal((await parse(await client.get(`${base}/api/boards/${slug}/drafts`))).drafts.length, 0, 'Other users cannot retrieve private text');
    const shared = JSON.stringify(await get(client));
    for (const secret of [...positives, ...challenges, 'Unsubmitted private draft']) assert.equal(shared.includes(secret), false, 'Shared snapshots must not contain draft contents');
  }
  room = await get(observer);
  assert.deepEqual(room.state.journey.activity, { well: 5, didnt: 5 });
  const stale = await author.post(`${base}/api/boards/${slug}/drafts`, { data: { id: 'positive-0', category: 'well', text: 'stale override', expectedVersion: 0 } });
  assert.equal(stale.status(), 409, 'Stale autosave cannot replace a newer draft');
  await assert.rejects(async () => command(observer, { type: 'journey.reveal', category: 'well', expectedVersion: room.state.journey.version }), /HTTP 403/);

  const observerPage = await contexts[2].newPage();
  let observedRevision = 0;
  observerPage.on('response', async response => {
    if (response.url().endsWith(`/api/boards/${slug}/realtime`) && response.ok()) {
      const snapshot = await response.json().catch(() => undefined);
      observedRevision = Math.max(observedRevision, snapshot?.revision ?? 0);
    }
  });
  await observerPage.goto(`${base}/board/${slug}`, { waitUntil: 'domcontentloaded' });
  await observerPage.locator('[data-connection-status="live"]').waitFor({ timeout: 20000 });
  await observerPage.locator('[data-retro-category="well"] [data-private-placeholder]').nth(4).waitFor({ timeout: 20000 });
  await observerPage.locator('[data-retro-category="didnt"] [data-private-placeholder]').nth(4).waitFor({ timeout: 20000 });
  room = await reveal('well');
  assert.deepEqual(new Set(room.state.notes.map(note => note.text)), new Set(positives));
  assert.equal(room.state.notes.some(note => note.text === 'Unsubmitted private draft'), false, 'Column reveal excludes unsubmitted autosaves');
  assert.equal(room.state.journey.activity.well, 0);
  assert.equal(room.state.journey.activity.didnt, 5);
  assert.equal(JSON.stringify(await get(observer)).includes(challenge), false, 'The other column remains private');
  await observerPage.locator(`[data-note-id="${room.state.notes[0].id}"]`).waitFor({ timeout: 5000 });
  await save('positive-later', 'well', 'another positive after first reveal');
  assert.equal((await get(observer)).state.journey.activity.well, 1);
  room = await reveal('didnt');
  for (const secret of challenges) assert.equal(room.state.notes.filter(note => note.text === secret).length, 1, 'Challenge reveals exactly once');
  assert.equal(room.state.notes.some(note => note.text === 'another positive after first reveal'), false);
  room = await reveal('well');
  assert.equal(room.state.notes.some(note => note.text === 'another positive after first reveal'), true);
  await command(facilitator, { type: 'theme.set', themeId: 'studio' });
  assert.equal((await get(observer)).state.themeId, 'studio');
  await observerPage.reload({ waitUntil: 'domcontentloaded' });
  assert.equal((await get(observer)).state.notes.length, 11);
  assert.ok(observedRevision > 0, 'Separate browser received or reconciled shared revisions');
  console.log('PASS: private text remains author-only; activity shares counts only; admin reveals columns independently; later rounds, theme persistence, and cross-browser reconciliation work.');
} finally {
  if (created) await contexts[0].request.delete(`${base}/api/boards/${slug}`);
  await browser.close();
}
