import type { Node, NodeProps } from "@xyflow/react";
import { memo } from "react";
import type { DiagramGroup } from "../../shared/diagram.js";
import { PALETTE } from "../theme.js";

export type GroupData = { group: DiagramGroup; width: number; height: number };
export type GroupNodeType = Node<GroupData, "group">;

/** A labelled boundary drawn behind the blocks it contains. */
export const GroupNode = memo(function GroupNode({ data }: NodeProps<GroupNodeType>) {
  return (
    <div className="group" style={{ width: data.width, height: data.height, ["--hue" as string]: PALETTE[data.group.color] }}>
      <div className="group-label">{data.group.label}</div>
    </div>
  );
});
