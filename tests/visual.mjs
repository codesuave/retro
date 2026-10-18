import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const output = process.env.RETRO_VISUAL_OUTPUT ?? "/tmp/retro-visual";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(process.env.RETRO_VISUAL_URL ?? "http://127.0.0.1:3011", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in", exact: true }).first().waitFor();
  await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });
  assert.equal(await page.locator("body").evaluate(el => getComputedStyle(el).fontFamily.includes("-apple-system")), true);
  const createAccount = page.getByRole("button", { name: "Create account", exact: true }).first();
  await createAccount.click();
  assert.equal(await createAccount.getAttribute("aria-pressed"), "true");
  assert.equal(await page.getByRole("textbox", { name: "Full name", exact: true }).count(), 1);
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.matches(":focus-visible")), true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${output}/mobile.png`, fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const animations = await page.locator("body").evaluate(el => el.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length);
  assert.equal(animations, 0);
  assert.deepEqual(errors, []);
  const report = { result: "PASS", checks: ["desktop and mobile login", "account mode toggle", "accessible input", "keyboard focus", "no horizontal overflow", "reduced-motion stops animations", "no browser errors"], screenshots: [`${output}/desktop.png`, `${output}/mobile.png`] };
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
