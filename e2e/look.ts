// Take screenshots of the app at a few moments, for looking at by eye.
// Usage: npx tsx e2e/look.ts <output directory>
import { startSession } from "./harness.js";

const out = process.argv[2];
if (!out) throw new Error("usage: tsx e2e/look.ts <output directory>");
const s = await startSession({ port: 4791, stepMs: 250, shots: out });
try {
  await s.page.goto(s.url);
  await s.page.waitForSelector(".placeholder");
  console.log(await s.shot("1-loading"));
  await s.page.waitForFunction(() => document.querySelectorAll(".block").length >= 5);
  await s.page.waitForTimeout(600);
  console.log(await s.shot("2-building"));
  await s.page.waitForSelector(".status", { state: "detached", timeout: 30000 });
  await s.page.waitForTimeout(900);
  console.log(await s.shot("3-ready"));
  await s.page.locator(".block").nth(2).click();
  await s.page.waitForTimeout(300);
  console.log(await s.shot("4-selected"));
} finally {
  await s.close();
}
