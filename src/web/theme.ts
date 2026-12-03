import type { ColorName } from "../shared/diagram.js";

/** The named palette Claude draws with, as the hues used on the dark canvas. */
export const PALETTE: Record<ColorName, string> = {
  slate: "#94a3b8",
  blue: "#60a5fa",
  cyan: "#22d3ee",
  teal: "#2dd4bf",
  green: "#4ade80",
  lime: "#a3e635",
  amber: "#fbbf24",
  orange: "#fb923c",
  red: "#f87171",
  pink: "#f472b6",
  purple: "#a78bfa",
};

export const BLOCK_WIDTH = 272;
export const BLOCK_HEIGHT = 88;
