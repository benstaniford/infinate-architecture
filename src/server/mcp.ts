import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { COLORS, KIND_HELP, NODE_KINDS } from "../shared/diagram.js";
import { type DiagramDraft, DraftError } from "./draft.js";

export const MCP_SERVER_NAME = "diagram";

const ok = (text: string) => ({ content: [{ type: "text" as const, text }] });
const fail = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

/** Run a draft mutation, turning fixable problems into tool errors Claude can read. */
function guarded(fn: () => string) {
  try {
    return ok(fn());
  } catch (err) {
    if (err instanceof DraftError) return fail(err.message);
    if (err instanceof z.ZodError) return fail(err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    throw err;
  }
}

const kindHelp = NODE_KINDS.map((k) => `${k} (${KIND_HELP[k]})`).join("; ");
const color = z.enum(COLORS).describe("Named colour. Use colour consistently to mean something, e.g. one colour per layer.");
const sources = z
  .array(z.object({ path: z.string(), line: z.number().int().positive().optional() }))
  .describe("Files or directories, relative to the repository root, that implement this block.");

const nodeFields = {
  label: z.string().describe("Short name, at most 4 words."),
  subtitle: z.string().optional().describe("Technology or role, at most 5 words, e.g. 'Express + TypeScript'."),
  kind: z.enum(NODE_KINDS).describe(`Symbol to draw. ${kindHelp}`),
  color,
  description: z.string().describe("2 to 5 sentences of markdown: what the block does, why it exists, how it works."),
  sources,
  expandable: z
    .boolean()
    .describe("True only if the block has enough internal structure to deserve its own more detailed diagram."),
  group: z.string().optional().describe("Id of a group (from add_group) to draw this block inside."),
  external: z
    .boolean()
    .optional()
    .describe("True for a block shown only for context: something outside this level that its blocks talk to."),
};

/** The in-process MCP server through which Claude draws one diagram. One instance per agent run. */
export function createDiagramServer(draft: DiagramDraft) {
  return createSdkMcpServer({
    name: MCP_SERVER_NAME,
    version: "1.0.0",
    tools: [
      tool(
        "set_diagram",
        "Set the diagram's title, one-paragraph summary and flow direction. Call this first.",
        {
          title: z.string().describe("Title of this level, at most 6 words."),
          summary: z.string().describe("1 to 3 sentences describing what this level shows."),
          direction: z
            .enum(["TB", "LR"])
            .optional()
            .describe(
              "TB = top to bottom (default; blocks are wide, so this fits most diagrams best). LR = left to right; use it only for a short linear pipeline.",
            ),
        },
        async (args) => guarded(() => (draft.setDiagram(args), "Diagram details set.")),
      ),
      tool(
        "add_group",
        "Add a labelled boundary box that blocks can be placed inside (a layer, a deployment unit, a bounded context).",
        { id: z.string(), label: z.string(), color },
        async (args) => guarded(() => (draft.addGroup(args), `Group "${args.id}" added.`)),
      ),
      tool(
        "add_node",
        "Add a block to the diagram. It appears on the user's screen immediately.",
        { id: z.string().describe("Unique lowercase slug, e.g. 'api-server'."), ...nodeFields },
        async (args) => guarded(() => (draft.addNode(args), `Block "${args.id}" added.`)),
      ),
      tool(
        "update_node",
        "Change fields of an existing block. Only the fields you pass are changed.",
        {
          id: z.string(),
          label: nodeFields.label.optional(),
          subtitle: nodeFields.subtitle,
          kind: nodeFields.kind.optional(),
          color: color.optional(),
          description: nodeFields.description.optional(),
          sources: sources.optional(),
          expandable: nodeFields.expandable.optional(),
          group: nodeFields.group,
          external: nodeFields.external,
        },
        async ({ id, ...patch }) => {
          const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
          return guarded(() => (draft.updateNode(id, defined), `Block "${id}" updated.`));
        },
      ),
      tool(
        "remove_node",
        "Remove a block and every arrow attached to it.",
        { id: z.string() },
        async ({ id }) => guarded(() => (draft.removeNode(id), `Block "${id}" removed.`)),
      ),
      tool(
        "remove_group",
        "Remove a group. Blocks inside it stay on the diagram, ungrouped.",
        { id: z.string() },
        async ({ id }) => guarded(() => (draft.removeGroup(id), `Group "${id}" removed.`)),
      ),
      tool(
        "add_edge",
        "Draw an arrow between two existing blocks, from the caller or data source to the callee or destination. Adding the same pair again replaces the arrow.",
        {
          from: z.string().describe("Id of the block the arrow starts at."),
          to: z.string().describe("Id of the block the arrow points to."),
          label: z.string().optional().describe("Verb phrase of at most 4 words, e.g. 'queries', 'publishes events'."),
          style: z.enum(["solid", "dashed"]).optional().describe("dashed = asynchronous, optional or indirect."),
        },
        async (args) => guarded(() => (draft.addEdge(args), `Arrow ${args.from} -> ${args.to} added.`)),
      ),
      tool(
        "remove_edge",
        "Remove the arrow between two blocks.",
        { from: z.string(), to: z.string() },
        async ({ from, to }) => guarded(() => (draft.removeEdge(from, to), `Arrow ${from} -> ${to} removed.`)),
      ),
      tool(
        "get_diagram",
        "Return the diagram as it currently stands, as JSON.",
        {},
        async () => ok(JSON.stringify(draft.snapshot(), null, 2)),
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        "finish_diagram",
        "Check the diagram and save it. If problems are reported, fix them and call this again.",
        {},
        async () => {
          const problems = draft.finish();
          return problems.length === 0
            ? ok("Diagram saved.")
            : fail(`The diagram cannot be saved yet:\n- ${problems.join("\n- ")}`);
        },
      ),
    ],
  });
}
