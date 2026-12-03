import type { NodeKind } from "../../shared/diagram.js";

export interface Shape {
  /** Closed outline, filled and stroked. */
  outline: string;
  /** Extra strokes drawn over the fill (a cylinder's lid, a window's title bar). */
  detail?: string;
  /** Horizontal space the outline takes from each side, so content stays inside it. */
  inset: number;
  /** Space the outline takes from the top (a folder tab, a window bar). */
  top?: number;
  dashed?: boolean;
}

const rounded = (w: number, h: number, r: number, x = 0, y = 0) =>
  `M${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x + r} Q${x},${y + h} ${x},${y + h - r} V${y + r} Q${x},${y} ${x + r},${y} Z`;

/** The block-diagram symbol for each kind, as SVG paths in a w by h box. */
export function shapeFor(kind: NodeKind, w: number, h: number): Shape {
  switch (kind) {
    case "actor":
      return { outline: rounded(w, h, h / 2), inset: 10 };
    case "database":
    case "cache": {
      const ry = 10;
      return {
        outline: `M0,${ry} A${w / 2},${ry} 0 0 1 ${w},${ry} V${h - ry} A${w / 2},${ry} 0 0 1 0,${h - ry} Z`,
        detail: `M0,${ry} A${w / 2},${ry} 0 0 0 ${w},${ry}`,
        inset: 2,
        top: 8,
      };
    }
    case "queue": {
      const rx = 13;
      return {
        outline: `M${rx},0 H${w - rx} A${rx},${h / 2} 0 0 1 ${w - rx},${h} H${rx} A${rx},${h / 2} 0 0 1 ${rx},0 Z`,
        detail: `M${w - rx},0 A${rx},${h / 2} 0 0 0 ${w - rx},${h}`,
        inset: 12,
      };
    }
    case "api":
      return { outline: `M20,0 H${w - 20} L${w},${h / 2} L${w - 20},${h} H20 L0,${h / 2} Z`, inset: 16 };
    case "decision":
      return { outline: `M34,0 H${w - 34} L${w},${h / 2} L${w - 34},${h} H34 L0,${h / 2} Z`, inset: 24 };
    case "process":
      return { outline: `M18,0 H${w} L${w - 18},${h} H0 Z`, inset: 16 };
    case "scheduler":
      return {
        outline: `M16,0 H${w - 16} L${w},16 V${h - 16} L${w - 16},${h} H16 L0,${h - 16} V16 Z`,
        inset: 6,
      };
    case "file":
      return {
        outline: `M0,4 Q0,0 4,0 H${w - 4} Q${w},0 ${w},4 V${h - 9} Q${w * 0.75},${h - 22} ${w / 2},${h - 9} T0,${h - 9} Z`,
        inset: 2,
      };
    case "storage":
      return {
        outline: `M0,4 Q0,0 4,0 H86 L96,10 H${w - 4} Q${w},10 ${w},14 V${h - 4} Q${w},${h} ${w - 4},${h} H4 Q0,${h} 0,${h - 4} Z`,
        inset: 2,
        top: 8,
      };
    case "ui":
      return {
        outline: rounded(w, h, 8),
        detail: `M0,15 H${w} M9,7.5 h0.01 M17,7.5 h0.01 M25,7.5 h0.01`,
        inset: 2,
        top: 12,
      };
    case "service":
      return { outline: rounded(w, h, 8), detail: `M9,0 V${h} M${w - 9},0 V${h}`, inset: 10 };
    case "library":
      return {
        outline: `M4,0 H${w - 18} L${w},18 V${h - 4} Q${w},${h} ${w - 4},${h} H4 Q0,${h} 0,${h - 4} V4 Q0,0 4,0 Z`,
        detail: `M${w - 18},0 V18 H${w}`,
        inset: 2,
      };
    case "external":
      return { outline: rounded(w, h, 14), inset: 2, dashed: true };
    case "module":
    default:
      return { outline: rounded(w, h, 12), inset: 2 };
  }
}
