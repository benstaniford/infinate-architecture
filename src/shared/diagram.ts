import { z } from "zod";

/** Block symbols Claude can choose from. Each has its own artwork and shape on the canvas. */
export const NODE_KINDS = [
  "service",
  "module",
  "library",
  "database",
  "cache",
  "queue",
  "storage",
  "external",
  "actor",
  "ui",
  "api",
  "process",
  "scheduler",
  "file",
  "decision",
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const KIND_HELP: Record<NodeKind, string> = {
  service: "a long-running server or daemon",
  module: "an internal component, package or subsystem of the codebase",
  library: "a third-party or shared library the code depends on",
  database: "a relational or document database",
  cache: "an in-memory or on-disk cache",
  queue: "a message queue, event bus or stream",
  storage: "file or object storage (disk, S3 bucket, registry)",
  external: "a system outside this repository (SaaS API, another team's service)",
  actor: "a human user or role",
  ui: "a user interface: web page, screen, CLI or terminal UI",
  api: "an interface boundary: HTTP API, RPC surface, plugin contract",
  process: "a step, job, pipeline stage or algorithm",
  scheduler: "a timer, cron job or trigger",
  file: "a single important file, document, config or schema",
  decision: "a branch point or policy decision",
};

/** Named palette, tuned for the dark theme. Claude refers to colours by name only. */
export const COLORS = [
  "slate",
  "blue",
  "cyan",
  "teal",
  "green",
  "lime",
  "amber",
  "orange",
  "red",
  "pink",
  "purple",
] as const;
export type ColorName = (typeof COLORS)[number];

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const Id = z
  .string()
  .regex(ID_PATTERN, "id must be a lowercase slug: letters, digits and hyphens, max 48 chars");

export const SourceRef = z.object({
  path: z.string().min(1),
  line: z.number().int().positive().optional(),
});
export type SourceRef = z.infer<typeof SourceRef>;

export const DiagramNode = z.object({
  id: Id,
  label: z.string().min(1).max(60),
  subtitle: z.string().max(90).optional(),
  kind: z.enum(NODE_KINDS),
  color: z.enum(COLORS),
  description: z.string(),
  sources: z.array(SourceRef),
  expandable: z.boolean(),
  group: Id.optional(),
  external: z.boolean().optional(),
});
export type DiagramNode = z.infer<typeof DiagramNode>;

export const DiagramGroup = z.object({
  id: Id,
  label: z.string().min(1).max(60),
  color: z.enum(COLORS),
});
export type DiagramGroup = z.infer<typeof DiagramGroup>;

export const DiagramEdge = z.object({
  id: z.string(),
  from: Id,
  to: Id,
  label: z.string().max(60).optional(),
  style: z.enum(["solid", "dashed"]),
});
export type DiagramEdge = z.infer<typeof DiagramEdge>;

export const DiagramBody = z.object({
  title: z.string(),
  summary: z.string(),
  direction: z.enum(["LR", "TB"]),
  nodes: z.array(DiagramNode),
  groups: z.array(DiagramGroup),
  edges: z.array(DiagramEdge),
});
export type DiagramBody = z.infer<typeof DiagramBody>;

export const DiagramMeta = z.object({
  generatedAt: z.string(),
  commit: z.string().nullable(),
  commitDate: z.string().nullable(),
  model: z.string().nullable(),
  costUsd: z.number().nullable(),
  durationMs: z.number().nullable(),
  sessionId: z.string().nullable(),
});
export type DiagramMeta = z.infer<typeof DiagramMeta>;

/** One cached level of the hierarchy. `path` is the chain of node ids from the root ([] = top level). */
export const Diagram = DiagramBody.extend({
  version: z.literal(1),
  path: z.array(Id),
  meta: DiagramMeta,
});
export type Diagram = z.infer<typeof Diagram>;

export type LevelPath = string[];

export function pathKey(path: LevelPath): string {
  return path.join("/");
}

export function parsePathKey(key: string): LevelPath {
  return key === "" ? [] : key.split("/");
}

export function emptyBody(): DiagramBody {
  return { title: "", summary: "", direction: "TB", nodes: [], groups: [], edges: [] };
}
