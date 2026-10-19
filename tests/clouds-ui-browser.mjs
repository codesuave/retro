import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';

const base = process.env.RETRO_TEST_URL ?? 'http://127.0.0.1:3011';
assert.equal(new URL(base).hostname, '127.0.0.1', 'Use only the local preview');
const browser = await chromium.launch({ headless: true, args: ['--enable-webgl', '--use-gl=angle', '--use-angle=metal'] });
const contexts = [];
const errors = [];
const report = { base, renderer: 'Chromium ANGLE Metal requested', inputSamples: [], checked: [] };
const wait = { timeout: 30000 };
const host = page => page.locator('[data-clouds-state]');
const running = page => expect(host(page)).toHaveAttribute('data-clouds-state', 'running', wait);
const frames = page => host(page).getAttribute('data-clouds-frames').then(Number);
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, reducedMotion: 'no-preference', ...options });
  contexts.push(context);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await expect(host(page)).toHaveAttribute('data-clouds-state', /running|static|paused/, wait);
  await page.getByRole('group', { name: 'Account access' }).getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible(wait);
  return { context, page };
}
try {
  await mkdir('.audit/clouds', { recursive: true });
  const { page } = await open();
  await running(page);
  const canvas = page.locator('canvas.vanta-canvas');
  await expect(canvas).toHaveCount(1);
  report.renderer = await canvas.evaluate(element => {
    const gl = element.getContext('webgl2');
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : 'Renderer unavailable';
  });
  const size = await canvas.evaluate(element => ({ width: element.width, height: element.height, cssWidth: element.clientWidth, cssHeight: element.clientHeight }));
  assert.ok(size.width < size.cssWidth && size.height < size.cssHeight, 'Clouds render below display resolution');
  const start = await frames(page);
  await expect.poll(() => frames(page), wait).toBeGreaterThan(start);
  await page.screenshot({ path: '.audit/clouds/login-desktop.png', fullPage: true });
  report.checked.push('Real Vanta canvas advances at reduced rendering resolution');

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(host(page)).toHaveAttribute('data-clouds-state', 'paused', wait);
  const pausedFrames = await frames(page);
  await page.waitForTimeout(250);
  assert.equal(await frames(page), pausedFrames, 'Hidden-document signal stops cloud rendering');
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await running(page);
  report.checked.push('Visibility lifecycle signal stops rendering and resumes');

  const email = page.getByRole('textbox', { name: 'Email', exact: true }).first();
  const before = await email.boundingBox();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(canvas).toHaveCount(0, wait);
  assert.deepEqual(await email.boundingBox(), before, 'Disabling animation preserves login layout');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await running(page);
  report.checked.push('Reduced-motion changes remove and restore the effect without layout shift');

  for (let round = 0; round < 5; round++) {
    for (const enabled of [false, true]) {
      await page.emulateMedia({ reducedMotion: enabled ? 'no-preference' : 'reduce' });
      if (enabled) await running(page);
      else await expect(canvas).toHaveCount(0, wait);
      await email.evaluate(element => { element.oninput = null; });
      await email.fill('');
      await email.evaluate(element => {
        window.__cloudInputLatencies = [];
        element.oninput = () => {
          const start = performance.now();
          requestAnimationFrame(() => window.__cloudInputLatencies.push(performance.now() - start));
        };
      });
      const renderedBefore = enabled ? await frames(page) : 0;
      await email.pressSequentially('clouds-check@example.test', { delay: 25 });
      await expect(email).toHaveValue('clouds-check@example.test');
      await expect.poll(() => page.evaluate(() => window.__cloudInputLatencies.length), wait).toBe(25);
      const latencies = await page.evaluate(() => window.__cloudInputLatencies);
      report.inputSamples.push({ round, enabled, latenciesMs: latencies, cloudFrames: enabled ? await frames(page) - renderedBefore : 0 });
      if (enabled) assert.ok(report.inputSamples.at(-1).cloudFrames > 0, 'Cloud work ran during typing');
    }
  }

  await page.getByRole('textbox', { name: 'Email', exact: true }).first().fill('demo@retro.local');
  await page.getByLabel('Password', { exact: true }).first().fill('RetroLocal123!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Workspace', exact: true })).toBeVisible(wait);
  await expect(page.getByRole('heading', { name: 'Previous retros', exact: true })).toBeVisible();
  await running(page);
  await expect(canvas).toHaveCount(1);
  await page.getByRole('textbox', { name: 'New retro name', exact: true }).fill('Clouds do not intercept typing');
  await expect(page.getByRole('textbox', { name: 'New retro name', exact: true })).toHaveValue('Clouds do not intercept typing');
  await page.screenshot({ path: '.audit/clouds/dashboard-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), wait).toBe(true);
  await page.screenshot({ path: '.audit/clouds/dashboard-mobile.png', fullPage: true });
  report.checked.push('Real sign-in retains one background on teams and previous retros', 'Dashboard typing and mobile layout');

  await page.goto(`${base}/board/local-demo`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-retro-category]')).toHaveCount(3, wait);
  await expect(host(page)).toHaveCount(0);
  await expect(page.locator('canvas.vanta-canvas')).toHaveCount(0);
  await expect(page.locator('.theme-atmosphere')).toHaveCount(1);
  report.checked.push('Retro room retains its original theme and no Clouds component');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await running(page);
  await expect(page.locator('canvas.vanta-canvas')).toHaveCount(1);
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas.vanta-canvas');
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.locator('canvas.vanta-canvas')).toHaveCount(0, wait);
  await expect(page.getByRole('textbox', { name: 'New retro name', exact: true })).toBeVisible();
  report.checked.push('Context loss falls back to static with dashboard usable');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await running(page);
  await page.evaluate(() => new Promise(resolve => {
    const stall = setInterval(() => {
      const until = performance.now() + 85;
      while (performance.now() < until) {}
    }, 100);
    setTimeout(() => { clearInterval(stall); resolve(); }, 6500);
  }));
  await expect(host(page)).toHaveAttribute('data-clouds-state', 'static', wait);
  await expect(page.locator('canvas.vanta-canvas')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'New retro name', exact: true }).fill('Responsive after fallback');
  report.checked.push('Sustained synthetic main-thread pressure disables clouds and releases the canvas');

  const reduced = await open({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await reduced.page.waitForTimeout(1500);
  await expect(reduced.page.locator('canvas')).toHaveCount(0);
  await reduced.page.getByRole('textbox', { name: 'Email', exact: true }).first().fill('reduced@example.test');
  await reduced.page.screenshot({ path: '.audit/clouds/login-mobile-reduced.png', fullPage: true });
  report.checked.push('Mobile reduced-motion starts with no WebGL canvas');

  assert.deepEqual(errors, [], 'No browser runtime errors');
  report.browserErrors = errors;
  await writeFile('.audit/clouds/browser-verification.json', JSON.stringify(report, null, 2));
  console.log('Passed Clouds checks for login, dashboard, mobile, reduced motion, navigation cleanup, and unchanged retro room.');
} catch (error) {
  await contexts[0]?.pages()[0]?.screenshot({ path: '.audit/clouds/failure.png', fullPage: true });
  console.error('Browser runtime errors:', errors);
  throw error;
} finally {
  await Promise.all(contexts.map(context => context.close()));
  await browser.close();
}
