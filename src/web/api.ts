import type { AppInfo, LevelState, ServerEvent } from "../shared/protocol.js";

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data as T;
}

export const api = {
  info: () => request<AppInfo>("/api/info"),
  level: (path: string[]) => request<LevelState>(`/api/level?path=${encodeURIComponent(path.join("/"))}`),
  generate: (path: string[]) => request<LevelState>("/api/level/generate", { path }),
  regenerate: (path: string[]) => request<LevelState>("/api/level/regenerate", { path }),
  cancel: (path: string[]) => request<{ ok: true }>("/api/level/cancel", { path }),
  chat: (path: string[], nodeId: string | null, message: string) =>
    request<LevelState>("/api/level/chat", { path, nodeId, message }),
  open: (path: string, line?: number) => request<{ ok: true }>("/api/open", { path, line }),
};

type Listener = (event: ServerEvent | { type: "reconnected" }) => void;
const listeners = new Set<Listener>();
let source: EventSource | null = null;
let everOpened = false;

/** Subscribe to the server's event stream. One shared connection, reopened automatically by the browser. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  if (!source) {
    source = new EventSource("/api/events");
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as ServerEvent;
      for (const l of listeners) l(event);
    };
    source.onopen = () => {
      // Events sent while the connection was down are gone, so listeners must refetch.
      if (everOpened) for (const l of listeners) l({ type: "reconnected" });
      everOpened = true;
    };
  }
  return () => listeners.delete(listener);
}
