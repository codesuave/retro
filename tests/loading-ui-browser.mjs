import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { mkdir } from 'node:fs/promises';

const base = process.env.RETRO_TEST_URL ?? 'http://127.0.0.1:3011';
const browser = await chromium.launch({ headless: true });
const parse = async response => {
  assert.ok(response.ok(), `Request failed with HTTP ${response.status()}`);
  return response.json();
};
try {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ reducedMotion, viewport: { width: 1280, height: 900 } });
    const slug = `loading-ui-${reducedMotion}-${Date.now()}`;
    let created = false;
    let releaseSave;
    let releaseNavigation;
    try {
      await parse(await context.request.post(`${base}/api/auth/login`, { data: { email: 'demo@retro.local', password: 'RetroLocal123!' } }));
      const page = await context.newPage();
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('button', { name: 'Create board', exact: true })).toBeVisible({ timeout: 20000 });
      await page.getByRole('textbox', { name: 'New retro name', exact: true }).fill(slug);
      const heldSave = new Promise(resolve => { releaseSave = resolve; });
      let createRequests = 0;
      const failCreation = async route => {
        if (route.request().method() !== 'POST') return route.continue();
        createRequests++;
        await heldSave;
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary creation failure' }) });
      };
      await page.route('**/api/boards', failCreation);
      await page.getByRole('button', { name: 'Create board', exact: true }).evaluate(button => { button.click(); button.click(); });
      const loadingButton = page.getByRole('button', { name: /Creating board/ });
      await expect(loadingButton).toBeDisabled();
      await expect(loadingButton).toHaveAttribute('aria-busy', 'true');
      const illustration = loadingButton.locator('[data-animation-ready="true"]');
      await expect(illustration).toBeVisible({ timeout: 20000 });
      await expect(illustration.locator('svg')).toHaveCount(1);
      const firstFrame = await illustration.innerHTML();
      if (reducedMotion === 'reduce') {
        await page.waitForTimeout(250);
        assert.equal(await illustration.innerHTML(), firstFrame, 'Reduced-motion loading illustration stays still');
      } else {
        await expect.poll(() => illustration.innerHTML(), { timeout: 5000 }).not.toBe(firstFrame);
      }
      assert.equal(createRequests, 1, 'Double click creates only one request');
      await mkdir('.audit/collaboration', { recursive: true });
      await page.screenshot({ path: `.audit/collaboration/loading-${reducedMotion}.png`, fullPage: true });
      releaseSave();
      await expect(page.getByRole('alert').filter({ hasText: 'Temporary creation failure' })).toBeVisible();
      await expect(page.locator('[data-loading-animation]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Create board', exact: true })).toBeEnabled();
      await page.unroute('**/api/boards', failCreation);

      // Hold navigation to verify that joining also has honest pending feedback.
      await parse(await context.request.post(`${base}/api/boards`, { data: { slug, title: 'Loading UI check' } }));
      created = true;
      const heldNavigation = new Promise(resolve => { releaseNavigation = resolve; });
      const holdBoard = async route => { await heldNavigation; return route.continue(); };
      await page.route(`**/board/${slug}*`, holdBoard);
      await page.getByRole('textbox', { name: 'Board code', exact: true }).fill(slug);
      await page.getByRole('button', { name: 'Join', exact: true }).click();
      await expect(page.getByRole('button', { name: /Joining/ })).toBeDisabled();
      await expect(page.getByRole('status').filter({ hasText: 'Joining…' })).toBeVisible();
      releaseNavigation();
      await expect(page).toHaveURL(`${base}/board/${slug}`, { timeout: 20000 });
      await expect(page.locator('[data-connection-status="live"]')).toBeVisible({ timeout: 20000 });
      await expect(page.locator('[data-loading-animation]')).toHaveCount(0);
      console.log(`PASS ${reducedMotion}: supplied loader renders during creation/joining, duplicate create guarded, failed creation recovers, motion preference respected.`);
    } finally {
      releaseSave?.();
      releaseNavigation?.();
      if (created) await parse(await context.request.delete(`${base}/api/boards/${slug}`));
      await context.close();
    }
  }
} finally {
  await browser.close();
}
