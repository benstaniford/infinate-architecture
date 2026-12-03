import { describe, expect, it } from "vitest";
import type { AgentRunner } from "../src/server/agent.js";
import { LevelError, Levels } from "../src/server/levels.js";
import type { ServerEvent } from "../src/shared/protocol.js";
import { node, tempRepo } from "./helpers.js";

/** A runner that draws a fixed two-block diagram, or does whatever `script` says. */
function runner(script?: AgentRunner): AgentRunner {
  return (
    script ??
    (async (opts) => {
      opts.onActivity("drawing");
      opts.draft.setDiagram({ title: "Title", summary: "Summary" });
      opts.draft.addNode(node("a"));
      opts.draft.addNode(node("b", { expandable: false }));
      opts.draft.addEdge({ from: "a", to: "b" });
      opts.draft.finish();
      return { sessionId: "s1", model: "m", costUsd: 0.01, durationMs: 5, text: "ok" };
    })
  );
}

/** Resolves once the level at `key` next settles (a "level" event that is not generating or chatting). */
function settled(levels: Levels, key: string): Promise<void> {
  return new Promise((resolve) => {
    const off = levels.subscribe((e) => {
      if (e.type === "level" && e.key === key && e.state.status !== "generating" && !e.state.chatting) {
        off();
        resolve();
      }
    });
  });
}

async function generated(levels: Levels, path: string[]): Promise<void> {
  const done = settled(levels, path.join("/"));
  levels.ensure(path);
  await done;
}

describe("Levels", () => {
  it("generates the root, streams it live and caches it", async () => {
    const levels = new Levels(tempRepo(), runner(), null);
    const events: ServerEvent[] = [];
    levels.subscribe((e) => events.push(e));
    expect(levels.getState([]).status).toBe("missing");
    await generated(levels, []);

    expect(events.filter((e) => e.type === "diagram").length).toBe(4);
    expect(events.some((e) => e.type === "activity" && e.text === "drawing")).toBe(true);
    const state = levels.getState([]);
    expect(state.status).toBe("ready");
    expect(state.diagram?.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(state.meta?.sessionId).toBe("s1");
    expect(state.breadcrumb).toEqual([{ path: [], title: "Title" }]);
  });

  it("does not regenerate a cached level", async () => {
    let calls = 0;
    const base = runner();
    const levels = new Levels(tempRepo(), (o) => (calls++, base(o)), null);
    await generated(levels, []);
    levels.ensure([]);
    expect(calls).toBe(1);
  });

  it("only drills into expandable blocks of a generated parent", async () => {
    const levels = new Levels(tempRepo(), runner(), null);
    expect(() => levels.ensure(["a"])).toThrow(LevelError);
    await generated(levels, []);
    expect(() => levels.ensure(["b"])).toThrow(/no further detail/);
    expect(() => levels.ensure(["zzz"])).toThrow(/no block/);
    await generated(levels, ["a"]);
    expect(levels.getState([]).cachedChildren).toEqual(["a"]);
    expect(levels.getState(["a"]).breadcrumb.map((b) => b.title)).toEqual(["Title", "a"]);
  });

  it("regenerating a level invalidates every level beneath it", async () => {
    const levels = new Levels(tempRepo(), runner(), null);
    await generated(levels, []);
    await generated(levels, ["a"]);
    await generated(levels, ["a", "a"]);

    const done = settled(levels, "");
    levels.regenerate([]);
    expect(levels.getState([]).status).toBe("generating");
    expect(levels.cache.read(["a"])).toBeNull();
    expect(levels.cache.read(["a", "a"])).toBeNull();
    await done;
    expect(levels.getState([]).status).toBe("ready");
    expect(levels.getState([]).cachedChildren).toEqual([]);
  });

  it("reports a run that ends without a valid diagram as an error, and caches nothing", async () => {
    const levels = new Levels(
      tempRepo(),
      runner(async (opts) => {
        opts.draft.addNode(node("only"));
        return { sessionId: null, model: null, costUsd: null, durationMs: null, text: "" };
      }),
      null,
    );
    await generated(levels, []);
    const state = levels.getState([]);
    expect(state.status).toBe("error");
    expect(state.error).toMatch(/without a complete diagram/);
    expect(levels.cache.read([])).toBeNull();
  });

  it("cancelling a run leaves the level uncached", async () => {
    const levels = new Levels(
      tempRepo(),
      runner(
        (opts) =>
          new Promise((_, reject) => {
            opts.signal.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
      null,
    );
    const done = settled(levels, "");
    levels.ensure([]);
    levels.cancel([]);
    await done;
    expect(levels.getState([])).toMatchObject({ status: "error", error: "Generation was cancelled." });
  });

  it("chat can edit a level; removing a block drops the levels beneath that block", async () => {
    let chat = false;
    const base = runner();
    const levels = new Levels(
      tempRepo(),
      async (opts) => {
        if (!chat) return base(opts);
        expect(opts.resume).toBe("s1");
        opts.draft.removeNode("a");
        opts.draft.addNode(node("c"));
        opts.draft.addEdge({ from: "c", to: "b" });
        opts.draft.finish();
        return { sessionId: "s2", model: "m", costUsd: 0, durationMs: 1, text: "Replaced a with c." };
      },
      null,
    );
    await generated(levels, []);
    await generated(levels, ["a"]);
    chat = true;
    const done = settled(levels, "");
    levels.chat([], "a", "replace a with c");
    expect(levels.getState([]).chatting).toBe(true);
    await done;

    const state = levels.getState([]);
    expect(state.diagram?.nodes.map((n) => n.id)).toEqual(["b", "c"]);
    expect(state.meta?.sessionId).toBe("s2");
    expect(state.chat.map((m) => [m.role, m.text])).toEqual([
      ["user", "replace a with c"],
      ["assistant", "Replaced a with c."],
    ]);
    expect(levels.cache.read(["a"])).toBeNull();
  });

  it("chat falls back to a fresh session when the original cannot be resumed", async () => {
    const resumes: (string | null | undefined)[] = [];
    let chat = false;
    const base = runner();
    const levels = new Levels(
      tempRepo(),
      async (opts) => {
        if (!chat) return base(opts);
        resumes.push(opts.resume);
        if (opts.resume) throw new Error("No conversation found");
        expect(opts.prompt).toMatch(/currently on screen/);
        opts.onText?.("An answer.");
        return { sessionId: "s9", model: "m", costUsd: 0, durationMs: 1, text: "An answer." };
      },
      null,
    );
    await generated(levels, []);
    chat = true;
    const done = settled(levels, "");
    levels.chat([], null, "what is this?");
    await done;
    expect(resumes).toEqual(["s1", null]);
    expect(levels.getState([]).chat.at(-1)?.text).toBe("An answer.");
    expect(levels.getState([]).meta?.sessionId).toBe("s9");
  });

  it("chat edits that leave the diagram invalid are discarded", async () => {
    let chat = false;
    const base = runner();
    const levels = new Levels(
      tempRepo(),
      async (opts) => {
        if (!chat) return base(opts);
        opts.draft.removeNode("b");
        return { sessionId: "s1", model: "m", costUsd: 0, durationMs: 1, text: "Removed b." };
      },
      null,
    );
    await generated(levels, []);
    chat = true;
    const done = settled(levels, "");
    levels.chat([], null, "remove b");
    await done;
    expect(levels.getState([]).diagram?.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(levels.getState([]).chat.at(-1)?.text).toMatch(/were not saved/);
  });
});
