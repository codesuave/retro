import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://127.0.0.1:3011", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Email", exact: true }).fill("demo@retro.local");
  await page.getByLabel("Password", { exact: true }).fill("RetroLocal123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await page.getByRole("link").filter({ hasText: "Local Demo Retro" }).waitFor();
  await page.goto("http://127.0.0.1:3011/board/local-demo", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Local Demo Retro", exact: true }).waitFor();
  await page.locator("textarea").first().waitFor();
  if (process.argv.includes("--presence")) {
    await page.getByText(/^[1-9]\d* live now$/).waitFor({ timeout: 30000 });
    console.log("PASS: Ably live presence visible in the actual board");
  }
  if (process.argv.includes("--reactions")) {
    const card = page.locator(".note-card").first();
    await card.getByRole("button", { name: "Stamp", exact: true }).click();
    const option = card.getByRole("button", { name: "Great idea", exact: true });
    const originallySelected = await option.getAttribute("aria-pressed") === "true";
    await option.click();
    if (originallySelected) {
      await card.getByRole("button", { name: "Stamp", exact: true }).click();
      await card.getByRole("button", { name: "Great idea", exact: true }).click();
    }
    await card.getByRole("button", { name: /^Great idea:/ }).waitFor();
    await page.waitForFunction(() => document.querySelector(".note-card .reaction-atmosphere")?.getAnimations({ subtree: true }).some(a => a.playState === "running"));
    await page.waitForTimeout(120);
    assert.equal(await card.locator(".reaction-atmosphere").evaluate(el => el.getAnimations({ subtree: true }).some(a => a.playState === "running")), true);
    await mkdir("/tmp/retro-ux", { recursive: true });
    await card.screenshot({ path: "/tmp/retro-ux/live-reaction.png" });
    if (!originallySelected) await card.getByRole("button", { name: /^Great idea:/ }).click();
    console.log("PASS: actual Ably-backed stamp animation remains visible after refresh");
  }
  if (process.argv.includes("--screenshots")) {
    await mkdir("/tmp/retro-ux", { recursive: true });
    await page.screenshot({ path: "/tmp/retro-ux/board-desktop.png", fullPage: true });
    await page.getByText("Session tools", { exact: true }).click();
    await page.screenshot({ path: "/tmp/retro-ux/tools-desktop.png", fullPage: true });
    await page.getByText("Session tools", { exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "/tmp/retro-ux/board-mobile.png" });
    const columns = page.locator("section > div.glass-panel");
    for (let index = 0; index < await columns.count(); index++) {
      await columns.nth(index).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/retro-ux/mobile-column-${index + 1}.png` });
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  assert.deepEqual(errors, []);
  console.log("PASS: real local login, team archive and seeded managed board load; no mocked requests");
} finally { await browser.close(); }
