import { useState } from "react";
import type { NodeKind } from "../../shared/diagram.js";
import { Glyph } from "./glyphs.js";

const missing = new Set<string>();

/** A kind's artwork tile, falling back to a line icon if the image is not available. */
export function Symbol({ kind, size }: { kind: NodeKind; size: number }) {
  const [failed, setFailed] = useState(missing.has(kind));
  return (
    <div className="symbol" style={{ width: size, height: size }}>
      {failed ? (
        <Glyph kind={kind} size={Math.round(size * 0.5)} />
      ) : (
        <img
          src={`/symbols/${kind}.png`}
          alt=""
          draggable={false}
          onError={() => {
            missing.add(kind);
            setFailed(true);
          }}
        />
      )}
    </div>
  );
}
