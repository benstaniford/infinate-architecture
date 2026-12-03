import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppInfo, LevelState } from "../shared/protocol.js";
import { api } from "./api.js";
import { DiagramCanvas } from "./canvas/DiagramCanvas.js";
import { SidePanel } from "./panels/SidePanel.js";
import { useLevel } from "./useLevel.js";

function readHash(): string[] {
  return window.location.hash
    .replace(/^#\/?/, "")
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
}

function hashFor(path: string[]): string {
  return "#/" + path.map(encodeURIComponent).join("/");
}

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
}

function metaLine(state: LevelState): string | null {
  const meta = state.meta;
  if (!meta) return null;
  const parts = [
    meta.model,
    meta.costUsd != null ? "$" + meta.costUsd.toFixed(2) : null,
    meta.durationMs != null ? formatDuration(meta.durationMs) : null,
  ];
  return parts.filter(Boolean).join(" · ") || null;
}

const hideBroken = (event: React.SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.style.display = "none";
};

export function App() {
  const [path, setPath] = useState<string[]>(readHash);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const navigate = useCallback((next: string[]) => {
    window.location.hash = hashFor(next);
  }, []);

  useEffect(() => {
    const onHash = () => setPath(readHash());
    window.addEventListener("hashchange", onHash);
    void api.info().then(setInfo, () => {});
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const key = path.join("/");
  useEffect(() => {
    setSelectedId(null);
    setConfirming(false);
  }, [key]);

  const level = useLevel(path, navigate);
  const state = level.state;
  const diagram = state?.diagram ?? null;
  const generating = state?.status === "generating";
  const busy = generating || Boolean(state?.chatting);
  const selected = useMemo(() => diagram?.nodes.find((n) => n.id === selectedId) ?? null, [diagram, selectedId]);
  const hasBlocks = Boolean(diagram && diagram.nodes.length > 0);

  useEffect(() => {
    document.title = (diagram?.title || "Infinite Architecture") + (info ? " · " + info.repoName : "");
  }, [diagram?.title, info]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (event.target as HTMLElement).closest("textarea, input")) return;
      if (selectedId) setSelectedId(null);
      else if (path.length > 0) navigate(path.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, path, navigate]);

  const enter = useCallback((id: string) => navigate([...path, id]), [navigate, path]);
  const deeper = state?.cachedChildren.length ?? 0;
  const regenerate = () => {
    setConfirming(false);
    setSelectedId(null);
    level.regenerate();
  };

  const crumbs = state?.breadcrumb ?? [{ path: [], title: "Overview" }];
  const meta = state ? metaLine(state) : null;
  const cancelled = state?.error === "Generation was cancelled.";

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/" title="Back to the top level">
          <img src="/art/logo.png" alt="" onError={hideBroken} />
          <span>Infinite Architecture</span>
        </a>
        {info && (
          <span className="repo" title={info.repoRoot}>
            {info.repoName}
          </span>
        )}
        <nav className="breadcrumb" aria-label="Diagram levels">
          {crumbs.map((crumb, index) => (
            <span key={crumb.path.join("/")} className="crumb">
              {index > 0 && <span className="crumb-sep">›</span>}
              {index === crumbs.length - 1 ? (
                <span className="crumb-current">{crumb.title}</span>
              ) : (
                <a href={hashFor(crumb.path)}>{crumb.title}</a>
              )}
            </span>
          ))}
        </nav>
        <div className="topbar-right">
          {info?.fakeAgent && <span className="badge">Fake agent</span>}
          {state?.staleness?.stale && (
            <span
              className="badge warn"
              title={
                "Built from a commit " +
                state.staleness.ageDays +
                " days old, and the repository has changed since. Regenerate to bring it up to date."
              }
            >
              May be stale
            </span>
          )}
          {meta && <span className="meta">{meta}</span>}
          {state &&
            !generating &&
            state.status !== "missing" &&
            (confirming ? (
              <span className="confirm">
                Also discards {deeper === 1 ? "the cached diagram" : "cached diagrams"} beneath this level.
                <button className="button danger" onClick={regenerate}>
                  Regenerate
                </button>
                <button className="button" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button
                className="button"
                disabled={Boolean(state.chatting)}
                onClick={() => (deeper > 0 ? setConfirming(true) : regenerate())}
                title="Redraw this level. Cached levels beneath it are discarded."
              >
                Regenerate
              </button>
            ))}
        </div>
      </header>

      <main className="stage">
        <div className="canvas">
          {diagram && hasBlocks && (
            <DiagramCanvas
              key={key}
              diagram={diagram}
              live={busy}
              selectedId={selectedId}
              cachedChildren={state?.cachedChildren ?? []}
              onSelect={setSelectedId}
              onEnter={enter}
            />
          )}

          {!hasBlocks && (
            <div className="placeholder">
              {level.loadError ? (
                <>
                  <h2>Something went wrong</h2>
                  <p>{level.loadError}</p>
                  {path.length > 0 && (
                    <a className="button" href={hashFor(path.slice(0, -1))}>
                      Back up a level
                    </a>
                  )}
                </>
              ) : state?.status === "error" ? (
                <>
                  <img src="/art/empty.png" alt="" onError={hideBroken} />
                  <h2>{cancelled ? "Generation cancelled" : "This level could not be drawn"}</h2>
                  {!cancelled && <p>{state.error}</p>}
                  <button className="button primary" onClick={level.generate}>
                    {cancelled ? "Generate" : "Try again"}
                  </button>
                </>
              ) : (
                <>
                  <img className="pulse" src="/art/loading.png" alt="" onError={hideBroken} />
                  <h2>{generating ? "Claude is studying the repository" : "Loading"}</h2>
                  {generating && <p>Blocks appear here as soon as Claude is sure of them.</p>}
                </>
              )}
            </div>
          )}

          {busy && (
            <div className="status" role="status">
              <span className="spinner" />
              <span className="status-text">{state?.activity ?? "Working"}</span>
              <button className="button small" onClick={level.cancel}>
                Cancel
              </button>
            </div>
          )}
        </div>

        {diagram && hasBlocks && (
          <SidePanel
            diagram={diagram}
            selected={selected}
            chat={state?.chat ?? []}
            busy={busy}
            canChat={state?.status === "ready"}
            activity={state?.activity ?? null}
            onEnter={enter}
            onDeselect={() => setSelectedId(null)}
            onSend={(message) => level.chat(selectedId, message)}
          />
        )}
      </main>
    </div>
  );
}
