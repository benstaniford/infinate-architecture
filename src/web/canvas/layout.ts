import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import type { DiagramBody } from "../../shared/diagram.js";
import { BLOCK_HEIGHT, BLOCK_WIDTH } from "../theme.js";

export interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutedEdge {
  id: string;
  /** Polyline from the source block to the target block, in canvas coordinates. */
  points: [number, number][];
  label: Box | null;
}

export interface Layout {
  blocks: Box[];
  groups: Box[];
  edges: RoutedEdge[];
}

const elk = new ELK();

const LABEL_CHAR_WIDTH = 7.4;
const LABEL_HEIGHT = 20;

/** Position every block, group and arrow of a diagram. Blocks keep the order Claude added them in. */
export async function layoutDiagram(body: DiagramBody): Promise<Layout> {
  const leaf = (id: string): ElkNode => ({ id, width: BLOCK_WIDTH, height: BLOCK_HEIGHT });
  const groupIds = new Set(body.groups.map((g) => g.id));

  const children: ElkNode[] = [];
  const groupNodes = new Map<string, ElkNode>();
  for (const group of body.groups) {
    const node: ElkNode = {
      id: group.id,
      children: [],
      layoutOptions: { "elk.padding": "[top=46,left=22,bottom=22,right=22]" },
    };
    groupNodes.set(group.id, node);
  }
  // Emit groups at the position of their first member so model order stays meaningful.
  const placed = new Set<string>();
  for (const node of body.nodes) {
    const group = node.group && groupIds.has(node.group) ? groupNodes.get(node.group)! : null;
    if (!group) {
      children.push(leaf(node.id));
    } else {
      group.children!.push(leaf(node.id));
      if (!placed.has(group.id)) {
        placed.add(group.id);
        children.push(group);
      }
    }
  }

  const edges: ElkExtendedEdge[] = body.edges.map((edge) => ({
    id: edge.id,
    sources: [edge.from],
    targets: [edge.to],
    labels: edge.label
      ? [{ id: `${edge.id}#label`, text: edge.label, width: edge.label.length * LABEL_CHAR_WIDTH + 14, height: LABEL_HEIGHT }]
      : [],
  }));

  // Before any arrow exists there is nothing to layer, and a layered layout would put every
  // block in one long row. Pack the blocks into a compact grid until the first arrow arrives.
  const packing = body.edges.length === 0;
  const packed = {
    "elk.algorithm": "rectpacking",
    "elk.aspectRatio": "1.7",
    "elk.spacing.nodeNode": "36",
  };
  if (packing) {
    for (const group of groupNodes.values()) Object.assign(group.layoutOptions!, packed);
  }

  const graph: ElkNode = {
    id: "root",
    children,
    edges,
    layoutOptions: {
      ...(packing
        ? packed
        : {
            "elk.algorithm": "layered",
            "elk.direction": body.direction === "LR" ? "RIGHT" : "DOWN",
            "elk.hierarchyHandling": "INCLUDE_CHILDREN",
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.layered.spacing.nodeNodeBetweenLayers": "44",
            "elk.layered.spacing.edgeNodeBetweenLayers": "22",
            "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
            "elk.spacing.nodeNode": "34",
            "elk.spacing.edgeNode": "22",
            "elk.spacing.edgeEdge": "14",
            "elk.spacing.edgeLabel": "5",
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
            "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
            "elk.layered.mergeEdges": "false",
          }),
      "elk.json.shapeCoords": "ROOT",
      "elk.json.edgeCoords": "ROOT",
    },
  };

  const result = await elk.layout(graph);
  const box = (n: ElkNode): Box => ({ id: n.id, x: n.x ?? 0, y: n.y ?? 0, width: n.width ?? 0, height: n.height ?? 0 });

  const blocks: Box[] = [];
  const groups: Box[] = [];
  for (const child of result.children ?? []) {
    if (groupIds.has(child.id)) {
      groups.push(box(child));
      for (const inner of child.children ?? []) blocks.push(box(inner));
    } else {
      blocks.push(box(child));
    }
  }

  // With INCLUDE_CHILDREN, ELK may hand an edge back on the group that contains both its ends.
  const routed: ElkExtendedEdge[] = [...(result.edges ?? [])];
  for (const child of result.children ?? []) routed.push(...(child.edges ?? []));

  return {
    blocks,
    groups,
    edges: routed.map((edge) => {
      const points: [number, number][] = [];
      for (const section of edge.sections ?? []) {
        points.push([section.startPoint.x, section.startPoint.y]);
        for (const bend of section.bendPoints ?? []) points.push([bend.x, bend.y]);
        points.push([section.endPoint.x, section.endPoint.y]);
      }
      const label = edge.labels?.[0];
      return {
        id: edge.id,
        points,
        label: label ? { id: label.id ?? edge.id, x: label.x ?? 0, y: label.y ?? 0, width: label.width ?? 0, height: label.height ?? 0 } : null,
      };
    }),
  };
}

/** An SVG path through `points` with rounded corners. */
export function roundedPath(points: [number, number][], radius = 10): string {
  if (points.length < 2) return "";
  const [first, ...rest] = points;
  let d = `M ${first![0]} ${first![1]}`;
  for (let i = 0; i < rest.length; i++) {
    const [x, y] = rest[i]!;
    const next = rest[i + 1];
    if (!next) {
      d += ` L ${x} ${y}`;
      continue;
    }
    const [px, py] = i === 0 ? first! : rest[i - 1]!;
    const inLen = Math.hypot(x - px, y - py);
    const outLen = Math.hypot(next[0] - x, next[1] - y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 0.5) {
      d += ` L ${x} ${y}`;
      continue;
    }
    const ax = x - ((x - px) / inLen) * r;
    const ay = y - ((y - py) / inLen) * r;
    const bx = x + ((next[0] - x) / outLen) * r;
    const by = y + ((next[1] - y) / outLen) * r;
    d += ` L ${ax} ${ay} Q ${x} ${y} ${bx} ${by}`;
  }
  return d;
}
