// End-to-end check of the whole app in a real browser, using the fake agent (no tokens spent).
// Usage: npm run e2e
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { startSession } from "./harness.js";

const s = await startSession({ port: 4792, stepMs: 60 });
const { page } = s;
const git = (args: string[], env: Record<string, string> = {}) =>
  execFileSync("git", args, { cwd: s.repo, env: { ...process.env, ...env }, stdio: "pipe" });
const cached = (...ids: string[]) => {
  let dir = path.join(s.repo, ".infinite-architecture", "root");
  for (const id of ids) dir = path.join(dir, "children", id);
  return fs.existsSync(path.join(dir, "diagram.json"));
};
const idle = () => page.waitForSelector(".status", { state: "detached", timeout: 30_000 });
const blocks = () => page.locator(".block").count();
/** Wait for the canvas to show exactly this many blocks (a level switch takes a moment to render). */
const showsBlocks = (n: number) =>
  page.waitForFunction((count) => document.querySelectorAll(".block").length === count, n, { timeout: 15_000 });
const step = (name: string) => console.log("  ok  " + name);

try {
  // The fixture's only commit is 20 days old, so anything built from it can go stale later.
  const old = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();
  git(["init", "-q"]);
  git(["add", "package.json"]);
  git(["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", "commit", "-q", "-m", "initial"], {
    GIT_AUTHOR_DATE: old,
    GIT_COMMITTER_DATE: old,
  });

  // Opening the app starts drawing the top level, with a progress indicator and a live build.
  await page.goto(s.url);
  await page.waitForSelector(".status");
  await page.waitForFunction(() => {
    const n = document.querySelectorAll(".block").length;
    return n >= 3 && n < 12;
  });
  assert.match(await page.locator(".status-text").innerText(), /Adding block|Connecting|Reading|Surveying|Checking/);
  step("top level builds live with a status line");

  await idle();
  assert.equal(await blocks(), 12);
  assert.equal(await page.locator(".react-flow__edge").count(), 12);
  assert.equal(await page.locator(".group").count(), 1);
  assert.ok(cached(), "root diagram cached on disk");
  assert.equal(await page.locator(".badge.warn").count(), 0, "not stale while HEAD is the commit it was built from");
  step("top level finishes with 12 blocks, 12 arrows, 1 group, and is cached");

  // Every block is on screen after the fit.
  const offscreen = await page.evaluate(() => {
    const pane = document.querySelector(".canvas")!.getBoundingClientRect();
    return [...document.querySelectorAll(".block")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left < pane.left || r.right > pane.right || r.top < pane.top || r.bottom > pane.bottom;
    }).length;
  });
  assert.equal(offscreen, 0, "all blocks within the canvas");
  step("the finished diagram is fitted inside the canvas");

  // Panning with the mouse moves the diagram.
  await page.waitForTimeout(600); // let the final fit animation settle
  const before = await page.locator(".block").first().boundingBox();
  await page.mouse.move(700, 760);
  await page.mouse.down();
  await page.mouse.move(600, 700, { steps: 6 });
  await page.mouse.up();
  const after = await page.locator(".block").first().boundingBox();
  assert.ok(Math.abs(after!.x - before!.x + 100) < 3 && Math.abs(after!.y - before!.y + 60) < 3, "dragging the pane pans");
  step("dragging the canvas pans it");

  // Selecting a block shows its description and source links.
  await page.locator(".block", { hasText: "HTTP API" }).click();
  await page.waitForSelector(".detail-head");
  assert.equal(await page.locator(".detail h2").innerText(), "HTTP API");
  assert.equal(await page.locator(".sources button").innerText(), "package.json:1");
  step("selecting a block shows its details and sources");

  // Entering an expandable block generates its diagram, with a breadcrumb back.
  await page.locator(".block", { hasText: "HTTP API" }).dblclick();
  await page.waitForFunction(() => location.hash === "#/api");
  await page.waitForSelector(".status");
  await idle();
  assert.equal(await blocks(), 6);
  assert.match((await page.locator(".breadcrumb").innerText()).replace(/\s+/g, " "), /System Overview › HTTP API/);
  assert.ok(cached("api"));
  step("double-clicking a block generates and shows its child diagram");

  // One more level down, then back to the top by the breadcrumb.
  await page.locator(".block", { hasText: "Core Logic" }).locator(".block-enter").click();
  await page.waitForFunction(() => location.hash === "#/api/logic");
  await page.waitForSelector(".status");
  await idle();
  assert.ok(cached("api", "logic"));
  await page.locator(".breadcrumb a", { hasText: "System Overview" }).click();
  await page.waitForFunction(() => location.hash === "#/");
  await showsBlocks(12);
  assert.equal(await page.locator(".block-enter.is-cached").count(), 1, "the cached child is marked");
  step("breadcrumb returns to the top; the cached child is marked");

  // Revisiting a cached level is instant: no generation, no status line.
  await page.locator(".block", { hasText: "HTTP API" }).dblclick();
  await page.waitForFunction(() => location.hash === "#/api");
  await showsBlocks(6);
  assert.equal(await page.locator(".status").count(), 0, "no generation on a cached level");
  step("a cached level opens without regenerating");

  // Leaf blocks cannot be entered.
  assert.equal(await page.locator(".block", { hasText: "Schema File" }).locator(".block-enter").count(), 0);
  await page.locator(".block", { hasText: "Schema File" }).dblclick();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => location.hash), "#/api");
  step("leaf blocks have no drill-in");

  // Chat can edit the level.
  await page.locator(".chat textarea").fill("please add a retry step");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".chat-message.is-user");
  await page.waitForFunction(() => document.querySelectorAll(".chat-message.is-assistant:not(.is-working)").length === 1, null, { timeout: 30_000 });
  await idle();
  assert.equal(await blocks(), 7);
  assert.match(await page.locator(".chat-message.is-assistant").innerText(), /Requested Change/);
  assert.ok(cached("api", "logic"), "an edit that removes nothing keeps the levels beneath");
  step("chat edits the diagram and keeps deeper levels");

  // Regenerating a level redraws it and invalidates everything beneath it, but nothing above.
  await page.getByRole("button", { name: "Regenerate" }).click();
  await page.waitForSelector(".confirm");
  assert.ok(cached("api", "logic"), "nothing is discarded before confirming");
  await page.locator(".confirm .button.danger").click();
  await page.waitForSelector(".status");
  assert.ok(!cached("api", "logic"), "deeper level invalidated");
  await idle();
  assert.equal(await blocks(), 6);
  assert.ok(cached("api") && cached() && !cached("api", "logic"));
  assert.equal(await page.locator(".block-enter.is-cached").count(), 0);
  step("regenerate redraws the level and invalidates the levels beneath it");

  // Cancelling leaves the level undrawn, with a way to start again.
  await page.getByRole("button", { name: "Regenerate" }).click();
  await page.waitForSelector(".status");
  await page.locator(".status .button").click();
  await page.locator(".placeholder h2", { hasText: "Generation cancelled" }).waitFor();
  assert.equal(await page.locator(".status").count(), 0);
  assert.ok(!cached("api"));
  await page.locator(".placeholder .button").click();
  await page.waitForSelector(".status");
  await idle();
  assert.equal(await blocks(), 6);
  step("cancel stops a run; Generate starts it again");

  // Staleness: the repository moves on from the 20-day-old commit the top level was built from.
  await page.goto(s.url + "/#/");
  await page.waitForSelector(".block");
  assert.equal(await page.locator(".badge.warn").count(), 0);
  fs.writeFileSync(path.join(s.repo, "new.txt"), "change\n");
  git(["add", "new.txt"]);
  git(["-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", "commit", "-q", "-m", "later"]);
  await page.reload();
  await page.waitForSelector(".badge.warn");
  assert.equal(await page.locator(".badge.warn").innerText(), "May be stale");
  step("a level built from an old commit shows 'May be stale' once the repo moves on");

  // The API refuses paths outside the repository and requests from other sites.
  const outside = await page.evaluate(async () => {
    const r = await fetch("/api/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "../../etc/passwd" }) });
    return r.status;
  });
  assert.equal(outside, 400);
  const foreign = await fetch(s.url + "/api/info", { headers: { origin: "https://example.com" } });
  assert.equal(foreign.status, 403);
  step("open-in-editor is confined to the repository; foreign origins are refused");

  console.log("\nAll end-to-end checks passed.");
  console.log(await s.shot("final"));
} catch (err) {
  console.error("\nFAILED:", err);
  console.error("screenshot:", await s.shot("failure"));
  process.exitCode = 1;
} finally {
  await s.close();
}
