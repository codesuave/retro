import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { expect } from 'playwright/test';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const base = process.env.RETRO_TEST_URL ?? 'http://127.0.0.1:3011';
const engines = { chromium, firefox, webkit };
const selected = (process.env.RETRO_TEST_BROWSERS ?? 'chromium').split(',');
const parse = async response => {
  // Never include response bodies: draft responses can contain private text.
  assert.ok(response.ok(), `Request failed with HTTP ${response.status()}`);
  return response.json();
};
const wait = { timeout: 20000 };
const syncWait = { timeout: 5000 };

for (const name of selected) {
  assert.ok(engines[name], `Unknown browser ${name}`);
  const browser = await engines[name].launch({ headless: true });
  const contexts = [];
  const slug = `privacy-ui-${name}-${Date.now()}`;
  let created = false;
  const requestDiagnostics = [];
  try {
    for (const email of ['demo@retro.local', 'user01@retro.local', 'user02@retro.local']) {
      const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
      contexts.push(context);
      await context.addInitScript(() => { window.__retroTestConnectivity = []; for (const name of ['online', 'offline']) window.addEventListener(name, () => window.__retroTestConnectivity.push(name)); });
      await parse(await context.request.post(`${base}/api/auth/login`, { data: { email, password: 'RetroLocal123!' } }));
    }
    await parse(await contexts[0].request.post(`${base}/api/boards`, { data: { slug, title: `Privacy UI ${name}` } }));
    created = true;
    const initial = await parse(await contexts[0].request.get(`${base}/api/boards/${slug}/realtime`));
    await parse(await contexts[0].request.post(`${base}/api/boards/${slug}/commands`, { data: { epoch: initial.epoch, commandId: randomUUID(), command: { type: 'theme.set', themeId: 'voyage' } } }));
    const [facilitator, participant, observer] = await Promise.all(contexts.map(context => context.newPage()));
    const get = async (context = contexts[0]) => parse(await context.request.get(`${base}/api/boards/${slug}/realtime`));
    const errors = [];
    for (const [index, page] of [facilitator, participant, observer].entries()) {
      page.on('pageerror', error => errors.push(error.name));
      page.on('response', response => { if (response.url().endsWith('/drafts')) requestDiagnostics.push({ browser: index, method: response.request().method(), status: response.status() }); });
      page.on('requestfailed', request => { if (request.url().endsWith('/drafts')) requestDiagnostics.push({ browser: index, method: request.method(), failed: request.failure()?.errorText }); });
    }
    await Promise.all([facilitator, participant, observer].map(page => page.goto(`${base}/board/${slug}`, { waitUntil: 'domcontentloaded' })));
    for (const page of [facilitator, participant, observer]) await expect(page.locator('[data-connection-status="live"]')).toBeVisible(wait);
    const category = (page, kind) => page.locator(`[data-retro-category="${kind}"]`);
    const draft = kind => category(participant, kind).locator('[data-private-draft]').last();
    const status = kind => draft(kind).getByRole('status');
    const revealWell = facilitator.getByRole('switch', { name: /Reveal what went well/ });
    const revealDidnt = facilitator.getByRole('switch', { name: /Reveal what needs improvement/ });
    await expect(participant.getByRole('button', { name: 'Add another card', exact: true })).toHaveCount(0);
    await expect(revealWell).toHaveAttribute('aria-checked', 'false');
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'false');
    await expect(revealWell).toBeEnabled();
    for (const page of [participant, observer]) await expect(page.getByRole('switch', { name: /Reveal what/ })).toHaveCount(0);
    await expect(status('well')).not.toContainText('Saving');
    // Empty columns can be opened and closed; revealing needs no minimum cards.
    await revealDidnt.click();
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'true', wait);
    await expect(category(observer, 'didnt').locator('[data-column-sharing="public"]')).toBeVisible(syncWait);
    await revealDidnt.click();
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'false', wait);
    await expect(category(observer, 'didnt').locator('[data-column-sharing="private"]')).toBeVisible(syncWait);

    // A failed autosave must settle, keep text and offer an explicit retry.
    const draftUrl = `**/api/boards/${slug}/drafts`;
    let failNextSave = true;
    const failOnce = async route => {
      if (route.request().method() === 'POST' && failNextSave) {
        failNextSave = false;
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary save failure' }) });
      }
      return route.continue();
    };
    await participant.route(draftUrl, failOnce);
    const positives = Array.from({ length: 5 }, (_, index) => `Private positive ${index + 1} ${slug}`);
    const challenges = Array.from({ length: 5 }, (_, index) => `Private challenge ${index + 1} ${slug}`);
    const synchronizationMs = [];
    await draft('well').getByRole('textbox').fill(positives[0]);
    await expect(status('well')).toContainText(/Couldn.t save/, wait);
    await expect(draft('well').getByRole('textbox')).toHaveValue(positives[0]);
    await draft('well').getByRole('button', { name: 'Retry save', exact: true }).click();
    await expect(status('well')).toContainText('Saved privately', wait);
    await participant.unroute(draftUrl, failOnce);
    for (const page of [facilitator, observer]) await expect(category(page, 'well').locator('[data-private-placeholder]')).toHaveCount(0);

    // Offline edits stay local; reconnect saves the latest text without submitting.
    await contexts[1].setOffline(true);
    await draft('well').getByRole('textbox').fill(`${positives[0]} offline edit`);
    await expect(status('well')).toContainText('Offline', wait);
    await expect(draft('well').getByRole('textbox')).toHaveValue(`${positives[0]} offline edit`);
    await contexts[1].setOffline(false);
    await expect(status('well')).toContainText('Saved privately', wait);
    await draft('well').getByRole('textbox').fill(positives[0]);

    for (const [kind, values, cta] of [['well', positives, 'Capture tailwind'], ['didnt', challenges, 'Name headwind']]) {
      for (let index = 0; index < values.length; index++) {
        if (index) await expect(draft(kind).getByRole('textbox')).toHaveValue('', wait);
        const activeId = await draft(kind).getAttribute('data-private-draft');
        const activeDraft = category(participant, kind).locator(`[data-private-draft="${activeId}"]`);
        if (kind === 'well' && index === 0) {
          await draft(kind).getByRole('group', { name: /Tone for/ }).getByRole('button', { name: 'Bold', exact: true }).click();
        }
        // Submit immediately after typing: the queued autosave must not lose the latest edit.
        await draft(kind).getByRole('textbox').fill(`${values[index]} earlier edit`);
        await draft(kind).getByRole('textbox').fill(values[index]);
        const started = performance.now();
        if (kind === 'well' && index === 0) {
          // Two clicks in the same event turn exercise the submitting guard.
          await draft(kind).getByRole('button', { name: cta, exact: true }).evaluate(button => { button.click(); button.click(); });
        } else await draft(kind).getByRole('button', { name: cta, exact: true }).click();
        await expect(activeDraft.getByRole('status')).toContainText(/Submitted.*waiting for reveal/, wait);
        await expect(draft(kind).getByRole('textbox')).toHaveValue('', wait);
        for (const page of [facilitator, observer]) {
          await expect(category(page, kind).locator('[data-private-placeholder]')).toHaveCount(index + 1, syncWait);
        }
        await expect(category(participant, kind).locator('[data-private-placeholder]')).toHaveCount(0, syncWait);
        synchronizationMs.push(Math.round(performance.now() - started));
      }
    }
    await expect(revealWell).toBeEnabled();
    await expect(revealDidnt).toBeEnabled();
    for (const context of [contexts[0], contexts[2]]) {
      const shared = JSON.stringify(await get(context));
      for (const secret of [...positives, ...challenges]) assert.equal(shared.includes(secret), false, 'Unrevealed content is absent from participant-facing snapshot');
      assert.equal((await parse(await context.request.get(`${base}/api/boards/${slug}/drafts`))).drafts.length, 0, 'Other users and facilitator cannot retrieve author drafts');
    }
    for (const page of [facilitator, observer]) {
      const html = await page.content();
      for (const secret of [...positives, ...challenges]) assert.equal(html.includes(secret), false, 'Unrevealed content is absent from observer DOM');
    }
    await mkdir('.audit/collaboration', { recursive: true });
    await observer.screenshot({ path: `.audit/collaboration/private-cards-${name}-desktop.png`, fullPage: true });
    await observer.setViewportSize({ width: 390, height: 844 });
    await observer.screenshot({ path: `.audit/collaboration/private-cards-${name}-mobile.png`, fullPage: true });
    await observer.setViewportSize({ width: 1440, height: 1000 });
    await participant.reload({ waitUntil: 'domcontentloaded' });
    for (const [kind, values] of [['well', positives], ['didnt', challenges]]) {
      await expect(category(participant, kind).locator('[data-private-draft]')).toHaveCount(6, wait);
      assert.deepEqual(await category(participant, kind).getByRole('textbox').evaluateAll(nodes => nodes.map(node => node.value)), [...values, '']);
      await expect(category(participant, kind).getByRole('status').filter({ hasText: /Submitted.*waiting for reveal/ })).toHaveCount(5, wait);
    }

    await category(participant, 'well').screenshot({ path: `.audit/collaboration/own-card-boundaries-${name}.png` });
    const authorTab = await contexts[1].newPage();
    await authorTab.goto(`${base}/board/${slug}`, { waitUntil: 'domcontentloaded' });
    await expect(category(authorTab, 'well').locator('[data-private-draft]')).toHaveCount(6, wait);

    // Submitted-card deletion: cancel is safe, failures retain content, retries sync.
    const lastSubmitted = category(participant, 'well').locator('[data-private-draft]').nth(4);
    await lastSubmitted.getByRole('button', { name: 'Delete card', exact: true }).click();
    await lastSubmitted.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(category(observer, 'well').locator('[data-private-placeholder]')).toHaveCount(5, syncWait);
    let failDelete = true;
    const failDeleteOnce = async route => {
      if (route.request().method() === 'DELETE' && failDelete) {
        failDelete = false;
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary deletion failure' }) });
      }
      return route.continue();
    };
    await participant.route(draftUrl, failDeleteOnce);
    await lastSubmitted.getByRole('button', { name: 'Delete card', exact: true }).click();
    await lastSubmitted.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(lastSubmitted.getByRole('status')).toContainText('Couldn’t delete', wait);
    await expect(lastSubmitted.getByRole('textbox')).toHaveValue(positives[4]);
    await lastSubmitted.getByRole('button', { name: 'Delete card', exact: true }).click();
    await lastSubmitted.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(category(participant, 'well').locator('[data-private-draft]')).toHaveCount(5, wait);
    for (const page of [facilitator, observer]) await expect(category(page, 'well').locator('[data-private-placeholder]')).toHaveCount(4, syncWait);
    await expect(category(authorTab, 'well').locator('[data-private-draft]')).toHaveCount(5, syncWait);
    await authorTab.close();
    await participant.unroute(draftUrl, failDeleteOnce);
    await participant.reload({ waitUntil: 'domcontentloaded' });
    await expect(category(participant, 'well').locator('[data-private-draft]')).toHaveCount(5, wait);
    assert.equal((await parse(await contexts[1].request.get(`${base}/api/boards/${slug}/drafts`))).drafts.some(d => d.text === positives[4]), false);
    await draft('well').getByRole('textbox').fill(positives[4]);
    await draft('well').getByRole('button', { name: 'Capture tailwind', exact: true }).click();
    for (const page of [facilitator, observer]) await expect(category(page, 'well').locator('[data-private-placeholder]')).toHaveCount(5, syncWait);
    await expect(category(participant, 'well').locator('[data-private-placeholder]')).toHaveCount(0);
    await revealWell.click();
    for (const page of [facilitator, participant, observer]) {
      await expect(category(page, 'well').locator('[data-note-id]')).toHaveCount(5, wait);
      for (const value of positives) await expect(category(page, 'well').locator('[data-note-id]').filter({ hasText: value })).toHaveCount(1);
      await expect(category(page, 'well').locator('[data-private-placeholder]')).toHaveCount(0, wait);
      await expect(category(page, 'didnt').locator('[data-private-placeholder]')).toHaveCount(page === participant ? 0 : 5, wait);
    }
    await expect(category(participant, 'well').locator('[data-private-draft]')).toHaveCount(1, wait);
    assert.equal((await get()).state.notes.find(note => note.text === positives[0]).energy, 'high', 'Bold tone persists through reveal');
    for (const secret of challenges) assert.equal(JSON.stringify(await get(contexts[2])).includes(secret), false, 'Challenge section stays private during positive reveal');
    await revealDidnt.click();
    for (const page of [facilitator, participant, observer]) {
      await expect(category(page, 'didnt').locator('[data-note-id]')).toHaveCount(5, wait);
      for (const value of challenges) await expect(category(page, 'didnt').locator('[data-note-id]').filter({ hasText: value })).toHaveCount(1);
      await expect(page.locator('[data-private-placeholder]')).toHaveCount(0, wait);
    }
    await expect(category(participant, 'well').locator('[data-private-draft]')).toHaveCount(1, wait);
    assert.equal((await get()).state.notes.length, 10, 'Rapid and duplicate submissions create exactly ten public cards');
    await observer.reload({ waitUntil: 'domcontentloaded' });
    await expect(observer.locator('[data-note-id]')).toHaveCount(10, wait);
    await category(observer, 'well').screenshot({ path: `.audit/collaboration/revealed-card-boundaries-${name}.png` });
    await expect(revealWell).toHaveAttribute('aria-checked', 'true', wait);
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'true', wait);
    // Each open column shares newly submitted cards, but never unfinished autosaves.
    for (const [kind, cta] of [['well', 'Capture tailwind'], ['didnt', 'Name headwind']]) {
      const text = `New public ${kind} ${slug}`;
      await draft(kind).getByRole('textbox').fill(text);
      await expect(status(kind)).toContainText('Saved privately', wait);
      assert.equal(JSON.stringify(await get(contexts[2])).includes(text), false, 'Open columns still keep unfinished writing private');
      await draft(kind).getByRole('button', { name: cta, exact: true }).click();
      for (const page of [facilitator, participant, observer]) {
        await expect(category(page, kind).locator('[data-note-id]')).toHaveCount(6, syncWait);
        await expect(category(page, kind).locator('[data-note-id]').filter({ hasText: text })).toHaveCount(1, syncWait);
        await expect(category(page, kind).locator('[data-private-placeholder]')).toHaveCount(0);
      }
      await expect(category(participant, kind).locator('[data-private-draft]')).toHaveCount(1, wait);
      await expect(draft(kind).getByRole('textbox')).toHaveValue('', wait);
    }
    await facilitator.reload({ waitUntil: 'domcontentloaded' });
    await expect(revealWell).toHaveAttribute('aria-checked', 'true', wait);
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'true', wait);
    await expect(facilitator.locator('[data-connection-status="live"]')).toBeVisible(wait);
    await expect(category(facilitator, 'well').getByRole('textbox')).toBeVisible(wait);
    await facilitator.screenshot({ path: `.audit/collaboration/reveal-switches-on-${name}.png`, fullPage: true });
    // Space activates the accessible switch; off applies only to future submissions.
    await facilitator.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(revealWell).toBeEnabled(wait);
    await revealWell.focus();
    await revealWell.press('Space');
    await expect(revealWell).toHaveAttribute('aria-checked', 'false', wait);
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'true', wait);
    for (const page of [facilitator, participant, observer]) await expect(category(page, 'well').locator('[data-note-id]')).toHaveCount(6, wait);
    const privateAgain = `Private after switch off ${slug}`;
    await draft('well').getByRole('textbox').fill(privateAgain);
    await draft('well').getByRole('button', { name: 'Capture tailwind', exact: true }).click();
    await expect(category(observer, 'well').locator('[data-private-placeholder]')).toHaveCount(1, syncWait);
    assert.equal(JSON.stringify(await get(contexts[2])).includes(privateAgain), false, 'Turning off makes future cards private');
    await expect(category(observer, 'well').locator('[data-note-id]')).toHaveCount(6, wait);
    await facilitator.reload({ waitUntil: 'domcontentloaded' });
    await expect(revealWell).toHaveAttribute('aria-checked', 'false', wait);
    await expect(revealDidnt).toHaveAttribute('aria-checked', 'true', wait);
    assert.deepEqual(errors, [], 'No browser runtime errors');
    console.log(`PASS ${name}: ten submitted private cards synchronize as blurred placeholders; retries/offline recovery settle; confirmed deletions persist and synchronize; refresh restores author submissions; independent admin reveal switches persist and share future submissions without exposing unfinished drafts.`);
    console.log(`Submission-to-observer UI latency in ms (dev server, three contexts): ${synchronizationMs.join(', ')}; max ${Math.max(...synchronizationMs)}.`);
  } catch (error) {
    console.error('Content-free draft request diagnostics:', JSON.stringify(requestDiagnostics.slice(-30)));
    if (contexts[1]?.pages()[0]) console.error('Connectivity:', JSON.stringify(await contexts[1].pages()[0].evaluate(() => ({ online: navigator.onLine, events: window.__retroTestConnectivity })).catch(() => null)));
    throw error;
  } finally {
    if (created) await parse(await contexts[0].request.delete(`${base}/api/boards/${slug}`));
    await browser.close();
  }
}
