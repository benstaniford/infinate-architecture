import { describe, expect, it } from "vitest";
import type { AgentRunner } from "../src/server/agent.js";
import { createApp } from "../src/server/app.js";
import { Levels } from "../src/server/levels.js";
import { node, tempRepo } from "./helpers.js";

const draw: AgentRunner = async (opts) => {
  opts.draft.setDiagram({ title: "Title", summary: "Summary" });
  opts.draft.addNode(node("a"));
  opts.draft.addNode(node("b", { expandable: false }));
  opts.draft.addEdge({ from: "a", to: "b" });
  opts.draft.finish();
  return { sessionId: "s1", model: "m", costUsd: 0, durationMs: 1, text: "ok" };
};

function setup() {
  const repo = tempRepo();
  const levels = new Levels(repo, draw, null);
  const app = createApp({ levels, webDir: "/nonexistent", editor: "true", info: { repoName: "r", repoRoot: repo, model: null, fakeAgent: true } });
  const call = (url: string, init: { body?: unknown; headers?: Record<string, string> } = {}) =>
    app.request(url, {
      method: init.body === undefined ? "GET" : "POST",
      headers: { host: "localhost:4747", ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  return { levels, call };
}

describe("HTTP API", () => {
  it("only answers loopback hosts and origins", async () => {
    const { call } = setup();
    expect((await call("/api/info")).status).toBe(200);
    expect((await call("/api/info", { headers: { host: "evil.example" } })).status).toBe(403);
    expect((await call("/api/info", { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await call("/api/info", { headers: { origin: "null" } })).status).toBe(403);
    expect((await call("/api/info", { headers: { origin: "http://localhost:5173" } })).status).toBe(200);
  });

  it("generates a level on request and reports its state", async () => {
    const { call, levels } = setup();
    expect((await (await call("/api/level?path=")).json()).status).toBe("missing");
    const done = new Promise<void>((resolve) => levels.subscribe((e) => e.type === "level" && e.state.status === "ready" && resolve()));
    expect((await (await call("/api/level/generate", { body: { path: [] } })).json()).status).toBe("generating");
    await done;
    const state = await (await call("/api/level?path=")).json();
    expect(state.status).toBe("ready");
    expect(state.diagram.nodes).toHaveLength(2);
  });

  it("rejects malformed level paths and impossible drill-downs with 400", async () => {
    const { call } = setup();
    expect((await call("/api/level?path=../etc")).status).toBe(400);
    expect((await call("/api/level/generate", { body: { path: ["a/../b"] } })).status).toBe(400);
    expect((await call("/api/level/generate", { body: { path: "nope" } })).status).toBe(400);
    const res = await call("/api/level/generate", { body: { path: ["a"] } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not been generated/);
    expect((await call("/api/level/chat", { body: { path: [], message: "hi" } })).status).toBe(400);
  });

  it("opens only paths inside the repository", async () => {
    const { call } = setup();
    expect((await call("/api/open", { body: { path: "src/main.ts", line: 3 } })).status).toBe(200);
    expect((await call("/api/open", { body: { path: "../outside.txt" } })).status).toBe(400);
    expect((await call("/api/open", { body: { path: "/etc/passwd" } })).status).toBe(400);
    expect((await call("/api/open", { body: { path: "src/missing.ts" } })).status).toBe(400);
  });

  it("says so when the web app has not been built", async () => {
    const { call } = setup();
    const res = await call("/");
    expect(res.status).toBe(503);
    expect(await res.text()).toMatch(/npm run build/);
  });
});
