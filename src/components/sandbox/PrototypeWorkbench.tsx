"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import {
  CaretLeft,
  CaretRight,
  SlidersHorizontal,
  SquaresFour,
  ArrowSquareOut,
  ArrowCounterClockwise,
  DeviceMobile,
  Laptop,
  PaperPlaneTilt,
  Check,
  CornersOut,
  ArrowsInSimple,
  CircleNotch,
} from "@phosphor-icons/react";
import SandboxComments from "./SandboxComments";
import { fitScale, type ScreenBounds } from "@/lib/sandbox-geometry";
import StudioNav from "@/components/studio/StudioNav";
import {
  loadouts,
  originalSettings,
  ttoaPrototype,
  type LabSettings,
} from "@/lib/sandbox-loadouts";

type BridgeState = "connecting" | "ready" | "preview" | "error";
export default function PrototypeWorkbench({
  previewUrl,
}: {
  previewUrl: string;
}) {
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [stylesOpen, setStylesOpen] = useState(true);
  const [widths, setWidths] = useState({ projects: 224, styles: 292 });
  const [resizing, setResizing] = useState<"projects" | "styles" | null>(null);
  const resizeRef = useRef<{
    side: "projects" | "styles";
    x: number;
    width: number;
  } | null>(null);
  const widthsRef = useRef(widths);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("winston:sandbox:panels:v1") || "null",
      );
      if (
        saved &&
        Number.isFinite(saved.projects) &&
        Number.isFinite(saved.styles)
      )
        setWidths({
          projects: Math.max(200, Math.min(320, saved.projects)),
          styles: Math.max(260, Math.min(380, saved.styles)),
        });
    } catch {
      /* Panel sizes are optional preferences. */
    }
  }, []);
  useEffect(() => {
    widthsRef.current = widths;
  }, [widths]);
  function setPanelWidth(side: "projects" | "styles", value: number) {
    const other =
      side === "projects"
        ? stylesOpen
          ? widthsRef.current.styles
          : 0
        : projectsOpen
          ? widthsRef.current.projects
          : 0;
    const max = Math.min(
      side === "projects" ? 320 : 380,
      Math.max(
        side === "projects" ? 200 : 260,
        window.innerWidth - other - 380,
      ),
    );
    const next = {
      ...widthsRef.current,
      [side]: Math.max(side === "projects" ? 200 : 260, Math.min(max, value)),
    };
    widthsRef.current = next;
    setWidths(next);
  }
  function storePanelWidths() {
    try {
      localStorage.setItem(
        "winston:sandbox:panels:v1",
        JSON.stringify(widthsRef.current),
      );
    } catch {
      /* Resizing still works without storage. */
    }
  }
  function panelSeparator(side: "projects" | "styles") {
    return (
      <div
        className={`panel-resizer ${side}-resizer`}
        role="separator"
        aria-label={`Resize ${side === "projects" ? "projects" : "style"} panel`}
        aria-orientation="vertical"
        aria-valuenow={widths[side]}
        aria-valuemin={side === "projects" ? 200 : 260}
        aria-valuemax={side === "projects" ? 320 : 380}
        tabIndex={0}
        onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          resizeRef.current = { side, x: event.clientX, width: widths[side] };
          setResizing(side);
        }}
        onPointerMove={(event) => {
          const active = resizeRef.current;
          if (active)
            setPanelWidth(
              side,
              active.width +
                (event.clientX - active.x) * (side === "projects" ? 1 : -1),
            );
        }}
        onPointerUp={() => {
          resizeRef.current = null;
          setResizing(null);
          storePanelWidths();
        }}
        onPointerCancel={() => {
          resizeRef.current = null;
          setResizing(null);
          storePanelWidths();
        }}
        onLostPointerCapture={() => {
          resizeRef.current = null;
          setResizing(null);
        }}
        onDoubleClick={() => {
          setPanelWidth(side, side === "projects" ? 224 : 292);
          storePanelWidths();
        }}
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
          event.preventDefault();
          setPanelWidth(
            side,
            event.key === "Home"
              ? side === "projects"
                ? 224
                : 292
              : widths[side] +
                  (event.key === "ArrowRight" ? 1 : -1) *
                    (side === "projects" ? 1 : -1) *
                    (event.shiftKey ? 24 : 8),
          );
          storePanelWidths();
        }}
      />
    );
  }
  useEffect(() => {
    const narrow = matchMedia("(max-width: 999px)");
    const resize = () => {
      if (narrow.matches) {
        setProjectsOpen(false);
        setStylesOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProjectsOpen(false);
        setStylesOpen(false);
      }
    };
    resize();
    narrow.addEventListener("change", resize);
    window.addEventListener("keydown", escape);
    return () => {
      narrow.removeEventListener("change", resize);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const [device, setDevice] = useState<"phone" | "laptop">("phone");
  const [input, setInput] = useState<"touch" | "camera">("camera");
  const [settings, setSettings] = useState<LabSettings>(originalSettings);
  const [preset, setPreset] = useState("original");
  const [baseId, setBaseId] = useState("original");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionSent, setSuggestionSent] = useState(false);
  useEffect(() => {
    if (!suggestionSent) return;
    const timer = window.setTimeout(() => setSuggestionSent(false), 1000);
    return () => window.clearTimeout(timer);
  }, [suggestionSent]);
  const [notesRevision, setNotesRevision] = useState(0);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice || /couldn|hasn|disabled|full|first/i.test(notice)) return;
    const timeout = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timeout);
  }, [notice]);
  const [restart, setRestart] = useState(0);
  const [status, setStatus] = useState<BridgeState>("connecting");
  const [frameUrl, setFrameUrl] = useState("");
  const [scale, setScale] = useState(0.65);
  const [zoom, setZoom] = useState<"fit" | "actual" | "custom">("fit");
  const [manualScale, setManualScale] = useState(1);
  const [fitRequest, setFitRequest] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const zoomGrab = useRef<{
    x: number;
    scale: number;
    mode: "fit" | "actual" | "custom";
  } | null>(null);
  function fitToCanvas() {
    setZoom("fit");
    setFitRequest((current) => current + 1);
  }
  function changeZoom(value: number) {
    setManualScale(Math.max(0.1, Math.min(2, value)));
    setZoom("custom");
  }

  const [loaded, setLoaded] = useState(false);
  const [screen, setScreen] = useState<ScreenBounds | null>(null);
  const [runState, setRunState] = useState<{ phase: string; timeLeft: number }>(
    { phase: "title", timeLeft: 30 },
  );
  const frameRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scaledRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);
  const lastAck = useRef(0);
  const origin = new URL(previewUrl).origin;
  const allLoadouts = loadouts;

  useEffect(() => {
    const url = new URL(previewUrl);
    url.searchParams.set("sandbox", "1");
    url.searchParams.set("parentOrigin", location.origin);
    url.searchParams.set("sandboxInput", input);
    setStatus("connecting");
    setLoaded(false);
    setRunState({ phase: "title", timeLeft: 30 });
    setFrameUrl(url.href);
  }, [previewUrl, input, restart]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const canvas = stage.querySelector<HTMLElement>(".device-canvas");
      if (!canvas) return;
      const css = getComputedStyle(canvas);
      const padding = {
        horizontal: parseFloat(css.paddingLeft) + parseFloat(css.paddingRight),
        vertical: parseFloat(css.paddingTop) + parseFloat(css.paddingBottom),
      };
      setScale(
        zoom === "actual"
          ? 1
          : zoom === "custom"
            ? manualScale
            : fitScale(
                { width: stage.clientWidth, height: stage.clientHeight },
                {
                  width: device === "phone" ? 402 : 1352,
                  height: device === "phone" ? 786 : 848,
                },
                padding,
              ),
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();
    return () => observer.disconnect();
  }, [device, zoom, manualScale, fitRequest]);
  useLayoutEffect(() => {
    if (zoom === "fit") stageRef.current?.scrollTo({ left: 0, top: 0 });
  }, [scale, zoom, fitRequest]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current,
      stage = stageRef.current,
      scaled = scaledRef.current;
    if (!viewport || !stage || !scaled) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const app = frameRef.current;
      if (!app) return;
      const bounds = viewport.getBoundingClientRect(),
        rect = app.getBoundingClientRect();
      const next = {
        left: rect.left - bounds.left,
        top: rect.top - bounds.top,
        width: rect.width,
        height: rect.height,
      };
      setScreen((current) =>
        current &&
        Object.keys(next).every(
          (key) =>
            Math.abs(
              current[key as keyof ScreenBounds] -
                next[key as keyof ScreenBounds],
            ) < 0.1,
        )
          ? current
          : next,
      );
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(queue);
    observer.observe(viewport);
    observer.observe(scaled);
    stage.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    queue();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stage.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [device, frameUrl, scale]);
  useEffect(() => {
    if (!frameUrl) return;
    const hello = () =>
      frameRef.current?.contentWindow?.postMessage(
        { type: "winston:hello", version: 1 },
        origin,
      );
    let interval: ReturnType<typeof setInterval>;
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== origin ||
        event.source !== frameRef.current?.contentWindow ||
        !event.data ||
        event.data.version !== 1
      )
        return;
      if (
        event.data.type === "winston:ready" &&
        event.data.prototype === "ttoa"
      ) {
        setStatus("ready");
        clearInterval(interval);
      }
      if (
        event.data.type === "winston:state" &&
        ["title", "playing", "result"].includes(event.data.phase) &&
        Number.isFinite(event.data.timeLeft)
      )
        setRunState({ phase: event.data.phase, timeLeft: event.data.timeLeft });
      if (
        event.data.type === "winston:applied" &&
        Number.isInteger(event.data.requestId)
      )
        lastAck.current = event.data.requestId;
    };
    window.addEventListener("message", receive);
    interval = setInterval(hello, 1000);
    hello();
    const timeout = setTimeout(
      () => setStatus((current) => (current === "ready" ? current : "preview")),
      12000,
    );
    return () => {
      window.removeEventListener("message", receive);
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [frameUrl, origin]);
  useEffect(() => {
    if (status !== "ready") return;
    const id = ++requestId.current;
    frameRef.current?.contentWindow?.postMessage(
      { type: "winston:apply", version: 1, requestId: id, settings },
      origin,
    );
    const timeout = setTimeout(() => {
      if (lastAck.current < id)
        setNotice(
          "The prototype hasn’t confirmed this change. Try reconnecting the preview.",
        );
    }, 3000);
    return () => clearTimeout(timeout);
  }, [settings, status, origin]);

  const baseline =
    allLoadouts.find((item) => item.id === baseId)?.settings ||
    originalSettings;
  const baselineName =
    allLoadouts.find((item) => item.id === baseId)?.name || "Original ink";
  function changed(keys: (keyof LabSettings)[]) {
    return keys.some(
      (key) => JSON.stringify(settings[key]) !== JSON.stringify(baseline[key]),
    );
  }
  function resetSection(keys: (keyof LabSettings)[]) {
    const next = { ...settings };
    for (const key of keys)
      Object.assign(next, { [key]: structuredClone(baseline[key]) });
    setSettings(next);
    setPreset(
      JSON.stringify(next) === JSON.stringify(baseline) ? baseId : "custom",
    );
    setNotice("Section reset.");
  }
  function sectionSummary(title: string, keys: (keyof LabSettings)[]) {
    return (
      <>
        <summary>
          <span>
            {title}
            {changed(keys) && (
              <i
                className="section-modified"
                title="Modified"
                aria-label="Modified"
              />
            )}
          </span>
        </summary>
        {changed(keys) && (
          <button
            className="section-reset"
            disabled={locked}
            title={`Reset to ${baselineName}`}
            onClick={() => resetSection(keys)}
          >
            Reset section
          </button>
        )}
      </>
    );
  }
  function change(patch: Partial<LabSettings>) {
    setSettings((current) => ({ ...current, ...patch }));
    setPreset("custom");
    setNotice("");
  }
  function choose(id: string) {
    const item = allLoadouts.find((item) => item.id === id);
    if (item) {
      setSettings(structuredClone(item.settings));
      setPreset(id);
      setBaseId(id);
      setNotice("");
    }
  }
  async function suggestLoadout() {
    if (suggesting) return;
    setSuggesting(true);
    setSuggestionSent(false);
    setNotice("");
    try {
      const response = await fetch("/api/sandbox/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: "ttoa",
          version: "v1",
          text: "Suggested loadout for Winston.",
          x: 0.5,
          y: 0.5,
          visibility: "private",
          website: "",
          context: {
            kind: "loadout-suggestion",
            device,
            preset: preset === "custom" ? baseId : preset,
            settings,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error || "The loadout couldn’t be suggested. Please try again.",
        );
      setSuggestionSent(true);
      setNotesRevision((current) => current + 1);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "The loadout couldn’t be suggested.",
      );
    } finally {
      setSuggesting(false);
    }
  }
  const locked = status !== "ready";
  const paletteFields: { key: keyof LabSettings["ink"]; label: string }[] = [
    { key: "waterTop", label: "Shallow water" },
    { key: "waterMid", label: "Water" },
    { key: "waterDeep", label: "Deep water" },
    { key: "voidTop", label: "Sky" },
    { key: "voidBottom", label: "Backdrop" },
    { key: "surface", label: "Surface + UI" },
    { key: "splat", label: "Accent" },
    { key: "rope", label: "Rope" },
    { key: "caustic", label: "Caustics" },
    { key: "rareGlow", label: "Rare glow" },
  ];
  return (
    <div className="studio lab-page">
      <a className="skip-link" href="#playground">
        Skip to playground
      </a>
      <StudioNav page="sandbox" />
      <main className="lab-main" id="playground">
        <div
          className={`lab-layout ${projectsOpen ? "projects-open" : ""} ${stylesOpen ? "styles-open" : ""} ${resizing ? "is-resizing" : ""} ${scrubbing ? "is-zooming" : ""}`}
          style={
            {
              "--project-width": `${widths.projects}px`,
              "--style-width": `${widths.styles}px`,
            } as CSSProperties
          }
        >
          <aside
            id="project-drawer"
            className="project-drawer"
            aria-label="Projects"
            inert={!projectsOpen}
          >
            <div className="drawer-inner">
              <div className="drawer-heading">
                <div>
                  <h2>Projects</h2>
                </div>
                <button
                  className="lab-icon-button"
                  aria-label="Close projects"
                  onClick={() => setProjectsOpen(false)}
                >
                  <CaretLeft size={18} />
                </button>
              </div>
              <button
                className="project-choice"
                aria-current="page"
                onClick={() => {
                  if (innerWidth < 1000) setProjectsOpen(false);
                }}
              >
                <img src="/images/sandbox/ttoa.webp" alt="" />
                <span>
                  <strong>Fisherman’s Nose</strong>
                </span>
              </button>
            </div>
          </aside>
          {projectsOpen && panelSeparator("projects")}
          <button
            className="drawer-tab projects-tab"
            aria-label={projectsOpen ? "Hide projects" : "Show projects"}
            title="Projects"
            aria-expanded={projectsOpen}
            aria-controls="project-drawer"
            onClick={() => {
              setProjectsOpen(!projectsOpen);
              if (innerWidth < 1000) setStylesOpen(false);
            }}
          >
            <SquaresFour size={17} />
            <span>Projects</span>
            {projectsOpen ? <CaretLeft size={12} /> : <CaretRight size={12} />}
          </button>
          <section
            className="preview-panel"
            aria-label="Interactive prototype preview"
          >
            <div className="lab-heading">
              <div className="lab-title-group">
                <h1>Fisherman’s Nose</h1>
                <span className="prototype-version">v1</span>
              </div>
              <div
                className="device-tabs"
                role="group"
                aria-label="Device preview"
              >
                <button
                  onClick={() => setDevice("phone")}
                  aria-label="Phone"
                  title="Phone"
                  aria-pressed={device === "phone"}
                >
                  <DeviceMobile
                    size={20}
                    weight={device === "phone" ? "fill" : "regular"}
                  />
                </button>
                <button
                  onClick={() => setDevice("laptop")}
                  aria-label="Laptop"
                  title="Laptop"
                  aria-pressed={device === "laptop"}
                >
                  <Laptop
                    size={21}
                    weight={device === "laptop" ? "fill" : "regular"}
                  />
                </button>
              </div>
              <div className="lab-heading-actions">
                <div
                  className="preview-toolbar"
                  role="group"
                  aria-label="Prototype actions"
                >
                  <button
                    className="lab-icon-button"
                    aria-label="Restart prototype"
                    title="Restart prototype"
                    onClick={() => setRestart((value) => value + 1)}
                  >
                    <ArrowCounterClockwise size={18} />
                  </button>
                  <a
                    className="lab-source"
                    aria-label="Open prototype in a new tab"
                    title="Open prototype in a new tab"
                    href={ttoaPrototype.liveUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ArrowSquareOut size={20} />
                  </a>
                </div>
              </div>
            </div>
            <div className="stage-viewport" ref={viewportRef}>
              <div className="device-stage" ref={stageRef}>
                <div className="device-canvas">
                  <div
                    className="scaled-device"
                    ref={scaledRef}
                    style={{
                      width:
                        (device === "phone" ? 402 : 1304) *
                        Math.max(0.01, scale),
                      height:
                        (device === "phone" ? 786 : 836) *
                        Math.max(0.01, scale),
                    }}
                  >
                    <div
                      className="mirroring-toolbar"
                      aria-label="Simulator sizing"
                    >
                      <span>{device === "phone" ? "iPhone" : "Laptop"}</span>
                      <button
                        aria-label="Fit simulator"
                        title="Fit to canvas"
                        aria-pressed={zoom === "fit"}
                        onClick={fitToCanvas}
                      >
                        <CornersOut size={15} />
                      </button>
                      <button
                        aria-label="Actual size"
                        title="Actual size · 100%"
                        aria-pressed={zoom === "actual"}
                        onClick={() => setZoom("actual")}
                      >
                        <ArrowsInSimple size={15} />
                      </button>
                    </div>
                    <div
                      className={`device-hardware device-${device}`}
                      style={{ transform: `scale(${Math.max(0.01, scale)})` }}
                    >
                      {device === "phone" && (
                        <div className="phone-status-bar" aria-hidden="true">
                          <span className="device-island" />
                        </div>
                      )}
                      {frameUrl && (
                        <iframe
                          key={`${restart}-${frameUrl}`}
                          ref={frameRef}
                          src={frameUrl}
                          title="Fisherman’s Nose interactive prototype"
                          width={device === "phone" ? 390 : 1280}
                          height={device === "phone" ? 694 : 800}
                          allow="camera; autoplay; fullscreen; web-share"
                          sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals"
                          referrerPolicy="strict-origin-when-cross-origin"
                          onLoad={() => {
                            setLoaded(true);
                            frameRef.current?.contentWindow?.postMessage(
                              { type: "winston:hello", version: 1 },
                              origin,
                            );
                          }}
                          onError={() => {
                            setLoaded(true);
                            setStatus("error");
                          }}
                        />
                      )}
                      {!loaded && (
                        <div className="simulator-loading" role="status">
                          <CircleNotch size={26} />
                          <span>Opening prototype…</span>
                        </div>
                      )}
                      {device === "phone" && (
                        <span
                          className="device-home-indicator"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
              <SandboxComments
                project="ttoa"
                context={{ device, settings }}
                screen={screen}
                notesRevision={notesRevision}
                prototypeRef={frameRef}
                prototypeOrigin={origin}
                onApplyLoadout={
                  locked
                    ? undefined
                    : (next) => {
                        setSettings(structuredClone(next));
                        setBaseId("original");
                        setPreset("custom");
                        setNotice("Suggested loadout applied.");
                      }
                }
              />
            </div>
            <div className="canvas-statusbar">
              <div className="canvas-zoom">
                <button aria-pressed={zoom === "fit"} onClick={fitToCanvas}>
                  Fit
                </button>
                <button
                  aria-label="Actual size 100%"
                  aria-pressed={zoom === "actual"}
                  onClick={() => setZoom("actual")}
                >
                  100%
                </button>
                <span
                  className="zoom-scrubber"
                  role="slider"
                  aria-label="Preview scale"
                  aria-valuemin={1}
                  aria-valuemax={200}
                  aria-valuenow={Math.round(scale * 100)}
                  aria-valuetext={`${Math.round(scale * 100)} percent`}
                  aria-orientation="horizontal"
                  tabIndex={0}
                  title="Drag to zoom · Arrow keys to adjust · Double-click to fit"
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    zoomGrab.current = { x: event.clientX, scale, mode: zoom };
                    setScrubbing(true);
                  }}
                  onPointerMove={(event) => {
                    const grab = zoomGrab.current;
                    if (grab)
                      changeZoom(grab.scale + (event.clientX - grab.x) * 0.005);
                  }}
                  onPointerUp={() => {
                    zoomGrab.current = null;
                    setScrubbing(false);
                  }}
                  onPointerCancel={() => {
                    const grab = zoomGrab.current;
                    if (grab) {
                      setManualScale(grab.scale);
                      setZoom(grab.mode);
                    }
                    zoomGrab.current = null;
                    setScrubbing(false);
                  }}
                  onLostPointerCapture={() => {
                    zoomGrab.current = null;
                    setScrubbing(false);
                  }}
                  onDoubleClick={fitToCanvas}
                  onKeyDown={(event) => {
                    if (
                      ![
                        "ArrowLeft",
                        "ArrowRight",
                        "ArrowUp",
                        "ArrowDown",
                        "Home",
                        "End",
                      ].includes(event.key)
                    )
                      return;
                    event.preventDefault();
                    if (event.key === "Home") fitToCanvas();
                    else if (event.key === "End") setZoom("actual");
                    else
                      changeZoom(
                        scale +
                          (["ArrowRight", "ArrowUp"].includes(event.key)
                            ? 1
                            : -1) *
                            (event.shiftKey ? 0.1 : 0.01),
                      );
                  }}
                >
                  {Math.round(scale * 100)}%
                </span>
              </div>
            </div>
            {(status === "preview" || status === "error") && (
              <div className="bridge-note">
                The prototype is playable. Style changes are temporarily
                unavailable.
                <button onClick={() => setRestart((value) => value + 1)}>
                  Reconnect
                </button>
              </div>
            )}
          </section>
          {stylesOpen && panelSeparator("styles")}
          <button
            className="drawer-tab styles-tab"
            aria-label={stylesOpen ? "Hide style editor" : "Show style editor"}
            title="Style & feel"
            aria-expanded={stylesOpen}
            aria-controls="style-drawer"
            onClick={() => {
              setStylesOpen(!stylesOpen);
              if (innerWidth < 1000) setProjectsOpen(false);
            }}
          >
            <SlidersHorizontal size={17} />
            <span>Style & feel</span>
            {stylesOpen ? <CaretRight size={12} /> : <CaretLeft size={12} />}
          </button>
          <aside
            id="style-drawer"
            className="style-editor"
            aria-labelledby="editor-title"
            inert={!stylesOpen}
          >
            <div className="drawer-inner">
              <div className="editor-heading">
                <div>
                  <h2 id="editor-title">Style & feel</h2>
                </div>

                <button
                  className="lab-icon-button"
                  aria-label="Reset to original loadout"
                  disabled={locked}
                  onClick={() => choose("original")}
                >
                  <ArrowCounterClockwise size={17} />
                </button>
              </div>
              <label className="editor-field">
                Starting loadout
                <select
                  value={preset}
                  disabled={locked}
                  onChange={(event) => choose(event.target.value)}
                >
                  {allLoadouts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                  {preset === "custom" && (
                    <option value="custom">Custom changes</option>
                  )}
                </select>
              </label>
              <p className="loadout-description">
                {allLoadouts.find((item) => item.id === preset)?.description ||
                  "Your own combination. Keep playing while you tune."}
              </p>
              <details className="editor-section" open>
                {sectionSummary("Typography", ["font"])}
                <fieldset disabled={locked} aria-label="Typography">
                  <label className="editor-field">
                    Interface font
                    <select
                      value={settings.font}
                      onChange={(event) =>
                        change({
                          font: event.target.value as LabSettings["font"],
                        })
                      }
                    >
                      <option value="original">Original rounded</option>
                      <option value="editorial">Editorial serif</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </label>
                  <p className="editor-hint">
                    Changes interface text. Lettering baked into artwork stays
                    original.
                  </p>
                </fieldset>
              </details>
              <details className="editor-section" open>
                {sectionSummary("Color palette", ["ink"])}
                <fieldset disabled={locked} aria-label="Color palette">
                  <div className="palette-editor">
                    {paletteFields.map((field) => (
                      <label key={field.key}>
                        <input
                          type="color"
                          aria-label={field.label}
                          value={settings.ink[field.key]}
                          onChange={(event) =>
                            change({
                              ink: {
                                ...settings.ink,
                                [field.key]: event.target.value,
                              },
                            })
                          }
                        />
                        <span>{field.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </details>
              <details className="editor-section" open>
                {sectionSummary("Components & layout", ["button", "layout"])}
                <fieldset disabled={locked} aria-label="Components & layout">
                  <label className="editor-field">
                    Start button
                    <select
                      value={settings.button}
                      onChange={(event) =>
                        change({
                          button: event.target.value as LabSettings["button"],
                        })
                      }
                    >
                      <option value="artwork">Original artwork</option>
                      <option value="soft">Soft fill</option>
                      <option value="outline">Outline</option>
                    </select>
                  </label>
                  <label className="editor-field">
                    Screen spacing
                    <select
                      value={settings.layout}
                      onChange={(event) =>
                        change({
                          layout: event.target.value as LabSettings["layout"],
                        })
                      }
                    >
                      <option value="original">Original</option>
                      <option value="roomy">Roomy</option>
                      <option value="compact">Compact</option>
                    </select>
                  </label>
                </fieldset>
              </details>
              <details className="editor-section" open>
                {sectionSummary("Game feel", [
                  "currentStrength",
                  "ropeDamping",
                  "waveAmplitude",
                ])}
                <fieldset disabled={locked} aria-label="Game feel">
                  <label className="editor-slider">
                    Current strength<output>{settings.currentStrength}</output>
                    <input
                      aria-label="Current strength"
                      type="range"
                      min="0"
                      max="500"
                      step="10"
                      value={settings.currentStrength}
                      onChange={(event) =>
                        change({ currentStrength: Number(event.target.value) })
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    Rope momentum
                    <output>{settings.ropeDamping.toFixed(3)}</output>
                    <input
                      aria-label="Rope momentum"
                      type="range"
                      min="0.95"
                      max="0.999"
                      step="0.001"
                      value={settings.ropeDamping}
                      onChange={(event) =>
                        change({ ropeDamping: Number(event.target.value) })
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    Wave height<output>{settings.waveAmplitude}</output>
                    <input
                      aria-label="Wave height"
                      type="range"
                      min="0"
                      max="45"
                      step="1"
                      value={settings.waveAmplitude}
                      onChange={(event) =>
                        change({ waveAmplitude: Number(event.target.value) })
                      }
                    />
                  </label>
                </fieldset>
              </details>
              <details className="editor-section" open>
                <summary>Test setup</summary>
                <fieldset aria-label="Test setup">
                  <label className="editor-field">
                    Controls
                    <select
                      value={input}
                      onChange={(event) =>
                        setInput(event.target.value as "touch" | "camera")
                      }
                    >
                      <option value="touch">Drag / touch</option>
                      <option value="camera">Camera / face tracking</option>
                    </select>
                  </label>
                  <p className="editor-hint">
                    {input === "camera"
                      ? "Press Start fishing inside the simulator to request camera access. If no prompt appears, use the Prototype link to check browser permissions outside the simulator."
                      : "Drag mode never requests camera access. Choose Camera / face tracking to test with your webcam."}
                  </p>
                  {input === "touch" && (
                    <button
                      className="lab-test-run"
                      disabled={
                        locked ||
                        input !== "touch" ||
                        runState.phase !== "title"
                      }
                      onClick={() =>
                        frameRef.current?.contentWindow?.postMessage(
                          {
                            type: "winston:action",
                            version: 1,
                            action: "start-touch",
                          },
                          origin,
                        )
                      }
                    >
                      {runState.phase === "playing"
                        ? `Playing · ${runState.timeLeft}s`
                        : runState.phase === "result"
                          ? "Run finished · restart to play"
                          : "Start touch run"}
                    </button>
                  )}
                </fieldset>
              </details>
              <div className="save-loadout">
                <div className="save-loadout-heading">
                  <span>Loadout</span>
                  <button
                    disabled={
                      locked ||
                      !changed(Object.keys(settings) as (keyof LabSettings)[])
                    }
                    onClick={() => {
                      setSettings(structuredClone(baseline));
                      setPreset(baseId);
                      setNotice("Changes reset.");
                    }}
                  >
                    Reset changes
                  </button>
                </div>
                <button
                  className="lab-save"
                  data-sent={suggestionSent}
                  disabled={suggesting}
                  onClick={() => void suggestLoadout()}
                >
                  <span className="suggest-label" aria-hidden={suggestionSent}>
                    <PaperPlaneTilt size={15} />
                    {suggesting ? "Sending suggestion…" : "Suggest current loadout to Winston"}
                  </span>
                  <span className="suggest-confirmation" aria-hidden={!suggestionSent}>
                    <Check size={15} weight="bold" />
                    Sent!
                  </span>
                </button>
              </div>
              <span className="sr-only" role="status">
                {suggestionSent ? "Loadout suggestion sent." : ""}
              </span>
              {notice && (
                <p className="editor-notice" role="status">
                  {notice}
                </p>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
