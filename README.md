# Infinite Architecture

Infinitely zoomable architecture diagrams of any code repository, drawn by an embedded Claude session.

![Infinite Architecture showing its own top-level diagram, with the Web App block selected](docs/screenshot.png)

Run it in a repository and it opens a diagram of the whole system. Double-click any block to open a more detailed diagram of what is inside it, and keep going down. Each level is drawn once, on demand, and cached.

## Requirements

- Node.js 20 or later
- [Claude Code](https://claude.com/claude-code) installed and signed in. The embedded session runs your own `claude` binary, so it authenticates exactly as your terminal does (login, API key or cloud provider).

## Use

```bash
npm install
npm run build
npm link            # once, to put `infarch` on your PATH

cd /path/to/some/repository
infarch
```

`infarch` starts a local server on `http://localhost:4747` (or the next free port) and opens your browser. The top-level diagram starts drawing straight away; blocks appear as Claude adds them, with a status line showing what it is reading.

| Action | How |
|---|---|
| Pan | Drag the canvas |
| Zoom | Scroll, or pinch |
| See a block's description and source files | Click it |
| Open a block's own diagram | Double-click it, or click its magnifier |
| Go back up | Breadcrumb, or `Esc` |
| Redraw a level | **Regenerate**. This also discards the cached levels beneath it |
| Ask a question or change the diagram | The chat box in the side panel |

A filled magnifier means that block's diagram is already cached and opens instantly.

### Options

```
infarch [directory] [options]

  --port <n>       Port to listen on (default 4747, or the next free port)
  --model <name>   Claude model to use (default: your Claude Code default)
  --editor <cmd>   Command for opening source files, e.g. "code -g {file}:{line}"
                   or "mvim --remote-silent +{line} {file}" (default: $INFARCH_EDITOR,
                   else the system's default handler)
  --no-open        Do not open the browser
  --fake           Use a scripted fake agent instead of Claude
```

## What Claude can do

The embedded session is read-only. It has `Read`, `Glob` and `Grep` on the repository and the diagram tools, and nothing else: no shell, no file writes, no web access, none of your own MCP servers or skills. Anything not pre-approved is denied without prompting, including reads outside the repository.

## The cache

Diagrams are stored in `.infinite-architecture/` in the repository you ran it from, as a directory tree that mirrors the hierarchy:

```
.infinite-architecture/root/diagram.json
.infinite-architecture/root/children/<block>/diagram.json
.infinite-architecture/root/children/<block>/children/<block>/diagram.json
```

Commit the directory to share diagrams with your team, or add it to `.gitignore`. Deleting a directory discards that level and everything beneath it, which is all **Regenerate** does before redrawing.

A level shows **May be stale** when the commit it was built from is more than 10 days old and the repository has moved on from that commit. Nothing regenerates on its own.

## Development

```bash
npm run dev -- /path/to/repo --fake   # API server + Vite, with the scripted agent
npm test                              # unit tests
npm run e2e                           # builds, then drives the app in Chrome with the fake agent
npm run typecheck
npx tsx scripts/probe.ts              # one-turn check of the embedded session's auth, tools and MCP servers
node scripts/generate-art.mjs         # regenerate artwork with the krea2-image skill (see the script header)
```

See [CLAUDE.md](CLAUDE.md) for how the code is organised.
