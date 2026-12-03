import { useCallback, useEffect, useRef, useState } from "react";
import type { LevelState } from "../shared/protocol.js";
import { api, subscribe } from "./api.js";

export interface LevelHandle {
  state: LevelState | null;
  /** A failure to reach the server at all, as opposed to a generation error. */
  loadError: string | null;
  regenerate: () => void;
  generate: () => void;
  cancel: () => void;
  chat: (nodeId: string | null, message: string) => Promise<void>;
}

/**
 * The live state of one level. Entering a level that has never been generated starts
 * generating it; after that the state follows the server's event stream.
 */
export function useLevel(path: string[], onInvalidatedAbove: (path: string[]) => void): LevelHandle {
  const key = path.join("/");
  const [state, setState] = useState<LevelState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const invalidatedRef = useRef(onInvalidatedAbove);
  invalidatedRef.current = onInvalidatedAbove;

  const apply = useCallback(
    (promise: Promise<LevelState>) =>
      promise.then(
        (next) => {
          if (next.path.join("/") === pathRef.current.join("/")) {
            setState(next);
            setLoadError(null);
          }
        },
        (err: Error) => setLoadError(err.message),
      ),
    [],
  );

  useEffect(() => {
    setState(null);
    setLoadError(null);
    const current = key === "" ? [] : key.split("/");
    void api.level(current).then(
      (loaded) => {
        if (pathRef.current.join("/") !== key) return;
        setState(loaded);
        // First visit: nothing cached, nothing running and no earlier failure, so draw it.
        if (loaded.status === "missing") void apply(api.generate(current));
      },
      (err: Error) => setLoadError(err.message),
    );

    return subscribe((event) => {
      if (event.type === "reconnected") return void apply(api.level(current));
      if (event.type === "invalidated") {
        // A level above this one was redrawn, so this one no longer exists.
        if (event.key === "" ? key !== "" : key.startsWith(`${event.key}/`)) {
          invalidatedRef.current(event.key === "" ? [] : event.key.split("/"));
        }
        return;
      }
      if (event.key !== key) {
        // A level directly beneath this one finished or vanished: refresh which children are cached.
        const parent = event.key.split("/").slice(0, -1).join("/");
        if (event.type === "level" && event.key !== "" && parent === key) void apply(api.level(current));
        return;
      }
      if (event.type === "level") setState(event.state);
      else if (event.type === "diagram") setState((s) => (s ? { ...s, diagram: event.diagram } : s));
      else if (event.type === "activity") setState((s) => (s ? { ...s, activity: event.text } : s));
      else if (event.type === "chat") setState((s) => (s ? { ...s, chat: [...s.chat, event.message] } : s));
    });
  }, [key, apply]);

  return {
    // Until the effect above has reset it, `state` still belongs to the level just left.
    state: state && state.path.join("/") === key ? state : null,
    loadError,
    generate: () => void apply(api.generate(pathRef.current)),
    regenerate: () => void apply(api.regenerate(pathRef.current)),
    cancel: () => void api.cancel(pathRef.current).catch(() => {}),
    chat: (nodeId, message) => apply(api.chat(pathRef.current, nodeId, message)),
  };
}
