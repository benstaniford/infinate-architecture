// Development: the API server (reloading on change) plus Vite's dev server, which proxies /api to it.
// Usage: npm run dev -- [repo to diagram] [--fake]
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const procs = [
  spawn("npx", ["tsx", "watch", "src/server/cli.ts", ...args, "--port", "4747", "--no-open"], { stdio: "inherit" }),
  spawn("npx", ["vite", "--open"], { stdio: "inherit" }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach((p) => p.on("exit", stop));
