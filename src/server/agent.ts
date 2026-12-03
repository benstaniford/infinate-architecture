import fs from "node:fs";
import path from "node:path";
import { type Options, type SDKMessage, query } from "@anthropic-ai/claude-agent-sdk";
import type { DiagramDraft } from "./draft.js";
import { MCP_SERVER_NAME, createDiagramServer } from "./mcp.js";
import { SYSTEM_PROMPT } from "./prompts.js";

export interface AgentRunOptions {
  repoRoot: string;
  prompt: string;
  draft: DiagramDraft;
  model?: string | null;
  /** Name for the session, so it is recognisable in the user's own Claude Code session list. */
  title?: string;
  /** Session to continue, for chat about a level that was generated earlier. */
  resume?: string | null;
  signal: AbortSignal;
  onActivity: (text: string) => void;
  onText?: (text: string) => void;
  /** Receives every raw SDK message; used by the spike script. */
  onMessage?: (message: SDKMessage) => void;
}

export interface AgentRunResult {
  sessionId: string | null;
  model: string | null;
  costUsd: number | null;
  durationMs: number | null;
  text: string;
}

export type AgentRunner = (options: AgentRunOptions) => Promise<AgentRunResult>;

const READ_TOOLS = ["Read", "Glob", "Grep"];
const MAX_TURNS = 120;

/**
 * Find the user's own Claude Code install, so the embedded session authenticates
 * exactly as their terminal `claude` does. Returns undefined to use the SDK's bundled binary.
 */
export function findClaudeExecutable(): string | undefined {
  const override = process.env.INFARCH_CLAUDE_PATH;
  if (override) return override;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, process.platform === "win32" ? "claude.exe" : "claude");
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return fs.realpathSync(candidate);
    } catch {
      // not in this directory
    }
  }
  return undefined;
}

function relative(repoRoot: string, file: unknown): string {
  if (typeof file !== "string") return "a file";
  const rel = path.relative(repoRoot, file);
  return rel && !rel.startsWith("..") ? rel : file;
}

/** Turn one of Claude's tool calls into the status line the user sees. */
export function describeToolUse(repoRoot: string, name: string, input: Record<string, unknown>): string | null {
  const prefix = `mcp__${MCP_SERVER_NAME}__`;
  if (name === "Read") return `Reading ${relative(repoRoot, input.file_path)}`;
  if (name === "Glob") return `Listing ${String(input.pattern ?? "files")}`;
  if (name === "Grep") return `Searching for "${String(input.pattern ?? "")}"`;
  if (!name.startsWith(prefix)) return null;
  switch (name.slice(prefix.length)) {
    case "set_diagram":
      return `Naming the diagram: ${String(input.title ?? "")}`;
    case "add_group":
      return `Adding group: ${String(input.label ?? input.id)}`;
    case "add_node":
      return `Adding block: ${String(input.label ?? input.id)}`;
    case "update_node":
      return `Updating block: ${String(input.label ?? input.id)}`;
    case "remove_node":
      return `Removing block: ${String(input.id)}`;
    case "add_edge":
      return `Connecting ${String(input.from)} to ${String(input.to)}`;
    case "remove_edge":
      return `Disconnecting ${String(input.from)} from ${String(input.to)}`;
    case "finish_diagram":
      return "Checking the diagram";
    default:
      return null;
  }
}

/** Run one Claude session that draws into `draft`. Read-only: it can never write files or run commands. */
export const runAgent: AgentRunner = async (opts) => {
  const abortController = new AbortController();
  if (opts.signal.aborted) abortController.abort();
  else opts.signal.addEventListener("abort", () => abortController.abort(), { once: true });

  const options: Options = {
    cwd: opts.repoRoot,
    abortController,
    systemPrompt: SYSTEM_PROMPT,
    mcpServers: { [MCP_SERVER_NAME]: createDiagramServer(opts.draft) },
    // `tools` is what actually restricts the built-ins; `allowedTools` only pre-approves.
    tools: READ_TOOLS,
    allowedTools: [...READ_TOOLS, `mcp__${MCP_SERVER_NAME}__*`],
    disallowedTools: ["Bash", "Write", "Edit", "NotebookEdit", "WebFetch", "WebSearch", "Agent", "Task"],
    // Never prompt: anything not pre-approved (including reads outside the repo) is denied.
    permissionMode: "dontAsk",
    // Only our diagram server; none of the user's own MCP servers or skills.
    strictMcpConfig: true,
    skills: [],
    maxTurns: MAX_TURNS,
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "infinite-architecture/0.1.0" },
  };
  const executable = findClaudeExecutable();
  if (executable) options.pathToClaudeCodeExecutable = executable;
  if (opts.model) options.model = opts.model;
  if (opts.resume) options.resume = opts.resume;
  else if (opts.title) options.title = opts.title;

  const result: AgentRunResult = { sessionId: null, model: null, costUsd: null, durationMs: null, text: "" };
  opts.onActivity("Starting Claude");

  for await (const message of query({ prompt: opts.prompt, options })) {
    opts.onMessage?.(message);
    if (message.type === "system" && message.subtype === "init") {
      result.sessionId = message.session_id;
      result.model = message.model;
      opts.onActivity("Surveying the repository");
    } else if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (block.type === "tool_use") {
          const text = describeToolUse(opts.repoRoot, block.name, block.input as Record<string, unknown>);
          if (text) opts.onActivity(text);
        } else if (block.type === "text" && block.text.trim()) {
          result.text = block.text.trim();
          opts.onText?.(result.text);
        }
      }
    } else if (message.type === "result") {
      result.sessionId = message.session_id;
      result.costUsd = message.total_cost_usd;
      result.durationMs = message.duration_ms;
      if (message.subtype !== "success") {
        const detail = "errors" in message && message.errors.length ? `: ${message.errors.join("; ")}` : "";
        throw new Error(`Claude stopped early (${message.subtype})${detail}`);
      }
      if (message.is_error) throw new Error(message.result || "Claude reported an error.");
    }
  }
  return result;
};
