import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import type { DiagramBody, DiagramNode } from "../../shared/diagram.js";
import { KIND_HELP } from "../../shared/diagram.js";
import type { ChatMessage } from "../../shared/protocol.js";
import { api } from "../api.js";
import { Symbol } from "../canvas/Symbol.js";
import { PALETTE } from "../theme.js";

interface Props {
  diagram: DiagramBody;
  selected: DiagramNode | null;
  chat: ChatMessage[];
  /** Claude is busy on this level (drawing it, or answering an earlier message). */
  busy: boolean;
  /** The level is fully generated, so it can be discussed. */
  canChat: boolean;
  activity: string | null;
  onEnter: (id: string) => void;
  onDeselect: () => void;
  onSend: (message: string) => Promise<void>;
}

export function SidePanel({ diagram, selected, chat, busy, canChat, activity, onEnter, onDeselect, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [chat.length, busy]);
  useEffect(() => setOpenError(null), [selected?.id]);

  const send = () => {
    const message = draft.trim();
    if (!message || busy || !canChat) return;
    setDraft("");
    setSendError(null);
    onSend(message).catch((err: Error) => {
      setSendError(err.message);
      setDraft(message);
    });
  };

  const open = (path: string, line?: number) => {
    setOpenError(null);
    api.open(path, line).catch((err: Error) => setOpenError(err.message));
  };

  return (
    <aside className="panel">
      <div className="panel-scroll">
        {selected ? (
          <section className="detail" style={{ ["--hue" as string]: PALETTE[selected.color] }}>
            <header className="detail-head">
              <Symbol kind={selected.kind} size={56} />
              <div className="detail-title">
                <h2>{selected.label}</h2>
                {selected.subtitle && <p className="detail-subtitle">{selected.subtitle}</p>}
                <p className="detail-kind" title={KIND_HELP[selected.kind]}>
                  {selected.kind}
                  {selected.external ? " · shown for context" : ""}
                </p>
              </div>
              <button className="icon-button" onClick={onDeselect} aria-label="Close block details" title="Close">
                ×
              </button>
            </header>
            <div className="prose">
              <Markdown>{selected.description}</Markdown>
            </div>
            {selected.expandable && (
              <button className="button primary" onClick={() => onEnter(selected.id)}>
                Open this block's diagram
              </button>
            )}
            {selected.sources.length > 0 && (
              <>
                <h3>Source</h3>
                <ul className="sources">
                  {selected.sources.map((source) => (
                    <li key={source.path + ":" + (source.line ?? "")}>
                      <button onClick={() => open(source.path, source.line)} title="Open in your editor">
                        {source.path}
                        {source.line ? <span className="line">:{source.line}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
                {openError && <p className="error-text">{openError}</p>}
              </>
            )}
          </section>
        ) : (
          <section className="detail">
            <h2>{diagram.title || "Drawing…"}</h2>
            <div className="prose">
              <Markdown>{diagram.summary}</Markdown>
            </div>
            <p className="hint">Select a block for its details. Double-click a block with a magnifier to open its own diagram.</p>
          </section>
        )}
      </div>

      <section className="chat">
        <h3>{selected ? "Ask Claude about " + selected.label : "Ask Claude about this diagram"}</h3>
        {(chat.length > 0 || (busy && canChat)) && (
          <div className="chat-log" ref={log}>
            {chat.map((message, index) => (
              <div key={index} className={"chat-message is-" + message.role}>
                <Markdown>{message.text}</Markdown>
              </div>
            ))}
            {busy && canChat && (
              <div className="chat-message is-assistant is-working">
                <span className="spinner" /> {activity ?? "Thinking"}
              </div>
            )}
          </div>
        )}
        {sendError && <p className="error-text">{sendError}</p>}
        <div className="chat-input">
          <textarea
            value={draft}
            rows={2}
            disabled={!canChat}
            placeholder={canChat ? "Ask a question, or ask for the diagram to change" : "Available once this level is drawn"}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
          />
          <button className="button" onClick={send} disabled={!draft.trim() || busy || !canChat}>
            Send
          </button>
        </div>
      </section>
    </aside>
  );
}
