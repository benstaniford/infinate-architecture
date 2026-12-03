import type { DiagramBody, DiagramMeta } from "./diagram.js";

export type LevelStatus = "missing" | "generating" | "ready" | "error";

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  at: string;
}

export interface Staleness {
  stale: boolean;
  /** Days since the commit this level was built from. */
  ageDays: number | null;
}

/** What GET /api/level returns: everything the canvas needs to show one level. */
export interface LevelState {
  path: string[];
  status: LevelStatus;
  /** The cached diagram, or the live draft while generating. */
  diagram: DiagramBody | null;
  meta: DiagramMeta | null;
  staleness: Staleness | null;
  /** Node ids on this level whose child diagram is already cached. */
  cachedChildren: string[];
  /** Titles of this level's ancestors, root first, for the breadcrumb. */
  breadcrumb: { path: string[]; title: string }[];
  activity: string | null;
  error: string | null;
  /** True while a chat run is editing this level. */
  chatting: boolean;
  chat: ChatMessage[];
}

export interface AppInfo {
  repoName: string;
  repoRoot: string;
  model: string | null;
  fakeAgent: boolean;
}

/** Server-sent events. Every event names the level it belongs to by path key. */
export type ServerEvent =
  | { type: "level"; key: string; state: LevelState }
  | { type: "activity"; key: string; text: string }
  | { type: "diagram"; key: string; diagram: DiagramBody }
  | { type: "chat"; key: string; message: ChatMessage }
  | { type: "invalidated"; key: string };
