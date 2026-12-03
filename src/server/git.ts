import { execFileSync } from "node:child_process";
import type { DiagramMeta } from "../shared/diagram.js";
import type { Staleness } from "../shared/protocol.js";

export interface Head {
  commit: string;
  /** Committer date, ISO 8601. */
  date: string;
}

export const STALE_AFTER_DAYS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The current HEAD commit, or null when the directory is not a git repository (or has no commits). */
export function readHead(repoRoot: string): Head | null {
  try {
    const out = execFileSync("git", ["show", "-s", "--format=%H%n%cI", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const [commit, date] = out.trim().split("\n");
    return commit && date ? { commit, date } : null;
  } catch {
    return null;
  }
}

/**
 * A level may be stale when the commit it was built from is more than 10 days old
 * and the repository has moved on from that commit. If HEAD is still the commit the
 * level was built from, nothing has changed, so it is not stale however old it is.
 * Outside git, the age of the generation itself is used.
 */
export function staleness(meta: DiagramMeta, head: Head | null, now: Date = new Date()): Staleness {
  const builtFrom = meta.commit && meta.commitDate ? meta.commitDate : meta.generatedAt;
  const ageDays = Math.floor((now.getTime() - new Date(builtFrom).getTime()) / DAY_MS);
  if (Number.isNaN(ageDays)) return { stale: false, ageDays: null };
  const unchanged = meta.commit !== null && head !== null && head.commit === meta.commit;
  return { stale: !unchanged && ageDays > STALE_AFTER_DAYS, ageDays };
}
