import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  getViewportForBounds,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiagramBody } from "../../shared/diagram.js";
import { BLOCK_HEIGHT, BLOCK_WIDTH, PALETTE } from "../theme.js";
import { BlockNode, type BlockNodeType } from "./BlockNode.js";
import { GroupNode, type GroupNodeType } from "./GroupNode.js";
import { RoutedEdge, type RoutedEdgeType } from "./RoutedEdge.js";
import { type Layout, layoutDiagram } from "./layout.js";

const nodeTypes = { block: BlockNode, group: GroupNode };
const edgeTypes = { routed: RoutedEdge };
const ARROW = "#7c879b";
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
/** A freshly fitted diagram is never magnified beyond this, so small levels do not look oversized. */
const FIT_MAX_ZOOM = 1.15;
const ENTER_MS = 380;
/** Room left around a fitted diagram; more at the bottom, where the minimap and status line sit. */
const FIT_PADDING = { x: "56px", top: "44px", bottom: "118px" } as const;

/** The rectangle that contains everything the layout placed. */
function boundsOf(layout: Layout): { x: number; y: number; width: number; height: number } | null {
  const boxes = [...layout.blocks, ...layout.groups];
  for (const edge of layout.edges) {
    for (const [x, y] of edge.points) boxes.push({ id: edge.id, x, y, width: 0, height: 0 });
    if (edge.label) boxes.push(edge.label);
  }
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

interface Props {
  diagram: DiagramBody;
  /** While true the view keeps re-fitting as blocks arrive, until the user moves it. */
  live: boolean;
  selectedId: string | null;
  cachedChildren: string[];
  onSelect: (id: string | null) => void;
  onEnter: (id: string) => void;
}

function Canvas({ diagram, live, selectedId, cachedChildren, onSelect, onEnter }: Props) {
  const flow = useReactFlow();
  const [layout, setLayout] = useState<Layout | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const userMoved = useRef(false);
  const fitted = useRef(false);
  const sequence = useRef(0);

  // Lay out again whenever the structure changes; a slow result never overwrites a newer one.
  const structure = useMemo(
    () =>
      JSON.stringify([
        diagram.direction,
        diagram.groups.map((g) => g.id),
        diagram.nodes.map((n) => [n.id, n.group]),
        diagram.edges.map((e) => [e.id, e.label]),
      ]),
    [diagram],
  );
  useEffect(() => {
    const run = ++sequence.current;
    void layoutDiagram(diagram).then((next) => {
      if (run === sequence.current) setLayout(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `structure` captures what affects layout
  }, [structure]);

  // Zoom into the block, then switch level, so entering reads as one continuous zoom.
  const enter = useCallback(
    (id: string) => {
      const box = layout?.blocks.find((b) => b.id === id);
      if (!box) return onEnter(id);
      void flow.fitBounds(box, { duration: ENTER_MS, padding: "16px" });
      window.setTimeout(() => onEnter(id), ENTER_MS - 60);
    },
    [flow, layout, onEnter],
  );

  const horizontal = diagram.direction !== "TB";
  const nodes = useMemo<(BlockNodeType | GroupNodeType)[]>(() => {
    if (!layout) return [];
    const groups: GroupNodeType[] = layout.groups.flatMap((box) => {
      const group = diagram.groups.find((g) => g.id === box.id);
      if (!group) return [];
      return [{
        id: `group:${box.id}`,
        type: "group" as const,
        position: { x: box.x, y: box.y },
        width: box.width,
        height: box.height,
        zIndex: 0,
        selectable: false,
        focusable: false,
        data: { group, width: box.width, height: box.height },
      }];
    });
    const blocks: BlockNodeType[] = layout.blocks.flatMap((box) => {
      const block = diagram.nodes.find((n) => n.id === box.id);
      if (!block) return [];
      return [{
        id: box.id,
        type: "block" as const,
        position: { x: box.x, y: box.y },
        width: BLOCK_WIDTH,
        height: BLOCK_HEIGHT,
        zIndex: 2,
        data: { block, selected: box.id === selectedId, cached: cachedChildren.includes(box.id), horizontal, onEnter: enter },
      }];
    });
    return [...groups, ...blocks];
  }, [layout, diagram, selectedId, cachedChildren, horizontal, enter]);

  const edges = useMemo<RoutedEdgeType[]>(() => {
    if (!layout) return [];
    const present = new Set(layout.blocks.map((b) => b.id));
    return layout.edges.flatMap((routed) => {
      const edge = diagram.edges.find((e) => e.id === routed.id);
      if (!edge || !present.has(edge.from) || !present.has(edge.to)) return [];
      return [{
        id: edge.id,
        type: "routed" as const,
        source: edge.from,
        target: edge.to,
        zIndex: 1,
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, color: ARROW, width: 16, height: 16 },
        data: { points: routed.points, label: routed.label, text: edge.label, dashed: edge.style === "dashed" },
      }];
    });
  }, [layout, diagram]);

  // Fit on the first layout, and keep fitting while the diagram is still being drawn.
  // The viewport is computed from the layout itself, so it never lags behind new blocks.
  useEffect(() => {
    const bounds = layout && boundsOf(layout);
    const element = container.current;
    if (!bounds || !element) return;
    if (fitted.current && (!live || userMoved.current)) return;
    const first = !fitted.current;
    fitted.current = true;
    const viewport = getViewportForBounds(bounds, element.clientWidth, element.clientHeight, MIN_ZOOM, FIT_MAX_ZOOM, FIT_PADDING);
    void flow.setViewport(viewport, { duration: first ? 0 : 450 });
  }, [layout, live, flow]);

  return (
    <ReactFlow
      ref={container}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      forceColorMode="dark"
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      zoomOnDoubleClick={false}
      deleteKeyCode={null}
      proOptions={{ hideAttribution: true }}
      onNodeClick={(_, node) => {
        if (node.type === "block") onSelect(node.id);
      }}
      onNodeDoubleClick={(_, node) => {
        if (node.type === "block" && (node as BlockNodeType).data.block.expandable) enter(node.id);
      }}
      onPaneClick={() => onSelect(null)}
      onMoveStart={(event) => {
        // `event` is null for moves made by fitView and fitBounds; only real gestures count.
        if (event) userMoved.current = true;
      }}
    >
      <Background variant={BackgroundVariant.Dots} gap={26} size={1.4} color="#232b3a" />
      <Controls showInteractive={false} position="bottom-right" />
      <MiniMap
        pannable
        zoomable
        position="bottom-left"
        style={{ width: 132, height: 84 }}
        bgColor="#0f131b"
        maskColor="rgba(8, 10, 15, 0.72)"
        nodeBorderRadius={6}
        nodeColor={(node) => (node.type === "block" ? PALETTE[(node as BlockNodeType).data.block.color] : "transparent")}
        nodeStrokeColor={(node) => (node.type === "group" ? "#3a465c" : "transparent")}
      />
    </ReactFlow>
  );
}

/** The pannable, zoomable diagram of one level. Remount (via `key`) when the level changes. */
export function DiagramCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
