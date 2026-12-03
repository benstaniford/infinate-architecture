import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { ID_PATTERN, type LevelPath, parsePathKey } from "../shared/diagram.js";
import type { AppInfo, ServerEvent } from "../shared/protocol.js";
import { resolveInRepo } from "./draft.js";
import { LevelError, type Levels } from "./levels.js";

export interface AppConfig {
  levels: Levels;
  info: AppInfo;
  /** Directory holding the built web app, if it has been built. */
  webDir: string;
  /** Command template for opening a source file, e.g. "code -g {file}:{line}". */
  editor: string | null;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

function levelPath(raw: unknown): LevelPath {
  const segments = Array.isArray(raw) ? raw : typeof raw === "string" ? parsePathKey(raw) : null;
  if (!segments || !segments.every((s) => typeof s === "string" && ID_PATTERN.test(s))) {
    throw new LevelError("Invalid level path.");
  }
  return segments;
}

/** Open a file or directory of the repository in the user's editor (or the OS default handler). */
function openInEditor(editor: string | null, file: string, line: number | undefined): void {
  let command: string;
  let args: string[];
  if (editor) {
    const parts = editor.trim().split(/\s+/);
    const usesFile = parts.some((p) => p.includes("{file}"));
    const filled = parts.map((p) => p.replaceAll("{file}", file).replaceAll("{line}", String(line ?? 1)));
    command = filled[0]!;
    args = usesFile ? filled.slice(1) : [...filled.slice(1), file];
  } else if (process.platform === "darwin") {
    [command, args] = ["open", [file]];
  } else if (process.platform === "win32") {
    [command, args] = ["cmd", ["/c", "start", "", file]];
  } else {
    [command, args] = ["xdg-open", [file]];
  }
  execFile(command, args, (err) => {
    if (err) console.error(`Could not open ${file}: ${err.message}`);
  });
}

export function createApp({ levels, info, webDir, editor }: AppConfig): Hono {
  const app = new Hono();

  // The server only ever listens on loopback. Refusing other Host and Origin values stops
  // a web page on another site from driving it (DNS rebinding, cross-site POSTs).
  app.use("*", async (c, next) => {
    const host = (c.req.header("host") ?? "").replace(/:\d+$/, "");
    if (!LOOPBACK.includes(host)) return c.text("Forbidden", 403);
    const origin = c.req.header("origin");
    // An unparseable origin (such as the "null" a sandboxed frame sends) is refused too.
    if (origin !== undefined && !(URL.canParse(origin) && LOOPBACK.includes(new URL(origin).hostname))) {
      return c.text("Forbidden", 403);
    }
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof LevelError) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/api/info", (c) => c.json(info));

  app.get("/api/level", (c) => c.json(levels.getState(levelPath(c.req.query("path") ?? ""))));

  app.post("/api/level/generate", async (c) => {
    const path = levelPath((await c.req.json()).path);
    levels.ensure(path);
    return c.json(levels.getState(path));
  });

  app.post("/api/level/regenerate", async (c) => {
    const path = levelPath((await c.req.json()).path);
    levels.regenerate(path);
    return c.json(levels.getState(path));
  });

  app.post("/api/level/cancel", async (c) => {
    const path = levelPath((await c.req.json()).path);
    levels.cancel(path);
    return c.json({ ok: true });
  });

  app.post("/api/level/chat", async (c) => {
    const body = await c.req.json();
    const path = levelPath(body.path);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) throw new LevelError("Empty message.");
    levels.chat(path, typeof body.nodeId === "string" ? body.nodeId : null, message);
    return c.json(levels.getState(path));
  });

  app.post("/api/open", async (c) => {
    const body = await c.req.json();
    const abs = typeof body.path === "string" ? resolveInRepo(levels.repoRoot, body.path) : null;
    if (!abs || !fs.existsSync(abs)) throw new LevelError("That path is not in this repository.");
    openInEditor(editor, abs, typeof body.line === "number" ? body.line : undefined);
    return c.json({ ok: true });
  });

  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const queue: ServerEvent[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = levels.subscribe((event) => {
        queue.push(event);
        wake?.();
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake?.();
      });
      try {
        await stream.writeSSE({ event: "hello", data: "{}" });
        while (open) {
          while (queue.length > 0) await stream.writeSSE({ data: JSON.stringify(queue.shift()) });
          // Sleep until the next event, or 20 seconds, whichever comes first.
          let timer: NodeJS.Timeout | undefined;
          await new Promise<void>((resolve) => {
            wake = resolve;
            timer = setTimeout(resolve, 20_000);
          });
          clearTimeout(timer);
          wake = null;
          if (open && queue.length === 0) await stream.writeSSE({ event: "ping", data: "{}" });
        }
      } finally {
        unsubscribe();
      }
    }),
  );

  // Everything else is the built web app, with index.html as the fallback for client routes.
  app.get("*", (c) => {
    const requested = decodeURIComponent(new URL(c.req.url).pathname);
    const root = path.resolve(webDir);
    let file = path.resolve(root, `.${requested}`);
    if (file !== root && !file.startsWith(root + path.sep)) return c.text("Forbidden", 403);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, "index.html");
    if (!fs.existsSync(file)) {
      return c.text("The web app has not been built. Run `npm run build`, or use `npm run dev` during development.", 503);
    }
    const type = MIME[path.extname(file)] ?? "application/octet-stream";
    const immutable = requested.startsWith("/assets/");
    return c.body(fs.readFileSync(file), 200, {
      "content-type": type,
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
  });

  return app;
}
