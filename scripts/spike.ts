// Milestone 1 spike: draw the top-level diagram of a repo and print what the session was given.
// Usage: npm run spike -- [repo path]
import path from "node:path";
import { findClaudeExecutable, runAgent } from "../src/server/agent.js";
import { DiagramDraft } from "../src/server/draft.js";
import { rootPrompt } from "../src/server/prompts.js";

const repoRoot = path.resolve(process.argv[2] ?? process.cwd());
console.log("repo:", repoRoot);
console.log("claude executable:", findClaudeExecutable() ?? "(SDK bundled)");

const draft = new DiagramDraft(repoRoot, () => {});
const started = Date.now();
const result = await runAgent({
  repoRoot,
  prompt: rootPrompt(),
  draft,
  signal: new AbortController().signal,
  onActivity: (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)}s] ${text}`),
  onMessage: (m) => {
    if (m.type === "system" && m.subtype === "init") {
      console.log("init:", JSON.stringify({
        model: m.model,
        permissionMode: m.permissionMode,
        apiKeySource: m.apiKeySource,
        tools: m.tools,
        mcp_servers: m.mcp_servers,
        skills: (m as { skills?: unknown }).skills,
        slash_commands: (m as { slash_commands?: unknown[] }).slash_commands?.length,
      }, null, 1));
    }
    if (m.type === "result") console.log("usage:", JSON.stringify(m.usage));
  },
});
console.log("result:", result);
console.log("finished:", draft.finished);
console.log(JSON.stringify(draft.snapshot(), null, 2));
