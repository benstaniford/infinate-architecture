import fs from "node:fs";
import path from "node:path";
import {
  type DiagramBody,
  type DiagramEdge,
  type DiagramGroup,
  type DiagramNode,
  DiagramGroup as GroupSchema,
  DiagramNode as NodeSchema,
  emptyBody,
} from "../shared/diagram.js";

/** A problem Claude can fix; its message is returned to Claude as the tool error. */
export class DraftError extends Error {}

const MAX_BLOCKS = 16;

/** Resolve a repo-relative path, refusing anything that escapes the repository. */
export function resolveInRepo(repoRoot: string, relPath: string): string | null {
  const root = path.resolve(repoRoot);
  const abs = path.resolve(root, relPath);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

/**
 * The diagram being built by one agent run. Every mutation validates its input,
 * then notifies the listener so the canvas can redraw live.
 */
export class DiagramDraft {
  private body: DiagramBody;
  finished = false;
  dirty = false;

  constructor(
    private readonly repoRoot: string,
    private readonly onChange: (body: DiagramBody) => void,
    initial?: DiagramBody,
  ) {
    this.body = initial ? structuredClone(initial) : emptyBody();
  }

  snapshot(): DiagramBody {
    return structuredClone(this.body);
  }

  private changed(): void {
    this.dirty = true;
    this.finished = false;
    this.onChange(this.snapshot());
  }

  private node(id: string): DiagramNode {
    const node = this.body.nodes.find((n) => n.id === id);
    if (!node) {
      const known = this.body.nodes.map((n) => n.id).join(", ") || "(none yet)";
      throw new DraftError(`No block with id "${id}". Existing block ids: ${known}`);
    }
    return node;
  }

  private checkSources(sources: DiagramNode["sources"]): void {
    for (const src of sources) {
      const abs = resolveInRepo(this.repoRoot, src.path);
      if (!abs) throw new DraftError(`Source path "${src.path}" is outside the repository.`);
      if (!fs.existsSync(abs)) {
        throw new DraftError(
          `Source path "${src.path}" does not exist. Use paths relative to the repository root that you have seen with Glob or Read.`,
        );
      }
    }
  }

  private checkGroup(group: string | undefined): void {
    if (group && !this.body.groups.some((g) => g.id === group)) {
      throw new DraftError(`No group with id "${group}". Call add_group first.`);
    }
  }

  setDiagram(input: { title: string; summary: string; direction?: "LR" | "TB" }): void {
    this.body.title = input.title;
    this.body.summary = input.summary;
    if (input.direction) this.body.direction = input.direction;
    this.changed();
  }

  addGroup(input: DiagramGroup): void {
    const group = GroupSchema.parse(input);
    if (this.body.groups.some((g) => g.id === group.id) || this.body.nodes.some((n) => n.id === group.id)) {
      throw new DraftError(`Id "${group.id}" is already in use.`);
    }
    this.body.groups.push(group);
    this.changed();
  }

  removeGroup(id: string): void {
    if (!this.body.groups.some((g) => g.id === id)) throw new DraftError(`No group with id "${id}".`);
    this.body.groups = this.body.groups.filter((g) => g.id !== id);
    for (const node of this.body.nodes) if (node.group === id) delete node.group;
    this.changed();
  }

  addNode(input: DiagramNode): void {
    const node = NodeSchema.parse(input);
    if (this.body.nodes.some((n) => n.id === node.id) || this.body.groups.some((g) => g.id === node.id)) {
      throw new DraftError(`Id "${node.id}" is already in use. Use update_node to change an existing block.`);
    }
    this.checkGroup(node.group);
    this.checkSources(node.sources);
    if (node.external) node.expandable = false;
    this.body.nodes.push(node);
    this.changed();
  }

  updateNode(id: string, patch: Partial<Omit<DiagramNode, "id">>): void {
    const current = this.node(id);
    const next = NodeSchema.parse({ ...current, ...patch, id });
    this.checkGroup(next.group);
    if (patch.sources) this.checkSources(next.sources);
    if (next.external) next.expandable = false;
    Object.assign(current, next);
    this.changed();
  }

  removeNode(id: string): void {
    this.node(id);
    this.body.nodes = this.body.nodes.filter((n) => n.id !== id);
    this.body.edges = this.body.edges.filter((e) => e.from !== id && e.to !== id);
    this.changed();
  }

  addEdge(input: { from: string; to: string; label?: string; style?: "solid" | "dashed" }): void {
    this.node(input.from);
    this.node(input.to);
    if (input.from === input.to) throw new DraftError("An arrow cannot connect a block to itself.");
    const id = `${input.from}->${input.to}`;
    const edge: DiagramEdge = {
      id,
      from: input.from,
      to: input.to,
      style: input.style ?? "solid",
      ...(input.label ? { label: input.label } : {}),
    };
    const existing = this.body.edges.findIndex((e) => e.id === id);
    if (existing >= 0) this.body.edges[existing] = edge;
    else this.body.edges.push(edge);
    this.changed();
  }

  removeEdge(from: string, to: string): void {
    const id = `${from}->${to}`;
    if (!this.body.edges.some((e) => e.id === id)) throw new DraftError(`No arrow from "${from}" to "${to}".`);
    this.body.edges = this.body.edges.filter((e) => e.id !== id);
    this.changed();
  }

  /** Problems that must be fixed before the diagram can be saved. Empty means valid. */
  validate(): string[] {
    const problems: string[] = [];
    const { title, summary, nodes, groups, edges } = this.body;
    if (!title.trim()) problems.push("The diagram has no title. Call set_diagram.");
    if (!summary.trim()) problems.push("The diagram has no summary. Call set_diagram.");
    const own = nodes.filter((n) => !n.external);
    if (own.length < 2) problems.push("A diagram needs at least 2 blocks that are not external.");
    if (own.length > MAX_BLOCKS) {
      problems.push(
        `There are ${own.length} blocks; the maximum for one level is ${MAX_BLOCKS}. Merge related blocks and mark the merged block expandable.`,
      );
    }
    if (nodes.length > 1 && edges.length === 0) problems.push("The diagram has no arrows. Add the relationships between blocks.");
    for (const group of groups) {
      if (!nodes.some((n) => n.group === group.id)) problems.push(`Group "${group.id}" is empty. Remove it or put blocks in it.`);
    }
    for (const node of own) {
      if (!node.description.trim()) problems.push(`Block "${node.id}" has no description.`);
    }
    return problems;
  }

  /** Mark the draft complete if it is valid; returns the problems otherwise. */
  finish(): string[] {
    const problems = this.validate();
    if (problems.length === 0) this.finished = true;
    return problems;
  }
}
