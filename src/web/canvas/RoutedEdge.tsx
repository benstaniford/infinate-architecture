import { BaseEdge, type Edge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import { memo } from "react";
import { type Box, roundedPath } from "./layout.js";

export type RoutedData = { points: [number, number][]; label: Box | null; text?: string; dashed: boolean };
export type RoutedEdgeType = Edge<RoutedData, "routed">;

/** An arrow that follows the route the layout engine computed, rather than React Flow's own. */
export const RoutedEdge = memo(function RoutedEdge({ id, data, markerEnd, sourceX, sourceY, targetX, targetY }: EdgeProps<RoutedEdgeType>) {
  const points = data?.points.length ? data.points : ([[sourceX, sourceY], [targetX, targetY]] as [number, number][]);
  return (
    <>
      <BaseEdge
        id={id}
        path={roundedPath(points)}
        markerEnd={markerEnd}
        className={`arrow${data?.dashed ? " is-dashed" : ""}`}
        interactionWidth={0}
      />
      {data?.label && data.text && (
        <EdgeLabelRenderer>
          <div
            className="arrow-label"
            style={{ transform: `translate(${data.label.x}px, ${data.label.y}px)`, width: data.label.width, height: data.label.height }}
          >
            {data.text}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
