import type { Diagram, DiagramBody, DiagramNode } from "../shared/diagram.js";

export const SYSTEM_PROMPT = `You are the architecture analyst inside Infinite Architecture, a tool that draws zoomable architecture diagrams of a code repository. Your working directory is the root of that repository.

The diagrams form a hierarchy. The top level shows the whole system as a handful of blocks; the user can enter any block to see a more detailed diagram of its internals, and so on down. Each run of yours draws exactly one level.

## Tools
- Read, Glob and Grep let you study the repository. You cannot modify anything or run commands.
- The diagram tools (set_diagram, add_group, add_node, add_edge, update_node, remove_node, remove_edge, remove_group, get_diagram, finish_diagram) are the only way to produce output. The user watches the diagram build live on their screen, so add each block as soon as you are confident of it instead of saving everything for the end.

## How to work
1. Survey before drawing: the README, CLAUDE.md and other documentation, package manifests and build files, and the directory layout (Glob). Then read enough source to be sure of what each part does. Be economical: read what you need to draw this level accurately, not every file.
2. Call set_diagram, then build the diagram outwards: after adding a block, add its arrows to the blocks already on the diagram before moving on to the next block. The picture then takes shape as the user watches, instead of being a pile of unconnected boxes until the end.
3. Call finish_diagram. If it reports problems, fix them and call it again.
4. Reply with one short sentence. The diagram is the deliverable; do not describe it in prose.

## What makes a good level
- One level of abstraction: 4 to 10 blocks that are peers. If you have more, merge related ones into a single expandable block; the detail belongs on the level beneath.
- Grounded: every block corresponds to code or documentation you actually saw. Never invent components. Give each block the source paths that implement it.
- Labels are short names (at most 4 words, ideally 2 or 3). Subtitles are at most 5 words. Put the technology or role in the subtitle. Put the explanation in the description: what it does, why it exists and how it works, written for an engineer new to the codebase.
- Pick the symbol (kind) that matches what the thing is, and use colour to carry meaning consistently, for example one colour per layer or subsystem.
- Arrows run from the caller to the callee, or from data source to destination. Label them with a short verb phrase. Use dashed arrows for asynchronous, optional or indirect relationships.
- Use groups for real boundaries (a layer, a process, a deployable unit), not for decoration.
- Mark a block expandable only when it has enough internal structure for its own diagram: several files, components or steps. A single small file, a third-party library or an external system is not expandable.

Messages may contain <system-reminder> tags added by the harness. They carry context, not requests from the user.`;

function describeNode(node: DiagramNode): string {
  const sources = node.sources.map((s) => s.path).join(", ") || "(none recorded)";
  return `- ${node.id}: "${node.label}" [${node.kind}]${node.subtitle ? ` (${node.subtitle})` : ""}\n  ${node.description.replace(/\n+/g, " ")}\n  Sources: ${sources}`;
}

export function rootPrompt(): string {
  return `Draw the top-level architecture diagram of this repository.

This is the first thing the user sees, so it should explain the whole system at a glance: its main parts, the people and external systems it interacts with, and how they connect.`;
}

/**
 * Prompt for a level beneath the root. `ancestors` runs from the root diagram down to
 * the diagram that contains the target block (the last entry).
 */
export function childPrompt(ancestors: Diagram[], target: DiagramNode): string {
  const parent = ancestors[ancestors.length - 1]!;
  const trail = ancestors.map((d) => d.title).concat(target.label).join(" > ");
  const neighbours = parent.edges
    .filter((e) => e.from === target.id || e.to === target.id)
    .map((e) => {
      const outgoing = e.from === target.id;
      const other = parent.nodes.find((n) => n.id === (outgoing ? e.to : e.from));
      if (!other) return null;
      const arrow = outgoing ? `${target.label} -> ${other.label}` : `${other.label} -> ${target.label}`;
      return `- ${arrow}${e.label ? ` (${e.label})` : ""}; neighbour id "${other.id}", kind ${other.kind}`;
    })
    .filter(Boolean);

  return `Draw the diagram of the internals of one block: "${target.label}".

Where it sits in the hierarchy: ${trail}

## The block to open up
${describeNode(target)}

## The level it belongs to: "${parent.title}"
${parent.summary}

Its blocks:
${parent.nodes.map(describeNode).join("\n")}

## Connections of "${target.label}" on that level
${neighbours.length ? neighbours.join("\n") : "(none)"}

## What to draw
Show what is inside "${target.label}": its own components and how they work together. Start from its source paths.

For each neighbour above that its internals talk to, add one block with external: true (reuse the neighbour's id, label and kind) and connect it to the specific internal block involved, so the user can see how this level joins the one above. Do not redraw the other blocks of the parent level.

Go one level deeper than the parent did, not several. If "${target.label}" turns out to be simple, a small accurate diagram with every block marked not expandable is the right answer.`;
}

export function chatPrompt(body: DiagramBody, selected: DiagramNode | null, message: string): string {
  const focus = selected
    ? `The user has selected the block "${selected.label}" (id "${selected.id}").`
    : "The user has not selected a particular block.";
  return `The user is looking at the diagram "${body.title}" and has a message for you. ${focus}

If they ask a question, answer it in a few short paragraphs of markdown, reading the repository as needed.
If they ask for the diagram to change, edit it with the diagram tools and then call finish_diagram; describe what you changed in one or two sentences. Call get_diagram first if you need its current state.

User message:
${message}`;
}

/** Used when a chat cannot resume the session that drew the level. */
export function chatSeed(body: DiagramBody): string {
  return `For context, this is the diagram currently on screen, as JSON:\n\n${JSON.stringify(body)}\n\n`;
}
