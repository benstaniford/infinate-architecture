# Infinite Architecture

A local web app that draws zoomable architecture diagrams of a repository. A Node server embeds a Claude session (Claude Agent SDK) which draws each diagram level through an in-process MCP server; a React app renders it. See `README.md` for what it does from the user's side.

## Layout

- `src/shared/` — the contract between server and browser. `diagram.ts` holds the zod schemas for a diagram level (blocks, groups, arrows, the symbol kinds and the colour palette names). `protocol.ts` holds the HTTP and SSE types.
- `src/server/`
  - `cli.ts` — the `infarch` entry point: parses arguments, starts the server, opens the browser.
  - `app.ts` — Hono routes: `/api/level*`, `/api/open`, `/api/events` (SSE), and the built web app.
  - `levels.ts` — owns the hierarchy: reads the cache, starts and cancels runs, publishes events. Most behaviour lives here.
  - `agent.ts` — one read-only Claude session (`query()`), and the mapping from its tool calls to the status line.
  - `mcp.ts` — the `diagram` MCP tools. One server instance per run, bound to that run's draft.
  - `draft.ts` — the diagram being built; validates every mutation and reports problems in words Claude can act on.
  - `prompts.ts` — the system prompt and the root, child and chat prompts.
  - `cache.ts` — `.infinite-architecture/` on disk. The directory tree mirrors the hierarchy, so removing a level's directory removes everything beneath it.
  - `git.ts` — HEAD lookup and the staleness rule.
  - `fakeAgent.ts` — a scripted stand-in for Claude, used by `--fake` and the end-to-end test.
- `src/web/` — React + React Flow. `canvas/layout.ts` runs ELK and returns absolute positions and routed arrow paths; `canvas/shapes.ts` draws the symbol outline for each kind; `useLevel.ts` follows one level's state over SSE.
- `test/` — Vitest unit tests. `e2e/` — Playwright against the built app with the fake agent.

## Rules worth knowing

- The embedded session must stay read-only. In `agent.ts`, `tools` is what restricts the built-ins; `allowedTools` only pre-approves, so never rely on it alone. `scripts/probe.ts` prints what a session was actually given.
- A level is written to the cache only when `finish_diagram` succeeds. A run that ends without a valid diagram is an error, never a partial cache entry.
- Blocks are never positioned by Claude. ELK lays everything out; `considerModelOrder` keeps blocks in the order they were added so the picture stays stable during a live build.
- The symbol artwork is opaque raster (generated with the krea2-image skill), drawn as a tile on the block's surface. Colour comes from the block outline, not the art. Zoom is capped at 4x so the tiles stay sharp. `canvas/glyphs.tsx` is the fallback when an image is missing.
- The app is dark theme only.
- The server binds to loopback and rejects other `Host` and `Origin` values. `/api/open` only opens paths inside the repository.

## Commands

- `npm run dev -- <repo> --fake` — develop the UI without spending tokens
- `npm test`, `npm run typecheck`, `npm run e2e`
- `npm run build` — Vite build to `dist/web`, esbuild bundle to `dist/server/cli.js`
