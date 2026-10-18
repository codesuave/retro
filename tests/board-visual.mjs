import assert from "node:assert/strict";
import { mkdir, writeFile, unlink, rmdir } from "node:fs/promises";
import { chromium } from "playwright";

const fixtureDirectory = new URL("../app/retro-visual-fixture/", import.meta.url);
await mkdir(fixtureDirectory);
const state = {
  title: "Team reflection", themeId: "garden", settings: { sortByVotes: false },
  access: { authorId: "visual-owner", admins: [] }, crew: {},
  timer: { running: false, remainingMs: 600000, durationMs: 600000, lastTickAt: null, musicOn: false, ownerId: null, ownerConnectionId: null },
  notes: [{ id: "visual-note", category: "well", text: "We shipped together", authorId: "visual-owner", author: "Alex", avatar: "🌿", color: "#FCA54C", createdAt: 1000, energy: "mid", voters: [], reactions: {} }]
};
state.notes.push({ ...state.notes[0], id: "visual-improve", category: "didnt", text: "Our handoffs need work", reactions: {} });
const bootstrap = { mode: "managed", provider: "ably", epoch: 1, revision: 0, state, serverTime: Date.now(), roomId: "retro-v2:visual:1", channel: "retro-v2:visual:1", maxParticipants: 50 };
let browser;
try {
  await writeFile(new URL("page.tsx", fixtureDirectory), `import RetroBoard from "@/components/RetroBoard";\nexport default function Fixture() { return <RetroBoard slug="visual" boardTitle="Team reflection" initialSnapshot={null} initialRoom={${JSON.stringify(bootstrap)}} sessionUser={{id:"visual-owner",name:"Alex",email:"alex@example.test",groups:[],activeGroup:null}} />; }\n`, { flag: "wx" });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/ably-auth", route => route.fulfill({ status: 403, json: { error: "Visual fixture: realtime offline" } }));
  await page.route("**/api/boards/visual/realtime", route => route.fulfill({ json: { ...bootstrap, serverTime: Date.now() } }));
  await page.route("**/api/boards/visual/commands", async route => {
    const { command } = route.request().postDataJSON();
    if (command.type === "note.vote") state.notes[0].voters = command.enabled ? ["visual-owner"] : [];
    if (command.type === "crew.set") state.crew["visual-owner"] = command.profile;
    if (command.type === "note.text") state.notes[0].text = command.text;
    if (command.type === "note.reaction") {
      const note = state.notes.find(item => item.id === command.noteId);
      note.reactions[command.sticker] = command.enabled ? ["visual-owner"] : [];
    }
    bootstrap.revision++;
    await route.fulfill({ json: { ...bootstrap, serverTime: Date.now() } });
  });
  const hydrated = page.waitForResponse(response => response.url().endsWith("/api/boards/visual/commands"));
  await page.goto(`${process.env.RETRO_VISUAL_URL ?? "http://127.0.0.1:3011"}/retro-visual-fixture`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await hydrated;
  await page.getByText("We shipped together", { exact: true }).waitFor();
  await page.getByRole("button", { name: /^Vote\s/ }).first().click();
  await page.getByRole("button", { name: /^Voted/ }).waitFor();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const noteEditor = page.getByRole("textbox", { name: "Edit note", exact: true });
  await noteEditor.fill("A polished shared retro");
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await page.getByText("A polished shared retro", { exact: true }).waitFor();
  const positiveCard = page.locator(".note-card").filter({ hasText: "A polished shared retro" });
  const negativeCard = page.locator(".note-card").filter({ hasText: "Our handoffs need work" });
  await positiveCard.getByRole("button", { name: "Stamp", exact: true }).click();
  await mkdir("/tmp/retro-visual", { recursive: true });
  await positiveCard.screenshot({ path: "/tmp/retro-visual/stamp-palette.png" });
  await positiveCard.getByRole("button", { name: "Love it", exact: true }).click();
  await positiveCard.getByRole("button", { name: /Love it: 1/ }).waitFor();
  await page.waitForFunction(() => document.querySelector('.reaction-atmosphere[data-tone="positive"]')?.getAnimations({ subtree: true }).length > 0);
  const refreshed = page.waitForResponse(response => response.url().endsWith("/api/boards/visual/realtime"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refreshed;
  assert.equal(await positiveCard.locator(".reaction-atmosphere").evaluate(el => el.getAnimations({ subtree: true }).some(a => a.playState === "running")), true);
  await positiveCard.screenshot({ path: "/tmp/retro-visual/stamped-card.png" });
  await positiveCard.getByRole("button", { name: /Love it: 1/ }).click();
  await positiveCard.getByRole("button", { name: /Love it: 1/ }).waitFor({ state: "hidden" });
  assert.equal(await positiveCard.locator(".reaction-atmosphere").evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await negativeCard.getByRole("button", { name: "Add reaction", exact: true }).click();
  await negativeCard.getByRole("button", { name: "Concerned", exact: true }).click();
  await page.locator('.reaction-atmosphere[data-tone="negative"]').waitFor({ state: "attached" });
  await page.waitForFunction(() => document.querySelector('.reaction-atmosphere[data-tone="negative"]')?.getAnimations({ subtree: true }).length > 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector('.reaction-atmosphere[data-tone="negative"]')?.getAnimations({ subtree: true }).filter(a => a.playState === "running").length === 0);
  assert.equal(await negativeCard.locator(".reaction-atmosphere").evaluate(el => el.getAnimations({ subtree: true }).filter(a => a.playState === "running").length), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  state.notes[0].reactions["✨"] = ["remote-teammate"];
  bootstrap.revision++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await positiveCard.getByRole("button", { name: "Sparkling: 1", exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.reaction-atmosphere[data-tone="positive"]')?.getAnimations({ subtree: true }).length > 0);
  assert.equal(await page.locator(".session-tools").getAttribute("open"), null);
  await page.getByText("Session tools", { exact: true }).click();
  assert.notEqual(await page.locator(".session-tools").getAttribute("open"), null);
  const themeButton = page.locator('button[aria-controls="retro-theme-options"]');
  await themeButton.click();
  await page.getByRole("listbox", { name: "Choose theme" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await themeButton.evaluate(el => el === document.activeElement), true);
  await page.getByRole("listbox", { name: "Choose theme" }).waitFor({ state: "hidden" });
  await page.getByText("Session tools", { exact: true }).click();
  await mkdir("/tmp/retro-visual", { recursive: true });
  await page.screenshot({ path: "/tmp/retro-visual/board-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: "/tmp/retro-visual/board-mobile.png", fullPage: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.body.getAnimations({ subtree: true }).filter(a => a.playState === "running").length === 0);
  assert.equal(await page.locator("body").evaluate(el => el.getAnimations({ subtree: true }).filter(a => a.playState === "running").length), 0);
  assert.deepEqual(errors, []);
  const report = { result: "PASS", environment: "Actual board component; mocked HTTP, intentionally offline realtime; no vendor load test", checks: ["vote persistence through HTTP response", "note edit commit", "stamp apply and remove", "positive and dissatisfied reaction effects", "reduced-motion stops active effects", "theme open and close", "Escape returns focus", "mobile overflow", "reduced motion", "no browser errors"] };
  await writeFile("/tmp/retro-visual/board-report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) {
    await page.screenshot({ path: "/tmp/retro-board-failure.png", fullPage: true });
    console.error(await page.locator("body").innerText());
  }
  throw error;
} finally {
  await browser?.close();
  await unlink(new URL("page.tsx", fixtureDirectory)).catch(() => {});
  await rmdir(fixtureDirectory);
  await unlink(new URL("../.next/dev/types/app/retro-visual-fixture/page.ts", import.meta.url)).catch(() => {});
}
