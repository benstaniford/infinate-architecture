import type { ColorName, NodeKind } from "../shared/diagram.js";
import type { AgentRunner } from "./agent.js";

const STEP_MS = Number(process.env.INFARCH_FAKE_STEP_MS ?? 350);

type Block = [id: string, label: string, subtitle: string, kind: NodeKind, color: ColorName, group: string | null, expandable: boolean];
type Arrow = [from: string, to: string, label: string, dashed?: boolean];

const ROOT_BLOCKS: Block[] = [
  ["user", "Customer", "Person placing orders", "actor", "slate", null, false],
  ["web-app", "Web App", "React + Vite", "ui", "blue", null, true],
  ["api", "HTTP API", "REST over JSON", "api", "cyan", "backend", true],
  ["auth", "Auth Service", "Sessions and tokens", "service", "teal", "backend", true],
  ["orders", "Order Engine", "Core business rules", "module", "green", "backend", true],
  ["jobs", "Job Queue", "Durable queue", "queue", "orange", null, false],
  ["worker", "Export Worker", "Background processing", "process", "amber", "backend", true],
  ["db", "Primary Database", "PostgreSQL", "database", "purple", null, true],
  ["cache", "Response Cache", "In-memory", "cache", "pink", null, false],
  ["files", "Export Store", "Object storage", "storage", "lime", null, false],
  ["payments", "Payment Provider", "Third-party API", "external", "slate", null, false],
  ["nightly", "Nightly Sync", "Cron trigger", "scheduler", "red", null, false],
];

const ROOT_ARROWS: Arrow[] = [
  ["user", "web-app", "uses"],
  ["web-app", "api", "calls"],
  ["api", "auth", "checks tokens"],
  ["api", "orders", "routes to"],
  ["api", "cache", "caches responses"],
  ["orders", "db", "reads and writes"],
  ["orders", "jobs", "enqueues", true],
  ["orders", "payments", "charges"],
  ["jobs", "worker", "delivers", true],
  ["worker", "db", "updates"],
  ["worker", "files", "stores exports"],
  ["nightly", "worker", "triggers", true],
];

const CHILD_BLOCKS: Block[] = [
  ["entry", "Entry Point", "Public interface", "api", "cyan", null, true],
  ["rules", "Rule Check", "Allow or reject", "decision", "amber", "core", false],
  ["logic", "Core Logic", "Does the work", "module", "green", "core", true],
  ["schema", "Schema File", "schema.sql", "file", "purple", null, false],
  ["helpers", "Shared Helpers", "Utility library", "library", "blue", null, false],
];

const CHILD_ARROWS: Arrow[] = [
  ["entry", "rules", "validates with"],
  ["rules", "logic", "passes to"],
  ["logic", "schema", "follows"],
  ["logic", "helpers", "uses"],
  ["entry", "helpers", "uses", true],
];

/**
 * Stands in for Claude (INFARCH_FAKE_AGENT=1): replays a scripted sequence of diagram
 * edits with delays, so the UI can be exercised without spending tokens.
 */
export const runFakeAgent: AgentRunner = async (opts) => {
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (opts.signal.aborted) return reject(new Error("aborted"));
      const timer = setTimeout(resolve, ms);
      opts.signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new Error("aborted"));
        },
        { once: true },
      );
    });
  const base = { sessionId: "fake-session", model: "fake-agent", costUsd: 0, durationMs: 0 };

  if (opts.prompt.includes("User message:")) {
    const message = (opts.prompt.split("User message:\n")[1] ?? "").trim();
    opts.onActivity("Reading the diagram");
    await wait(STEP_MS * 2);
    if (/\b(add|remove|change|rename|split|redraw)\b/i.test(message)) {
      const id = "note-" + opts.draft.snapshot().nodes.length;
      opts.onActivity("Adding block: Requested Change");
      opts.draft.addNode({
        id,
        label: "Requested Change",
        subtitle: "Added from chat",
        kind: "process",
        color: "pink",
        description: 'Added because you asked: "' + message + '"',
        sources: [],
        expandable: false,
      });
      const first = opts.draft.snapshot().nodes[0];
      if (first && first.id !== id) opts.draft.addEdge({ from: first.id, to: id, label: "now uses" });
      await wait(STEP_MS);
      opts.draft.finish();
      const text = "I added a **Requested Change** block and connected it to the first block.";
      opts.onText?.(text);
      return { ...base, text };
    }
    const text = 'This is the fake agent, so there is no real answer to "' + message + '". Ask it to *add* something to see a diagram edit.';
    opts.onText?.(text);
    return { ...base, text };
  }

  const child = /internals of one block: "(.+?)"/.exec(opts.prompt)?.[1];
  const blocks = child ? CHILD_BLOCKS : ROOT_BLOCKS;
  const arrows = child ? CHILD_ARROWS : ROOT_ARROWS;

  opts.onActivity("Surveying the repository");
  await wait(STEP_MS * 2);
  opts.onActivity("Reading README.md");
  await wait(STEP_MS);
  opts.draft.setDiagram({
    title: child ? "Inside " + child : "System Overview",
    summary: "A scripted diagram of " + (child ?? "the whole system") + ", drawn by the fake agent.",
    direction: child ? "LR" : "TB",
  });
  opts.draft.addGroup(child ? { id: "core", label: "Core", color: "green" } : { id: "backend", label: "Backend", color: "cyan" });

  const added = new Set<string>();
  const connect = async () => {
    for (const [from, to, label, dashed] of arrows) {
      if (!added.has(from) || !added.has(to)) continue;
      if (opts.draft.snapshot().edges.some((e) => e.id === from + "->" + to)) continue;
      opts.onActivity("Connecting " + from + " to " + to);
      opts.draft.addEdge({ from, to, label, style: dashed ? "dashed" : "solid" });
      await wait(STEP_MS / 2);
    }
  };

  for (const [id, label, subtitle, kind, color, group, expandable] of blocks) {
    opts.onActivity("Adding block: " + label);
    opts.draft.addNode({
      id,
      label,
      subtitle,
      kind,
      color,
      description:
        "**" + label + "** is a scripted block.\n\nIt exists so the canvas, the side panel and drill-down can be tested without Claude.",
      sources: [{ path: "package.json", line: 1 }],
      expandable,
      ...(group ? { group } : {}),
    });
    added.add(id);
    await wait(STEP_MS);
    await connect();
  }

  if (child) {
    opts.onActivity("Adding block: Neighbour Block");
    opts.draft.addNode({
      id: "outside",
      label: "Neighbour Block",
      subtitle: "From the level above",
      kind: "external",
      color: "slate",
      description: "A neighbour from the parent level, shown for context.",
      sources: [],
      expandable: false,
      external: true,
    });
    opts.draft.addEdge({ from: "outside", to: "entry", label: "calls" });
    await wait(STEP_MS);
  }
  opts.onActivity("Checking the diagram");
  await wait(STEP_MS);
  opts.draft.finish();
  return { ...base, text: "Done." };
};
