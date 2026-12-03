// Draw a real repository with the real Claude session, in a real browser, taking screenshots.
// This spends tokens. Usage: npx tsx e2e/real.ts <repo> <output directory> [levels deep, default 2]
import path from "node:path";
import { startSession } from "./harness.js";

const [repoArg, out, depthArg] = process.argv.slice(2);
if (!repoArg || !out) throw new Error("usage: tsx e2e/real.ts <repo> <output directory> [depth]");
const depth = Number(depthArg ?? 2);
const s = await startSession({ port: 4794, shots: out, realRepo: path.resolve(repoArg) });
const { page } = s;

async function drawLevel(name: string): Promise<void> {
  const started = Date.now();
  let lastCount = -1;
  let shots = 0;
  for (;;) {
    const busy = (await page.locator(".status").count()) > 0;
    const count = await page.locator(".block").count();
    const failed = (await page.locator(".placeholder .button").count()) > 0;
    if (failed) throw new Error(name + " failed: " + (await page.locator(".placeholder").innerText()));
    if (!busy && count > 0) break;
    if (count !== lastCount && count > 0 && count % 3 === 0 && shots < 3) {
      shots++;
      console.log("  building, " + count + " blocks: " + (await s.shot(name + "-building-" + count)));
    }
    lastCount = count;
    if (Date.now() - started > 9 * 60_000) throw new Error(name + " timed out");
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(900);
  const meta = await page.locator(".meta").innerText().catch(() => "");
  console.log(name + ": " + (await page.locator(".block").count()) + " blocks, " + (await page.locator(".react-flow__edge").count()) + " arrows; " + meta);
  console.log("  " + (await s.shot(name)));
}

try {
  await page.goto(s.url);
  await drawLevel("level-0");
  for (let level = 1; level < depth; level++) {
    const expandable = page.locator(".block.is-expandable");
    if ((await expandable.count()) === 0) break;
    const label = await expandable.first().locator(".block-label").innerText();
    console.log("entering: " + label);
    await expandable.first().click();
    await page.waitForTimeout(300);
    console.log("  " + (await s.shot("level-" + (level - 1) + "-selected")));
    await expandable.first().dblclick();
    await page.waitForFunction((n) => location.hash.split("/").filter(Boolean).length === n + 1, level);
    await page.waitForTimeout(500);
    await drawLevel("level-" + level);
  }
} finally {
  await s.close();
}
