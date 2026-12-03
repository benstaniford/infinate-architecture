import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import open from "open";
import { runAgent } from "./agent.js";
import { createApp } from "./app.js";
import { runFakeAgent } from "./fakeAgent.js";
import { Levels } from "./levels.js";

const HELP = `infarch - infinitely zoomable architecture diagrams of a code repository

Usage: infarch [directory] [options]

  directory          Repository to diagram (default: the current directory)
  --port <n>         Port to listen on (default: 4747, or the next free port)
  --model <name>     Claude model to use (default: your Claude Code default)
  --editor <cmd>     Command for opening source files, e.g. "code -g {file}:{line}"
                     (default: $INFARCH_EDITOR, else the system default handler)
  --no-open          Do not open the browser
  --fake             Use a scripted fake agent instead of Claude (for UI development)
  -h, --help         Show this help
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string" },
    model: { type: "string" },
    editor: { type: "string" },
    "no-open": { type: "boolean", default: false },
    fake: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  process.stdout.write(HELP);
  process.exit(0);
}

const repoRoot = path.resolve(positionals[0] ?? process.cwd());
if (!fs.existsSync(repoRoot) || !fs.statSync(repoRoot).isDirectory()) {
  console.error(`Not a directory: ${repoRoot}`);
  process.exit(1);
}

const fake = values.fake || process.env.INFARCH_FAKE_AGENT === "1";
const model = values.model ?? null;
const levels = new Levels(repoRoot, fake ? runFakeAgent : runAgent, model);
const here = path.dirname(fileURLToPath(import.meta.url));
// Built: dist/server/cli.js next to dist/web. From source (tsx): src/server/cli.ts, web in dist/web.
const webDir = [path.resolve(here, "../web"), path.resolve(here, "../../dist/web")].find((dir) =>
  fs.existsSync(path.join(dir, "index.html")),
) ?? path.resolve(here, "../web");

const app = createApp({
  levels,
  webDir,
  editor: values.editor ?? process.env.INFARCH_EDITOR ?? null,
  info: { repoName: path.basename(repoRoot), repoRoot, model, fakeAgent: fake },
});

function listen(port: number, attemptsLeft: number): void {
  const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (address) => {
    const url = `http://localhost:${address.port}`;
    console.log(`Infinite Architecture for ${repoRoot}`);
    console.log(`  ${url}${fake ? "  (fake agent)" : ""}`);
    if (!values["no-open"]) void open(url);
  });
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && attemptsLeft > 0 && !values.port) listen(port + 1, attemptsLeft - 1);
    else {
      console.error(err.code === "EADDRINUSE" ? `Port ${port} is already in use.` : err.message);
      process.exit(1);
    }
  });
  const stop = () => {
    levels.shutdown();
    server.close();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

const port = values.port ? Number(values.port) : 4747;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Not a valid port: ${values.port}`);
  process.exit(1);
}
listen(port, 20);
