"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  ChatTeardropText,
  Globe,
  LockSimple,
  Eye,
  EyeSlash,
  PaperPlaneRight,
  Trash,
  X,
  DotsSix,
  Plus,
  PencilSimple,
} from "@phosphor-icons/react";
import type { PublicNote } from "@/lib/sandbox-notes";
import { isLabSettings, type LabSettings } from "@/lib/sandbox-loadouts";
import {
  screenPoint,
  normalizedPoint,
  threadPosition,
  type ScreenBounds,
  type CommentAttachment,
  isCommentAttachment,
} from "@/lib/sandbox-geometry";

const ENDPOINT = "/api/sandbox/notes";
type Point = { x: number; y: number };
type MovingComment = {
  id: string;
  start: Point;
  original: PublicNote;
  origin: Point;
  next: Point;
  dragged: boolean;
};
type TrackedPoint = Point & { visible: boolean };
export default function SandboxComments({
  project,
  context,
  version = "v1",
  screen,
  onApplyLoadout,
  notesRevision = 0,
  prototypeRef,
  prototypeOrigin,
  suspended = false,
}: {
  project: string;
  context: unknown;
  version?: string;
  screen: ScreenBounds | null;
  onApplyLoadout?: (settings: LabSettings) => void;
  notesRevision?: number;
  prototypeRef: RefObject<HTMLIFrameElement | null>;
  prototypeOrigin: string;
  suspended?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [threadSize, setThreadSize] = useState({ width: 280, height: 220 });
  useLayoutEffect(() => {
    const element = layer.current;
    if (!element) return;
    const measure = () =>
      setViewport({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const [notes, setNotes] = useState<PublicNote[]>([]);
  const [visible, setVisible] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [draft, setDraft] = useState<Point | null>(null);
  const [draftAnchor, setDraftAnchor] = useState<CommentAttachment>({
    space: "canvas",
  });
  const [tracked, setTracked] = useState<Record<string, TrackedPoint>>({});
  const [dragPoint, setDragPoint] = useState<{
    id: string;
    point: Point;
  } | null>(null);
  const captureSequence = useRef(0);
  const captureRequests = useRef(
    new Map<
      number,
      {
        resolve: (anchor: CommentAttachment) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >(),
  );
  const watches = useRef<{ id: string; anchor: CommentAttachment }[]>([]);
  useEffect(() => {
    const requests = captureRequests.current;
    const receive = (event: MessageEvent) => {
      if (
        event.source !== prototypeRef.current?.contentWindow ||
        event.origin !== prototypeOrigin ||
        event.data?.version !== 1
      )
        return;
      if (
        event.data.type === "winston:comment:captured" &&
        isCommentAttachment(event.data.anchor) &&
        event.data.anchor.space === "prototype"
      ) {
        const pending = requests.get(event.data.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          requests.delete(event.data.requestId);
          pending.resolve(event.data.anchor);
        }
      }
      if (
        event.data.type === "winston:comment:positions" &&
        Array.isArray(event.data.positions)
      ) {
        const next: Record<string, TrackedPoint> = {};
        for (const point of event.data.positions.slice(0, 200))
          if (
            typeof point.id === "string" &&
            Number.isFinite(point.x) &&
            Number.isFinite(point.y) &&
            typeof point.visible === "boolean"
          )
            next[point.id] = { x: point.x, y: point.y, visible: point.visible };
        setTracked(next);
      }
      if (event.data.type === "winston:ready")
        prototypeRef.current?.contentWindow?.postMessage(
          {
            type: "winston:comment:watch",
            version: 1,
            anchors: watches.current,
          },
          prototypeOrigin,
        );
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      for (const pending of requests.values()) {
        clearTimeout(pending.timer);
        pending.resolve({ space: "prototype" });
      }
      requests.clear();
    };
  }, [prototypeOrigin, prototypeRef]);
  useEffect(() => {
    watches.current = notes
      .filter(
        (note) =>
          note.anchor?.space === "prototype" &&
          (note.anchor.selector || note.anchor.documentY !== undefined),
      )
      .map((note) => ({ id: note.id, anchor: note.anchor! }));
    if (
      draft &&
      draftAnchor.space === "prototype" &&
      (draftAnchor.selector || draftAnchor.documentY !== undefined)
    )
      watches.current.push({ id: "draft", anchor: draftAnchor });
    prototypeRef.current?.contentWindow?.postMessage(
      { type: "winston:comment:watch", version: 1, anchors: watches.current },
      prototypeOrigin,
    );
  }, [notes, draft, draftAnchor, prototypeOrigin, prototypeRef]);
  const canvasBounds = {
    left: 0,
    top: 0,
    width: viewport.width,
    height: viewport.height,
  };
  function onScreen(point: Point) {
    return (
      !!screen &&
      point.x >= screen.left &&
      point.y >= screen.top &&
      point.x <= screen.left + screen.width &&
      point.y <= screen.top + screen.height
    );
  }
  function captureAnchor(point: Point): Promise<CommentAttachment> {
    if (!screen || !onScreen(point))
      return Promise.resolve({ space: "canvas" });
    const normalized = normalizedPoint(screen, point),
      requestId = ++captureSequence.current;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        captureRequests.current.delete(requestId);
        resolve({ space: "prototype" });
      }, 650);
      captureRequests.current.set(requestId, { resolve, timer });
      prototypeRef.current?.contentWindow?.postMessage(
        {
          type: "winston:comment:capture",
          version: 1,
          requestId,
          ...normalized,
        },
        prototypeOrigin,
      );
    });
  }
  function pointFor(
    note: Pick<PublicNote, "id" | "x" | "y" | "anchor">,
  ): Point {
    if (dragPoint?.id === note.id) return dragPoint.point;
    if (note.anchor?.space === "canvas") return screenPoint(canvasBounds, note);
    return screen
      ? screenPoint(screen, tracked[note.id] || note)
      : { x: -100, y: -100 };
  }
  function pinVisible(note: Pick<PublicNote, "id" | "anchor">) {
    if (dragPoint?.id === note.id || note.anchor?.space === "canvas")
      return true;
    return !!screen && tracked[note.id]?.visible !== false;
  }

  const [expanded, setExpanded] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [isPrivate, setIsPrivate] = useState(true);
  const [website, setWebsite] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [owner, setOwner] = useState(false);
  const movingRef = useRef<MovingComment | null>(null);
  const suppressClick = useRef(false);
  const [moving, setMoving] = useState<string | null>(null);
  useEffect(() => {
    setEditing(null);
  }, [expanded]);

  async function savePosition(note: PublicNote, point: Point) {
    setBusy(true);
    const anchor = await captureAnchor(point);
    const coordinates = normalizedPoint(
      anchor.space === "prototype" && screen ? screen : canvasBounds,
      point,
    );
    const updated = { ...note, ...coordinates, anchor };
    setTracked((current) => {
      const next = { ...current };
      delete next[note.id];
      return next;
    });
    setNotes((current) =>
      current.map((item) => (item.id === note.id ? updated : item)),
    );
    try {
      const response = await fetch(ENDPOINT, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: note.id, ...coordinates, anchor }),
      });
      if (!response.ok)
        throw new Error("Comment couldn’t be moved. Please try again.");
    } catch (error) {
      setNotes((current) =>
        current.map((item) => (item.id === note.id ? note : item)),
      );
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
      setDragPoint(null);
      setMoving(null);
    }
  }
  function beginMove(event: PointerEvent<HTMLButtonElement>, note: PublicNote) {
    if (event.button !== 0 || busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClick.current = false;
    setMoving(note.id);
    const origin = pointFor(note);
    movingRef.current = {
      id: note.id,
      start: { x: event.clientX, y: event.clientY },
      original: note,
      origin,
      next: origin,
      dragged: false,
    };
  }
  function moveComment(event: PointerEvent<HTMLButtonElement>) {
    const current = movingRef.current;
    if (!current) return;
    const dx = event.clientX - current.start.x,
      dy = event.clientY - current.start.y;
    if (!current.dragged && Math.hypot(dx, dy) < 5) return;
    current.dragged = true;
    suppressClick.current = true;
    setMoving(current.id);
    current.next = {
      x: Math.max(10, Math.min(viewport.width - 10, current.origin.x + dx)),
      y: Math.max(10, Math.min(viewport.height - 10, current.origin.y + dy)),
    };
    setDragPoint({ id: current.id, point: current.next });
  }
  function finishMove(cancelled = false) {
    const current = movingRef.current;
    if (!current) return;
    movingRef.current = null;
    if (!current.dragged || cancelled) {
      setMoving(null);
      setDragPoint(null);
      return;
    }
    void savePosition(current.original, current.next);
  }
  async function load() {
    try {
      const response = await fetch(ENDPOINT, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setNotes(
        data.notes.filter((note: PublicNote) => note.project === project),
      );
      setOwner(data.owner);
      setReady(true);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Comments couldn’t load.",
      );
    }
  }
  useEffect(() => {
    void load();
  }, [project, notesRevision]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (suspended) return;
      const target = event.target;
      if (
        event.key.toLowerCase() === "c" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(
          target instanceof Element &&
          target.closest("input, textarea, select, [contenteditable]")
        )
      ) {
        event.preventDefault();
        setPlacing((current) => !current);
        setVisible(true);
        setDraft(null);
        setExpanded(null);
      }
      if (event.key === "Escape") {
        if (placing || draft || expanded) {
          event.preventDefault();
          event.stopPropagation();
        }
        setPlacing(false);
        setDraft(null);
        setExpanded(null);
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [placing, draft, expanded, suspended]);

  async function post() {
    if (!draft || !text.trim() || busy || !ready) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project,
          version,
          text,
          ...draft,
          anchor: draftAnchor,
          context,
          website,
          visibility: isPrivate ? "private" : "public",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setNotes((current) => [...current, data.note]);
      setDraft(null);
      setText("");
      setExpanded(null);
      setMessage(
        isPrivate
          ? "Private comment posted. Only you and Winston can see it."
          : "Public comment posted. Anyone can see it.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Comment couldn’t be posted.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveEdit() {
    if (!editing || !text.trim() || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(ENDPOINT, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editing, text }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Comment couldn’t be saved.");
      setNotes((current) =>
        current.map((note) => (note.id === editing ? data.note : note)),
      );
      setEditing(null);
      setMessage("Comment saved.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changePrivacy(id: string, privateComment: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(ENDPOINT, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          visibility: privateComment ? "private" : "public",
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Comment privacy couldn’t be saved.");
      setNotes((current) =>
        current.map((note) => (note.id === id ? data.note : note)),
      );
      setMessage(
        privateComment ? "Comment is now private." : "Comment is now public.",
      );
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    try {
      const response = await fetch(`${ENDPOINT}?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Comment couldn’t be deleted.");
      setNotes((current) => current.filter((note) => note.id !== id));
      setExpanded(null);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const placement = (note: PublicNote): CSSProperties => {
    const point = pointFor(note);
    return { left: point.x - 19, top: point.y - 19 };
  };
  const selected = notes.find((note) => note.id === expanded);
  const isEditing = !!selected && editing === selected.id;
  const suggestionContext = selected?.context as
    { kind?: string; settings?: unknown } | undefined;
  const suggestion =
    suggestionContext?.kind === "loadout-suggestion" &&
    isLabSettings(suggestionContext.settings)
      ? suggestionContext.settings
      : null;
  const anchor = draft || selected;
  const selectedVisible = !selected || pinVisible(selected);
  const threadPoint = threadPosition(
    draft
      ? pointFor({ id: "draft", ...draft, anchor: draftAnchor })
      : selected
        ? pointFor(selected)
        : { x: 0, y: 0 },
    threadSize,
    viewport,
  );
  useLayoutEffect(() => {
    const element = threadRef.current;
    if (!element) return;
    const measure = () =>
      setThreadSize({
        width: element.offsetWidth,
        height: element.offsetHeight,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [expanded, !!draft, selectedVisible]);
  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(180, Math.max(64, element.scrollHeight))}px`;
  }, [text, isEditing, !!draft]);
  useEffect(() => {
    if (
      !message ||
      /couldn|couldn’t|unavailable|error|failed|try again/i.test(message)
    )
      return;
    const timeout = setTimeout(() => setMessage(""), 3500);
    return () => clearTimeout(timeout);
  }, [message]);

  return (
    <div ref={layer} className="comments-layer" data-suspended={suspended} inert={suspended} aria-label="Prototype comments">
      {placing && screen && (
        <button
          className="comment-placement"
          aria-label="Place comment on prototype"
          disabled={busy}
          onClick={async (event) => {
            const bounds = layer.current!.getBoundingClientRect();
            const point = {
              x: event.clientX - bounds.left,
              y: event.clientY - bounds.top,
            };
            const prototype = onScreen(point);
            setTracked((current) => {
              const next = { ...current };
              delete next.draft;
              return next;
            });
            setDraft(
              normalizedPoint(
                prototype && screen ? screen : canvasBounds,
                point,
              ),
            );
            setDraftAnchor({ space: prototype ? "prototype" : "canvas" });
            setText("");
            setIsPrivate(true);
            setExpanded(null);
            setPlacing(false);
            if (prototype) {
              setBusy(true);
              const attachment = await captureAnchor(point);
              setDraftAnchor(attachment);
              setBusy(false);
            }
          }}
        ></button>
      )}
      {placing && (
        <div className="comment-placement-hint">
          Click anywhere to comment <kbd>Esc</kbd> to cancel
        </div>
      )}
      {visible &&
        notes.map((note, index) => (
          <button
            key={note.id}
            hidden={!pinVisible(note)}
            data-anchor={note.anchor?.space || "prototype"}
            className={`comment-pin ${expanded === note.id ? "is-selected" : ""} ${moving === note.id ? "is-moving" : ""}`}
            style={placement(note)}
            aria-label={`Open comment ${index + 1}`}
            aria-expanded={expanded === note.id}
            title={
              note.mine || owner
                ? "Click to open · Drag to move · Arrow keys to nudge"
                : "Open comment"
            }
            data-movable={note.mine || owner}
            disabled={busy}
            onPointerDown={(event) => {
              suppressClick.current = false;
              if (note.mine || owner) beginMove(event, note);
            }}
            onPointerMove={moveComment}
            onPointerUp={() => finishMove()}
            onPointerCancel={() => finishMove(true)}
            onLostPointerCapture={() => {
              if (movingRef.current) finishMove(true);
            }}
            onKeyDown={(event) => {
              if (
                (!note.mine && !owner) ||
                busy ||
                !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
                  event.key,
                )
              )
                return;
              event.preventDefault();
              const step = event.shiftKey ? 24 : 6;
              const origin = pointFor(note);
              void savePosition(note, {
                x: Math.max(
                  10,
                  Math.min(
                    viewport.width - 10,
                    origin.x +
                      (event.key === "ArrowRight"
                        ? step
                        : event.key === "ArrowLeft"
                          ? -step
                          : 0),
                  ),
                ),
                y: Math.max(
                  10,
                  Math.min(
                    viewport.height - 10,
                    origin.y +
                      (event.key === "ArrowDown"
                        ? step
                        : event.key === "ArrowUp"
                          ? -step
                          : 0),
                  ),
                ),
              });
            }}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              setExpanded(expanded === note.id ? null : note.id);
              setDraft(null);
            }}
          >
            <ChatTeardropText size={24} />
          </button>
        ))}
      {anchor && (draft || visible) && selectedVisible && (
        <section
          className="comment-thread"
          ref={threadRef}
          key={selected?.id || "draft"}
          style={{ left: threadPoint.x, top: threadPoint.y }}
          aria-label={draft ? "New comment" : "Comment"}
        >
          <header>
            {selected && (selected.mine || owner) ? (
              <button
                type="button"
                className="comment-drag-handle"
                aria-label="Move comment"
                title="Drag to move comment"
                onPointerDown={(event) => beginMove(event, selected)}
                onPointerMove={moveComment}
                onPointerUp={() => finishMove()}
                onPointerCancel={() => finishMove(true)}
                onLostPointerCapture={() => {
                  if (movingRef.current) finishMove(true);
                }}
              >
                <DotsSix size={16} />
                <strong>Comment for {selected.version || "v1"}</strong>
              </button>
            ) : (
              <strong>
                Comment for {draft ? version : selected?.version || "v1"}
              </strong>
            )}
            {busy && (
              <span
                className="comment-saving"
                role="status"
                aria-label="Saving comment"
              />
            )}
            <button
              type="button"
              className="comment-privacy-toggle"
              aria-label="Private comment"
              aria-pressed={
                draft ? isPrivate : selected?.visibility !== "public"
              }
              title={
                (draft ? isPrivate : selected?.visibility !== "public")
                  ? "Private · Only you and Winston can see this. Click to make public."
                  : "Public · Everyone can see this. Click to make private."
              }
              disabled={busy || (!draft && !selected?.mine && !owner)}
              onClick={() => {
                if (draft) setIsPrivate(!isPrivate);
                else if (selected)
                  void changePrivacy(
                    selected.id,
                    selected.visibility === "public",
                  );
              }}
            >
              {(draft ? isPrivate : selected?.visibility !== "public") ? (
                <LockSimple size={17} weight="fill" />
              ) : (
                <Globe size={17} />
              )}
            </button>
            <button
              aria-label="Close comment"
              onClick={() => {
                setDraft(null);
                setExpanded(null);
              }}
            >
              <X size={16} />
            </button>
          </header>
          {draft || isEditing ? (
            <form
              className="comment-composer"
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  if (draft) void post();
                  else void saveEdit();
                }
              }}
              onSubmit={(event) => {
                event.preventDefault();
                if (draft) void post();
                else void saveEdit();
              }}
            >
              <textarea
                ref={textRef}
                aria-label="Comment"
                autoFocus
                maxLength={1000}
                placeholder="Share a thought…"
                rows={3}
                value={text}
                onChange={(event) => setText(event.target.value)}
                required
                disabled={busy}
              />
              <label className="comment-honeypot" aria-hidden="true">
                Website
                <input
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </label>
              <footer>
                {isEditing ? (
                  <button
                    className="comment-edit-cancel"
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </button>
                ) : (
                  <span>Ctrl / ⌘ + Enter</span>
                )}
                <button
                  className="comment-send"
                  type="submit"
                  aria-label={isEditing ? "Save comment" : "Post comment"}
                  disabled={
                    busy ||
                    !ready ||
                    !text.trim() ||
                    (isEditing && text.trim() === selected?.text)
                  }
                >
                  {isEditing ? "Save" : "Post"}{" "}
                  <PaperPlaneRight size={15} weight="fill" />
                </button>
              </footer>
            </form>
          ) : (
            <>
              <p>{selected?.text}</p>
              {suggestion && (
                <div className="comment-loadout-preview">
                  <strong>Suggested loadout</strong>
                  <div
                    className="suggestion-swatches"
                    aria-label="Suggested color palette"
                  >
                    {Object.entries(suggestion.ink).map(([key, color]) => (
                      <span
                        key={key}
                        style={{ background: color }}
                        title={`${key}: ${color}`}
                      />
                    ))}
                  </div>
                  <span>
                    {suggestion.font === "original"
                      ? "Rounded"
                      : suggestion.font === "mono"
                        ? "Monospace"
                        : "Editorial serif"}{" "}
                    · {suggestion.button} button · {suggestion.layout} spacing
                  </span>
                  <button
                    disabled={!onApplyLoadout}
                    onClick={() => onApplyLoadout?.(suggestion)}
                  >
                    Try this loadout
                  </button>
                </div>
              )}
              <footer>
                {(selected?.mine || owner) && (
                  <button
                    type="button"
                    className="comment-edit"
                    aria-label="Edit comment"
                    disabled={busy}
                    onClick={() => {
                      setText(selected?.text || "");
                      setEditing(selected!.id);
                    }}
                  >
                    <PencilSimple size={14} /> Edit
                  </button>
                )}
                {(selected?.mine || owner) && (
                  <button
                    aria-label="Delete comment"
                    disabled={busy}
                    onClick={() => selected && void remove(selected.id)}
                  >
                    <Trash size={16} />
                  </button>
                )}
              </footer>
            </>
          )}
        </section>
      )}
      <div className="comment-tools" role="group" aria-label="Comment tools">
        <button
          className="comments-visibility-button"
          aria-label={visible ? "Hide comments" : "Show comments"}
          aria-pressed={visible}
          title={visible ? "Hide comment pins" : "Show comment pins"}
          onClick={() => {
            setVisible(!visible);
            setExpanded(null);
            setDraft(null);
            setPlacing(false);
          }}
        >
          {visible ? <Eye size={18} /> : <EyeSlash size={18} />}
          <span>{visible ? "Hide comments" : "Show comments"}</span>
        </button>
        <div className="comments-dock">
          <button
            aria-label="Add comment"
            aria-pressed={placing}
            title="Add comment (C)"
            disabled={!ready || busy || !screen}
            onClick={() => {
              setPlacing(!placing);
              setVisible(true);
              setDraft(null);
              setExpanded(null);
            }}
          >
            <ChatTeardropText size={24} weight={placing ? "fill" : "regular"} />
            <Plus
              className="comment-add-plus"
              size={10}
              weight="bold"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
      {message && (
        <div className="comment-message" role="status">
          {message}
          <button
            aria-label="Dismiss comment message"
            onClick={() => setMessage("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
