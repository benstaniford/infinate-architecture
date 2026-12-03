import { type Diagram, type DiagramBody, type LevelPath, pathKey } from "../shared/diagram.js";
import type { ChatMessage, LevelState, ServerEvent } from "../shared/protocol.js";
import type { AgentRunResult, AgentRunner } from "./agent.js";
import { DiagramCache } from "./cache.js";
import { DiagramDraft } from "./draft.js";
import { readHead, staleness } from "./git.js";
import { chatPrompt, chatSeed, childPrompt, rootPrompt } from "./prompts.js";

interface Run {
  kind: "generate" | "chat";
  draft: DiagramDraft;
  abort: AbortController;
  activity: string;
}

/** A request the caller got wrong (unknown level, nothing to chat about); reported as HTTP 400. */
export class LevelError extends Error {}

/**
 * Owns every level of one repository's diagram hierarchy: reads the cache, starts and
 * cancels agent runs, and publishes events as levels change.
 */
export class Levels {
  readonly cache: DiagramCache;
  private readonly runs = new Map<string, Run>();
  private readonly errors = new Map<string, string>();
  private readonly listeners = new Set<(event: ServerEvent) => void>();

  constructor(
    readonly repoRoot: string,
    private readonly runner: AgentRunner,
    private readonly model: string | null,
  ) {
    this.cache = new DiagramCache(repoRoot);
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private emitLevel(path: LevelPath): void {
    this.emit({ type: "level", key: pathKey(path), state: this.getState(path) });
  }

  getState(path: LevelPath): LevelState {
    const key = pathKey(path);
    const run = this.runs.get(key);
    const cached = this.cache.read(path);
    const error = this.errors.get(key) ?? null;
    const generating = run?.kind === "generate";

    const breadcrumb: LevelState["breadcrumb"] = [];
    for (let depth = 0; depth < path.length; depth++) {
      const ancestorPath = path.slice(0, depth);
      const ancestor = this.cache.read(ancestorPath);
      if (depth === 0) breadcrumb.push({ path: [], title: ancestor?.title || "Overview" });
      const node = ancestor?.nodes.find((n) => n.id === path[depth]);
      breadcrumb.push({ path: path.slice(0, depth + 1), title: node?.label ?? path[depth]! });
    }
    if (path.length === 0) breadcrumb.push({ path: [], title: cached?.title || "Overview" });

    let diagram: DiagramBody | null = null;
    if (run) diagram = run.draft.snapshot();
    else if (cached) diagram = bodyOf(cached);

    return {
      path,
      status: generating ? "generating" : cached ? "ready" : error ? "error" : "missing",
      diagram,
      meta: generating ? null : (cached?.meta ?? null),
      staleness: !generating && cached ? staleness(cached.meta, readHead(this.repoRoot)) : null,
      cachedChildren: this.cache.cachedChildren(path),
      breadcrumb,
      activity: run?.activity ?? null,
      error: generating ? null : error,
      chatting: run?.kind === "chat",
      chat: this.cache.readChat(path),
    };
  }

  /** Generate a level unless it is already cached or being generated. */
  ensure(path: LevelPath): void {
    if (this.runs.has(pathKey(path)) || this.cache.read(path)) return;
    this.generate(path);
  }

  /** Redraw a level, discarding its cache and the cache of every level beneath it. */
  regenerate(path: LevelPath): void {
    this.cancelBeneath(path);
    this.cache.remove(path);
    this.emit({ type: "invalidated", key: pathKey(path) });
    this.generate(path);
  }

  cancel(path: LevelPath): void {
    this.runs.get(pathKey(path))?.abort.abort();
  }

  /** Stop every run on this level or beneath it. */
  private cancelBeneath(path: LevelPath): void {
    const key = pathKey(path);
    for (const [runKey, run] of this.runs) {
      if (runKey === key || key === "" || runKey.startsWith(`${key}/`)) {
        run.abort.abort();
        this.runs.delete(runKey);
      }
    }
  }

  private promptFor(path: LevelPath): { prompt: string; title: string } {
    if (path.length === 0) return { prompt: rootPrompt(), title: "Infinite Architecture: overview" };
    const ancestors: Diagram[] = [];
    for (let depth = 0; depth < path.length; depth++) {
      const ancestor = this.cache.read(path.slice(0, depth));
      if (!ancestor) throw new LevelError("The level above this one has not been generated yet.");
      ancestors.push(ancestor);
    }
    const target = ancestors[ancestors.length - 1]!.nodes.find((n) => n.id === path[path.length - 1]);
    if (!target) throw new LevelError(`The level above has no block "${path[path.length - 1]}".`);
    if (!target.expandable) throw new LevelError(`"${target.label}" has no further detail to show.`);
    return { prompt: childPrompt(ancestors, target), title: `Infinite Architecture: ${target.label}` };
  }

  private startRun(path: LevelPath, kind: Run["kind"], initial?: DiagramBody): Run {
    const key = pathKey(path);
    const run: Run = {
      kind,
      abort: new AbortController(),
      activity: "Starting Claude",
      draft: new DiagramDraft(
        this.repoRoot,
        (diagram) => {
          if (this.runs.get(key) === run) this.emit({ type: "diagram", key, diagram });
        },
        initial,
      ),
    };
    this.runs.set(key, run);
    this.errors.delete(key);
    return run;
  }

  private onActivity(path: LevelPath, run: Run) {
    const key = pathKey(path);
    return (text: string) => {
      run.activity = text;
      if (this.runs.get(key) === run) this.emit({ type: "activity", key, text });
    };
  }

  private generate(path: LevelPath): void {
    const key = pathKey(path);
    const { prompt, title } = this.promptFor(path);
    const head = readHead(this.repoRoot);
    const run = this.startRun(path, "generate");
    this.emitLevel(path);

    this.runner({
      repoRoot: this.repoRoot,
      prompt,
      title,
      draft: run.draft,
      model: this.model,
      signal: run.abort.signal,
      onActivity: this.onActivity(path, run),
    })
      .then((result) => {
        if (this.runs.get(key) !== run) return;
        const problems = run.draft.finished ? [] : run.draft.finish();
        if (problems.length > 0) {
          throw new Error(`Claude finished without a complete diagram: ${problems.join(" ")}`);
        }
        this.cache.write({
          version: 1,
          path,
          ...run.draft.snapshot(),
          meta: {
            generatedAt: new Date().toISOString(),
            commit: head?.commit ?? null,
            commitDate: head?.date ?? null,
            model: result.model,
            costUsd: result.costUsd,
            durationMs: result.durationMs,
            sessionId: result.sessionId,
          },
        });
      })
      .catch((err: unknown) => {
        if (this.runs.get(key) !== run) return;
        this.errors.set(key, run.abort.signal.aborted ? "Generation was cancelled." : errorMessage(err));
      })
      .finally(() => {
        if (this.runs.get(key) !== run) return;
        this.runs.delete(key);
        this.emitLevel(path);
      });
  }

  /** Send a user message to Claude about a level. Claude may answer, edit the level, or both. */
  chat(path: LevelPath, nodeId: string | null, message: string): void {
    const key = pathKey(path);
    const cached = this.cache.read(path);
    if (!cached) throw new LevelError("This level has not been generated yet.");
    if (this.runs.has(key)) throw new LevelError("Claude is already working on this level.");

    const before = bodyOf(cached);
    const selected = nodeId ? (before.nodes.find((n) => n.id === nodeId) ?? null) : null;
    const run = this.startRun(path, "chat", before);
    this.appendChat(path, { role: "user", text: message, at: new Date().toISOString() });
    this.emitLevel(path);

    const prompt = chatPrompt(before, selected, message);
    let replied = false;
    const attempt = (resume: string | null): Promise<AgentRunResult> =>
      this.runner({
        repoRoot: this.repoRoot,
        prompt: resume ? prompt : chatSeed(before) + prompt,
        title: `Infinite Architecture: chat about ${before.title}`,
        draft: run.draft,
        model: this.model,
        resume,
        signal: run.abort.signal,
        onActivity: this.onActivity(path, run),
        onText: () => {
          replied = true;
        },
      });

    attempt(cached.meta.sessionId)
      // The session that drew the level may be gone (transcripts are local and can be cleaned up).
      .catch((err: unknown) => {
        if (!cached.meta.sessionId || replied || run.draft.dirty || run.abort.signal.aborted) throw err;
        return attempt(null);
      })
      .then((result) => {
        if (this.runs.get(key) !== run) return;
        let reply = result.text || "Done.";
        if (run.draft.dirty) {
          const problems = run.draft.finished ? [] : run.draft.finish();
          if (problems.length === 0) {
            const after = run.draft.snapshot();
            this.cache.write({ ...cached, ...after, meta: { ...cached.meta, sessionId: result.sessionId } });
            // A block that no longer exists takes its more detailed levels with it.
            for (const node of before.nodes) {
              if (!after.nodes.some((n) => n.id === node.id)) this.cache.remove([...path, node.id]);
            }
          } else {
            reply += `\n\n_The changes to the diagram were not saved: ${problems.join(" ")}_`;
          }
        } else if (result.sessionId && result.sessionId !== cached.meta.sessionId) {
          this.cache.write({ ...cached, meta: { ...cached.meta, sessionId: result.sessionId } });
        }
        this.appendChat(path, { role: "assistant", text: reply, at: new Date().toISOString() });
      })
      .catch((err: unknown) => {
        if (this.runs.get(key) !== run) return;
        const text = run.abort.signal.aborted ? "_Cancelled._" : `_Something went wrong: ${errorMessage(err)}_`;
        this.appendChat(path, { role: "assistant", text, at: new Date().toISOString() });
      })
      .finally(() => {
        if (this.runs.get(key) !== run) return;
        this.runs.delete(key);
        this.emitLevel(path);
      });
  }

  private appendChat(path: LevelPath, message: ChatMessage): void {
    this.cache.writeChat(path, [...this.cache.readChat(path), message]);
    this.emit({ type: "chat", key: pathKey(path), message });
  }

  /** Abort everything; used on shutdown so no `claude` child process is left behind. */
  shutdown(): void {
    for (const run of this.runs.values()) run.abort.abort();
    this.runs.clear();
  }
}

function bodyOf(diagram: Diagram): DiagramBody {
  const { title, summary, direction, nodes, groups, edges } = diagram;
  return { title, summary, direction, nodes, groups, edges };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
