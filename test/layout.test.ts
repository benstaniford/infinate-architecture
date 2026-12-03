import { describe, expect, it } from "vitest";
import type { DiagramBody } from "../src/shared/diagram.js";
import { type Box, layoutDiagram, roundedPath } from "../src/web/canvas/layout.js";
import { node } from "./helpers.js";

const body: DiagramBody = {
  title: "T",
  summary: "S",
  direction: "LR",
  groups: [{ id: "backend", label: "Backend", color: "blue" }],
  nodes: [node("user"), node("api", { group: "backend" }), node("worker", { group: "backend" }), node("db"), node("queue")],
  edges: [
    { id: "user->api", from: "user", to: "api", style: "solid", label: "sends requests" },
    { id: "api->worker", from: "api", to: "worker", style: "dashed", label: "enqueues" },
    { id: "api->db", from: "api", to: "db", style: "solid" },
    { id: "worker->db", from: "worker", to: "db", style: "solid", label: "writes" },
    { id: "worker->queue", from: "worker", to: "queue", style: "solid" },
    { id: "db->user", from: "db", to: "user", style: "dashed", label: "back edge" },
  ],
};

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

describe("layoutDiagram", () => {
  it("places every block without overlap, in absolute coordinates", async () => {
    const layout = await layoutDiagram(body);
    expect(layout.blocks.map((b) => b.id).sort()).toEqual(["api", "db", "queue", "user", "worker"]);
    for (const a of layout.blocks) for (const b of layout.blocks) if (a.id < b.id) expect(overlaps(a, b), `${a.id} overlaps ${b.id}`).toBe(false);
  });

  it("draws a group around exactly its members", async () => {
    const layout = await layoutDiagram(body);
    const group = layout.groups[0]!;
    const by = Object.fromEntries(layout.blocks.map((b) => [b.id, b]));
    expect(inside(by.api!, group)).toBe(true);
    expect(inside(by.worker!, group)).toBe(true);
    for (const id of ["user", "db", "queue"]) expect(overlaps(by[id]!, group), id).toBe(false);
  });

  it("routes every arrow from its source block to its target block", async () => {
    const layout = await layoutDiagram(body);
    const by = Object.fromEntries(layout.blocks.map((b) => [b.id, b]));
    const touches = ([x, y]: [number, number], b: Box) => x >= b.x - 1 && x <= b.x + b.width + 1 && y >= b.y - 1 && y <= b.y + b.height + 1;
    expect(layout.edges).toHaveLength(body.edges.length);
    for (const edge of layout.edges) {
      const spec = body.edges.find((e) => e.id === edge.id)!;
      expect(edge.points.length, edge.id).toBeGreaterThanOrEqual(2);
      expect(touches(edge.points[0]!, by[spec.from]!), `${edge.id} start`).toBe(true);
      expect(touches(edge.points.at(-1)!, by[spec.to]!), `${edge.id} end`).toBe(true);
      expect(edge.label !== null).toBe(spec.label !== undefined);
    }
  });

  it("keeps arrow labels clear of blocks", async () => {
    const layout = await layoutDiagram(body);
    for (const edge of layout.edges) {
      if (!edge.label) continue;
      for (const block of layout.blocks) expect(overlaps(edge.label, block), `${edge.id} label over ${block.id}`).toBe(false);
    }
  });

  it("lays out top to bottom when asked", async () => {
    const layout = await layoutDiagram({ ...body, direction: "TB", groups: [], nodes: [node("a"), node("b")], edges: [{ id: "a->b", from: "a", to: "b", style: "solid" }] });
    const by = Object.fromEntries(layout.blocks.map((b) => [b.id, b]));
    expect(by.b!.y).toBeGreaterThan(by.a!.y + by.a!.height);
  });

  it("packs blocks into a grid, not one long row, while there are no arrows yet", async () => {
    const nodes = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => node(id, id === "c" || id === "d" ? { group: "backend" } : {}));
    const layout = await layoutDiagram({ ...body, nodes, edges: [] });
    expect(layout.blocks).toHaveLength(8);
    for (const a of layout.blocks) for (const b of layout.blocks) if (a.id < b.id) expect(overlaps(a, b), `${a.id} overlaps ${b.id}`).toBe(false);
    expect(new Set(layout.blocks.map((b) => Math.round(b.y))).size).toBeGreaterThan(1);
    const group = layout.groups[0]!;
    const by = Object.fromEntries(layout.blocks.map((b) => [b.id, b]));
    expect(inside(by.c!, group) && inside(by.d!, group)).toBe(true);
    for (const id of ["a", "b", "e", "f", "g", "h"]) expect(overlaps(by[id]!, group), id).toBe(false);
  });

  it("handles an empty diagram and a lone block", async () => {
    expect(await layoutDiagram({ ...body, nodes: [], groups: [], edges: [] })).toEqual({ blocks: [], groups: [], edges: [] });
    expect((await layoutDiagram({ ...body, nodes: [node("a")], groups: [], edges: [] })).blocks).toHaveLength(1);
  });
});

describe("roundedPath", () => {
  it("rounds interior corners and keeps the end points", () => {
    const d = roundedPath([[0, 0], [100, 0], [100, 100]], 10);
    expect(d).toBe("M 0 0 L 90 0 Q 100 0 100 10 L 100 100");
    expect(roundedPath([[0, 0], [5, 0]])).toBe("M 0 0 L 5 0");
    expect(roundedPath([[0, 0]])).toBe("");
  });
});
