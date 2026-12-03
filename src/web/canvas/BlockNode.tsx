import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { memo } from "react";
import type { DiagramNode } from "../../shared/diagram.js";
import { BLOCK_HEIGHT, BLOCK_WIDTH, PALETTE } from "../theme.js";
import { Symbol } from "./Symbol.js";
import { shapeFor } from "./shapes.js";

export type BlockData = {
  block: DiagramNode;
  selected: boolean;
  /** The child diagram is already cached, so entering is instant. */
  cached: boolean;
  horizontal: boolean;
  onEnter: (id: string) => void;
};
export type BlockNodeType = Node<BlockData, "block">;

export const BlockNode = memo(function BlockNode({ data }: NodeProps<BlockNodeType>) {
  const { block, selected, cached, horizontal, onEnter } = data;
  const shape = shapeFor(block.kind, BLOCK_WIDTH, BLOCK_HEIGHT);
  const hue = PALETTE[block.color];
  const dashed = shape.dashed || block.external;

  return (
    <div
      className={`block${selected ? " is-selected" : ""}${block.external ? " is-external" : ""}${block.expandable ? " is-expandable" : ""}`}
      style={{ width: BLOCK_WIDTH, height: BLOCK_HEIGHT, ["--hue" as string]: hue }}
      title={block.expandable ? "Double-click to open this block's diagram" : undefined}
    >
      <svg className="block-shape" width={BLOCK_WIDTH} height={BLOCK_HEIGHT} viewBox={`0 0 ${BLOCK_WIDTH} ${BLOCK_HEIGHT}`}>
        <path className="block-outline" d={shape.outline} strokeDasharray={dashed ? "6 5" : undefined} />
        {shape.detail && <path className="block-detail" d={shape.detail} />}
      </svg>
      <div className="block-content" style={{ paddingLeft: 14 + shape.inset, paddingRight: 12 + shape.inset, paddingTop: shape.top ?? 0 }}>
        <Symbol kind={block.kind} size={48} />
        <div className="block-text">
          <div className="block-label">{block.label}</div>
          {block.subtitle && <div className="block-subtitle">{block.subtitle}</div>}
        </div>
      </div>
      {block.expandable && (
        <button
          className={`block-enter nodrag${cached ? " is-cached" : ""}`}
          title={cached ? "Open this block's diagram" : "Generate this block's diagram"}
          aria-label={`Open the diagram of ${block.label}`}
          onClick={(event) => {
            event.stopPropagation();
            onEnter(block.id);
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M11 4a7 7 0 110 14 7 7 0 010-14z M20 20l-4-4 M11 8v6 M8 11h6" />
          </svg>
        </button>
      )}
      {/* React Flow needs handles to attach edges to; the routed edge draws its own path. */}
      <Handle type="target" position={horizontal ? Position.Left : Position.Top} isConnectable={false} />
      <Handle type="source" position={horizontal ? Position.Right : Position.Bottom} isConnectable={false} />
    </div>
  );
});
