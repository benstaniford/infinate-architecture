import type { NodeKind } from "../../shared/diagram.js";

/** Line icons used when a symbol's artwork has not been generated. */
const GLYPHS: Record<NodeKind, string> = {
  service: "M4 4h16v6H4z M4 14h16v6H4z M7.5 7h.01 M7.5 17h.01",
  module: "M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5",
  library: "M5 4v16 M9 4v16 M13 5l4.5 15 M3 20h18",
  database: "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6 M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3",
  cache: "M13 3L5 13h6l-1 8 8-10h-6z",
  queue: "M3 8h4v8H3z M10 8h4v8h-4z M17 8h4v8h-4z",
  storage: "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z",
  external: "M7 18a4 4 0 01-.5-7.97A6 6 0 0118 9.5 4.25 4.25 0 0117.5 18z",
  actor: "M12 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z M5 20c0-3.9 3.1-6 7-6s7 2.1 7 6",
  ui: "M3 6a2 2 0 012-2h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2z M3 9h18",
  api: "M8 5l-5 7 5 7 M16 5l5 7-5 7 M13.5 6l-3 12",
  process: "M12 9a3 3 0 110 6 3 3 0 010-6z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9L7 7 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1",
  scheduler: "M12 3a9 9 0 110 18 9 9 0 010-18z M12 7v5l3 2",
  file: "M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6",
  decision: "M12 3l9 9-9 9-9-9z",
};

export function Glyph({ kind, size = 24 }: { kind: NodeKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPHS[kind]} />
    </svg>
  );
}
