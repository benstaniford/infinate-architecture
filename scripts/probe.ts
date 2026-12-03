// Diagnostic: start the embedded session for one trivial turn and print what it was given
// (auth source, model, tools, MCP servers). Usage: npx tsx scripts/probe.ts [repo path]
import path from "node:path";
import { findClaudeExecutable, runAgent } from "../src/server/agent.js";
import { DiagramDraft } from "../src/server/draft.js";

const repoRoot = path.resolve(process.argv[2] ?? process.cwd());
console.log("claude executable:", findClaudeExecutable() ?? "(SDK bundled)");
const result = await runAgent({
  repoRoot,
  prompt: "Reply with the single word OK. Do not call any tools.",
  draft: new DiagramDraft(repoRoot, () => {}),
  signal: new AbortController().signal,
  onActivity: () => {},
  onMessage: (m) => {
    if (m.type === "system" && m.subtype === "init") {
      const extra = m as unknown as Record<string, unknown>;
      console.log(JSON.stringify({
        model: m.model,
        permissionMode: m.permissionMode,
        apiKeySource: m.apiKeySource,
        claude_code_version: m.claude_code_version,
        tools: m.tools,
        mcp_servers: m.mcp_servers,
        skills: extra.skills,
        agents: extra.agents,
        plugins: extra.plugins,
      }, null, 1));
    }
    if (m.type === "result") console.log("usage:", JSON.stringify(m.usage), "cost:", m.total_cost_usd);
  },
});
console.log("reply:", result.text);
