import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DiagramCache } from "../src/server/cache.js";
import type { Diagram } from "../src/shared/diagram.js";
import { node, tempRepo } from "./helpers.js";

function diagram(levelPath: string[]): Diagram {
  return {
    version: 1,
    path: levelPath,
    title: `Level ${levelPath.join("/") || "root"}`,
    summary: "S",
    direction: "LR",
    nodes: [node("a"), node("b")],
    groups: [],
    edges: [{ id: "a->b", from: "a", to: "b", style: "solid" }],
    meta: { generatedAt: "2026-12-01T00:00:00.000Z", commit: null, commitDate: null, model: null, costUsd: null, durationMs: null, sessionId: null },
  };
}

describe("DiagramCache", () => {
  it("round-trips a level and mirrors the hierarchy on disk", () => {
    const repo = tempRepo();
    const cache = new DiagramCache(repo);
    expect(cache.read([])).toBeNull();
    cache.write(diagram([]));
    cache.write(diagram(["a"]));
    cache.write(diagram(["a", "b"]));
    expect(cache.read(["a", "b"])?.title).toBe("Level a/b");
    expect(fs.existsSync(path.join(repo, ".infinite-architecture/root/children/a/children/b/diagram.json"))).toBe(true);
    expect(cache.cachedChildren([])).toEqual(["a"]);
    expect(cache.cachedChildren(["a"])).toEqual(["b"]);
  });

  it("removing a level removes every level beneath it, and nothing else", () => {
    const cache = new DiagramCache(tempRepo());
    for (const p of [[], ["a"], ["a", "a"], ["a", "a", "b"], ["b"]]) cache.write(diagram(p));
    cache.remove(["a"]);
    expect(cache.read(["a"])).toBeNull();
    expect(cache.read(["a", "a"])).toBeNull();
    expect(cache.read(["a", "a", "b"])).toBeNull();
    expect(cache.read([])).not.toBeNull();
    expect(cache.read(["b"])).not.toBeNull();
  });

  it("treats a corrupt or foreign file as a cache miss", () => {
    const cache = new DiagramCache(tempRepo());
    cache.write(diagram([]));
    fs.writeFileSync(path.join(cache.levelDir([]), "diagram.json"), "{ not json");
    expect(cache.read([])).toBeNull();
    fs.writeFileSync(path.join(cache.levelDir([]), "diagram.json"), JSON.stringify({ version: 99 }));
    expect(cache.read([])).toBeNull();
  });

  it("refuses path segments that could escape the cache directory", () => {
    const cache = new DiagramCache(tempRepo());
    expect(() => cache.levelDir([".."])).toThrow();
    expect(() => cache.levelDir(["a/b"])).toThrow();
  });
});
