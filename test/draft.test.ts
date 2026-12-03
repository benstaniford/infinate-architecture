import { describe, expect, it, vi } from "vitest";
import { DiagramDraft, DraftError, resolveInRepo } from "../src/server/draft.js";
import { node, tempRepo } from "./helpers.js";

function draft() {
  const onChange = vi.fn();
  return { draft: new DiagramDraft(tempRepo(), onChange), onChange };
}

describe("DiagramDraft", () => {
  it("notifies on every mutation", () => {
    const { draft: d, onChange } = draft();
    d.setDiagram({ title: "T", summary: "S" });
    d.addNode(node("a"));
    d.addNode(node("b"));
    d.addEdge({ from: "a", to: "b", label: "calls" });
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(onChange.mock.lastCall![0].edges).toEqual([{ id: "a->b", from: "a", to: "b", style: "solid", label: "calls" }]);
  });

  it("rejects duplicate ids, bad slugs and unknown groups", () => {
    const { draft: d } = draft();
    d.addNode(node("a"));
    expect(() => d.addNode(node("a"))).toThrow(DraftError);
    expect(() => d.addNode(node("Not A Slug"))).toThrow();
    expect(() => d.addNode(node("b", { group: "nope" }))).toThrow(/add_group/);
  });

  it("rejects arrows to blocks that do not exist, naming the ones that do", () => {
    const { draft: d } = draft();
    d.addNode(node("a"));
    expect(() => d.addEdge({ from: "a", to: "ghost" })).toThrow(/Existing block ids: a/);
    expect(() => d.addEdge({ from: "a", to: "a" })).toThrow(/itself/);
  });

  it("rejects sources that are missing or outside the repository", () => {
    const { draft: d } = draft();
    expect(() => d.addNode(node("a", { sources: [{ path: "src/nope.ts" }] }))).toThrow(/does not exist/);
    expect(() => d.addNode(node("a", { sources: [{ path: "../../etc/passwd" }] }))).toThrow(/outside/);
    d.addNode(node("a", { sources: [{ path: "src/main.ts", line: 1 }, { path: "src" }] }));
    expect(d.snapshot().nodes).toHaveLength(1);
  });

  it("removing a block removes its arrows", () => {
    const { draft: d } = draft();
    d.addNode(node("a"));
    d.addNode(node("b"));
    d.addNode(node("c"));
    d.addEdge({ from: "a", to: "b" });
    d.addEdge({ from: "b", to: "c" });
    d.removeNode("b");
    expect(d.snapshot().edges).toEqual([]);
  });

  it("re-adding an arrow replaces it rather than duplicating", () => {
    const { draft: d } = draft();
    d.addNode(node("a"));
    d.addNode(node("b"));
    d.addEdge({ from: "a", to: "b", label: "one" });
    d.addEdge({ from: "a", to: "b", label: "two", style: "dashed" });
    expect(d.snapshot().edges).toEqual([{ id: "a->b", from: "a", to: "b", style: "dashed", label: "two" }]);
  });

  it("external blocks are never expandable", () => {
    const { draft: d } = draft();
    d.addNode(node("x", { external: true, expandable: true }));
    expect(d.snapshot().nodes[0]!.expandable).toBe(false);
  });

  it("only finishes when valid, and a later edit reopens it", () => {
    const { draft: d } = draft();
    expect(d.finish().join(" ")).toMatch(/no title/);
    d.setDiagram({ title: "T", summary: "S" });
    d.addGroup({ id: "g", label: "G", color: "blue" });
    d.addNode(node("a"));
    d.addNode(node("b"));
    expect(d.finish().join(" ")).toMatch(/no arrows.*Group "g" is empty/s);
    expect(d.finished).toBe(false);
    d.addEdge({ from: "a", to: "b" });
    d.updateNode("a", { group: "g" });
    expect(d.finish()).toEqual([]);
    expect(d.finished).toBe(true);
    d.updateNode("a", { label: "renamed" });
    expect(d.finished).toBe(false);
  });

  it("caps the number of blocks on one level", () => {
    const { draft: d } = draft();
    d.setDiagram({ title: "T", summary: "S" });
    for (let i = 0; i < 17; i++) d.addNode(node(`n${i}`));
    d.addEdge({ from: "n0", to: "n1" });
    expect(d.finish().join(" ")).toMatch(/maximum for one level is 16/);
  });
});

describe("resolveInRepo", () => {
  it("keeps paths inside the repository", () => {
    expect(resolveInRepo("/repo", "src/a.ts")).toBe("/repo/src/a.ts");
    expect(resolveInRepo("/repo", ".")).toBe("/repo");
    expect(resolveInRepo("/repo", "../repo-evil/a.ts")).toBeNull();
    expect(resolveInRepo("/repo", "/etc/passwd")).toBeNull();
  });
});
