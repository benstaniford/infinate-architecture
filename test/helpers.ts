import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DiagramNode } from "../src/shared/diagram.js";

/** A throwaway repository directory containing a couple of files. */
export function tempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "infarch-test-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "README.md"), "# test\n");
  fs.writeFileSync(path.join(dir, "src", "main.ts"), "export {};\n");
  return dir;
}

export function node(id: string, extra: Partial<DiagramNode> = {}): DiagramNode {
  return {
    id,
    label: id,
    kind: "module",
    color: "blue",
    description: `The ${id} block.`,
    sources: [],
    expandable: true,
    ...extra,
  };
}
