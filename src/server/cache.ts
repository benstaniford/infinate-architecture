import fs from "node:fs";
import path from "node:path";
import { Diagram, ID_PATTERN, type LevelPath } from "../shared/diagram.js";
import type { ChatMessage } from "../shared/protocol.js";

export const CACHE_DIR = ".infinite-architecture";

/**
 * On-disk cache of generated levels. The directory tree mirrors the diagram hierarchy,
 * so deleting one level's directory also deletes every level beneath it:
 *
 *   .infinite-architecture/root/diagram.json
 *   .infinite-architecture/root/children/<nodeId>/diagram.json
 *   .infinite-architecture/root/children/<nodeId>/children/<nodeId>/diagram.json
 */
export class DiagramCache {
  readonly root: string;

  constructor(repoRoot: string) {
    this.root = path.join(repoRoot, CACHE_DIR);
  }

  levelDir(levelPath: LevelPath): string {
    let dir = path.join(this.root, "root");
    for (const id of levelPath) {
      if (!ID_PATTERN.test(id)) throw new Error(`Invalid level path segment: ${id}`);
      dir = path.join(dir, "children", id);
    }
    return dir;
  }

  read(levelPath: LevelPath): Diagram | null {
    try {
      const raw = fs.readFileSync(path.join(this.levelDir(levelPath), "diagram.json"), "utf8");
      const parsed = Diagram.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  write(diagram: Diagram): void {
    const dir = this.levelDir(diagram.path);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, "diagram.json"), JSON.stringify(diagram, null, 2) + "\n");
  }

  /** Delete a level and everything beneath it. */
  remove(levelPath: LevelPath): void {
    fs.rmSync(this.levelDir(levelPath), { recursive: true, force: true });
  }

  /** Ids of this level's blocks that already have a cached child diagram. */
  cachedChildren(levelPath: LevelPath): string[] {
    const dir = path.join(this.levelDir(levelPath), "children");
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, "diagram.json")))
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  readChat(levelPath: LevelPath): ChatMessage[] {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.levelDir(levelPath), "chat.json"), "utf8"));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  writeChat(levelPath: LevelPath, messages: ChatMessage[]): void {
    const dir = this.levelDir(levelPath);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, "chat.json"), JSON.stringify(messages, null, 2) + "\n");
  }
}

function writeAtomic(file: string, contents: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, contents);
  fs.renameSync(tmp, file);
}
