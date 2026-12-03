import { describe, expect, it } from "vitest";
import { staleness } from "../src/server/git.js";
import type { DiagramMeta } from "../src/shared/diagram.js";

const now = new Date("2026-12-20T12:00:00Z");
const meta = (over: Partial<DiagramMeta>): DiagramMeta => ({
  generatedAt: "2026-12-19T00:00:00Z",
  commit: "aaa",
  commitDate: "2026-12-01T00:00:00Z",
  model: null,
  costUsd: null,
  durationMs: null,
  sessionId: null,
  ...over,
});

describe("staleness", () => {
  it("is stale when the commit it was built from is over 10 days old and HEAD has moved on", () => {
    expect(staleness(meta({}), { commit: "bbb", date: "2026-12-19T00:00:00Z" }, now)).toEqual({ stale: true, ageDays: 19 });
  });

  it("is not stale while HEAD is still the commit it was built from, however old", () => {
    expect(staleness(meta({}), { commit: "aaa", date: "2026-12-01T00:00:00Z" }, now).stale).toBe(false);
  });

  it("is not stale within 10 days even if HEAD has moved", () => {
    const fresh = meta({ commitDate: "2026-12-12T00:00:00Z" });
    expect(staleness(fresh, { commit: "bbb", date: "2026-12-19T00:00:00Z" }, now)).toEqual({ stale: false, ageDays: 8 });
  });

  it("uses exactly-more-than-10-days as the threshold", () => {
    const head = { commit: "bbb", date: "2026-12-19T00:00:00Z" };
    expect(staleness(meta({ commitDate: "2026-12-10T12:00:00Z" }), head, now).stale).toBe(false); // 10 days
    expect(staleness(meta({ commitDate: "2026-12-09T12:00:00Z" }), head, now).stale).toBe(true); // 11 days
  });

  it("falls back to the generation date outside git", () => {
    const noGit = meta({ commit: null, commitDate: null, generatedAt: "2026-12-01T00:00:00Z" });
    expect(staleness(noGit, null, now).stale).toBe(true);
    expect(staleness(meta({ commit: null, commitDate: null }), null, now).stale).toBe(false);
  });
});
