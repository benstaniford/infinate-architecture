import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, type Page, chromium } from "playwright-core";

export interface Session {
  page: Page;
  repo: string;
  url: string;
  shot: (name: string) => Promise<string>;
  close: () => Promise<void>;
}

/**
 * Start the built app and open it in the installed Chrome. By default it runs against a
 * throwaway repository with the fake agent. Requires `npm run build` first.
 */
export async function startSession(options: {
  port: number;
  stepMs?: number;
  shots?: string;
  /** Diagram this real repository with the real Claude session instead of a fixture and the fake agent. */
  realRepo?: string;
}): Promise<Session> {
  const repo = options.realRepo ?? fs.mkdtempSync(path.join(os.tmpdir(), "infarch-e2e-"));
  if (!options.realRepo) fs.writeFileSync(path.join(repo, "package.json"), '{ "name": "e2e-fixture" }\n');
  const shots = options.shots ?? path.join(repo, "shots");
  fs.mkdirSync(shots, { recursive: true });

  const server: ChildProcess = spawn(
    process.execPath,
    ["dist/server/cli.js", repo, ...(options.realRepo ? [] : ["--fake"]), "--no-open", "--port", String(options.port)],
    { env: { ...process.env, INFARCH_FAKE_STEP_MS: String(options.stepMs ?? 120) }, stdio: ["ignore", "pipe", "inherit"] },
  );
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("http://")) resolve();
    });
    server.on("exit", (code) => reject(new Error("server exited early with code " + code)));
  });

  const browser: Browser = await chromium.launch({ channel: "chrome", headless: true });
  // E2E_SCALE=2 gives screenshots sharp enough for documentation.
  const page = await browser.newPage({
    viewport: { width: 1500, height: 900 },
    deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1),
  });
  page.on("pageerror", (err) => console.error("page error:", err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("console error:", msg.text());
  });

  return {
    page,
    repo,
    url: "http://localhost:" + options.port,
    shot: async (name) => {
      const file = path.join(shots, name + ".png");
      await page.screenshot({ path: file });
      return file;
    },
    close: async () => {
      await browser.close();
      server.kill();
    },
  };
}
