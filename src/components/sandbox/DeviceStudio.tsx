"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { ScreenBounds } from "@/lib/sandbox-geometry";
import { deviceStudioMetrics, homePose, type StudioDevice, type StudioPose } from "./DeviceStudioGeometry";
import type { createDeviceRenderer } from "./DeviceStudioRenderer";
import "./DeviceStudio.css";

export { deviceStudioMetrics };

type Props = {
  device: StudioDevice;
  scale: number;
  moving: boolean;
  resetKey: number;
  onScreenChange: (bounds: ScreenBounds | null) => void;
  onExitMove: () => void;
  onAvailabilityChange?: (available: boolean) => void;
  children: ReactNode;
};
type Options = Pick<Props, "device" | "scale" | "moving" | "resetKey">;
type Callbacks = Pick<Props, "onScreenChange" | "onExitMove" | "onAvailabilityChange">;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
type Contact = { x: number; y: number };

function mountStudio(host: HTMLElement, display: HTMLDivElement, canvas: HTMLCanvasElement,
  gesture: HTMLDivElement, floor: HTMLDivElement, initial: Options, callbacks: () => Callbacks) {
  let options = initial;
  let pose = homePose(), target = homePose();
  let width = 1, height = 1, frame = 0, previous = 0;
  let engine: ReturnType<typeof createDeviceRenderer> | undefined;
  let activeModel = false, alive = true, generation = 0;
  let lastBounds: ScreenBounds | null | undefined;
  const contacts = new Map<number, Contact>();
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let mouseAction: "orbit" | "pan" | "roll" = "orbit";

  function notify(bounds: ScreenBounds | null) {
    if (lastBounds === bounds) return;
    if (bounds && lastBounds && Math.abs(bounds.left - lastBounds.left) < .08
      && Math.abs(bounds.top - lastBounds.top) < .08 && Math.abs(bounds.width - lastBounds.width) < .08
      && Math.abs(bounds.height - lastBounds.height) < .08) return;
    lastBounds = bounds;
    callbacks().onScreenChange(bounds);
  }
  function schedule() {
    if (!frame && alive && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function draw(time: number) {
    frame = 0;
    const dt = previous ? Math.min(.06, (time - previous) / 1000) : 1 / 60;
    previous = time;
    let unsettled = false;
    const blend = reduceMotion.matches ? 1 : 1 - Math.exp(-19 * dt);
    for (const key of Object.keys(target) as (keyof StudioPose)[]) {
      const diff = target[key] - pose[key];
      const tolerance = key === "panX" || key === "panY" ? .12 : .0004;
      if (Math.abs(diff) <= tolerance || blend === 1) pose[key] = target[key];
      else { pose[key] += diff * blend; unsettled = true; }
    }
    const m = deviceStudioMetrics[options.device];
    const scale = Math.max(.01, options.scale);
    const w = m.screenWidth * scale, h = m.screenHeight * scale;
    const centerY = height / 2 - scale * (m.screenWidth / m.glassWidth) * m.centerLift;
    let front = true;
    let shadowX = width / 2 + pose.panX, shadowY = centerY + m.height * scale / 2, shadowWidth = w * 1.25;
    if (engine && activeModel) {
      const result = engine.draw(options.device, pose, width, height, scale);
      display.style.transform = result.transform;
      front = result.front;
      shadowX = result.shadowX; shadowY = result.shadowY; shadowWidth = result.shadowWidth;
    } else {
      display.style.transform = `translate(${(width - w) / 2 + pose.panX}px, ${centerY - h / 2 + pose.panY}px) scale(${scale})`;
    }
    display.style.visibility = front ? "visible" : "hidden";
    const tilted = Math.abs(pose.pitch) + Math.abs(pose.yaw) + Math.abs(pose.roll) > .001 || Math.abs(pose.zoom - 1) > .001;
    const interactive = !options.moving && !tilted;
    const inert = !interactive;
    if (display.inert !== inert) display.inert = inert;
    floor.style.transform = `translate(${shadowX - shadowWidth / 2}px, ${shadowY - 1}px) translateY(-50%) scaleX(${shadowWidth / width})`;
    notify(interactive ? { left: (width - w) / 2 + pose.panX, top: centerY - h / 2 + pose.panY, width: w, height: h } : null);
    if (unsettled) schedule(); else previous = 0;
  }
  function availability(value: boolean) {
    activeModel = value;
    host.dataset.deviceModel = value ? "ready" : "fallback";
    callbacks().onAvailabilityChange?.(value);
  }
  function fail() {
    availability(false);
    host.dataset.deviceReady = "true";
    if (options.moving) callbacks().onExitMove();
    pose = homePose();
    target = homePose();
    schedule();
  }
  async function load() {
    const ticket = ++generation;
    availability(false);
    host.dataset.deviceReady = "false";
    schedule();
    if (!engine) return;
    try {
      const model = await engine.prepare(options.device);
      if (!alive || ticket !== generation) return;
      engine.show(model);
      availability(true);
      if (options.moving) presentationAngle();
      if (frame) cancelAnimationFrame(frame);
      draw(performance.now());
      host.dataset.deviceReady = "true";
    } catch {
      if (alive && ticket === generation) fail();
    }
  }
  async function init() {
    try {
      const { createDeviceRenderer } = await import("./DeviceStudioRenderer");
      if (!alive) return;
      engine = createDeviceRenderer(canvas);
      await load();
    } catch {
      if (alive) fail();
    }
  }
  function reset() {
    pose.yaw = wrap(pose.yaw); pose.roll = wrap(pose.roll);
    target = homePose();
    schedule();
  }
  function presentationAngle() {
    target.yaw = options.device === "phone" ? -.48 : -.34;
    target.pitch = options.device === "phone" ? .1 : .035;
    target.zoom = options.device === "laptop" ? .86 : .95;
    gesture.focus({ preventScroll: true });
  }
  function configure(next: Options) {
    const old = options;
    options = next;
    if (old.device === next.device && old.scale === next.scale && old.moving === next.moving && old.resetKey === next.resetKey) return;
    if (old.device !== next.device) {
      pose = homePose(); reset();
      contacts.clear();
      void load();
    } else if (next.moving !== old.moving) {
      contacts.clear();
      gesture.removeAttribute("data-dragging");
      reset();
      if (next.moving && activeModel) presentationAngle();
    } else if (next.resetKey !== old.resetKey) reset();
    else if (next.scale !== old.scale && !next.moving) limitFrontPan();
    schedule();
  }
  function limitFrontPan() {
    const m = deviceStudioMetrics[options.device];
    const maxX = Math.max(0, (options.scale * m.width - width) / 2 + 12);
    const maxY = Math.max(0, (options.scale * m.height - height) / 2 + 12);
    target.panX = clamp(target.panX, -maxX, maxX);
    target.panY = clamp(target.panY, -maxY, maxY);
  }
  function pan(dx: number, dy: number) {
    target.panX = clamp(target.panX + dx, -width * .85, width * .85);
    target.panY = clamp(target.panY + dy, -height * .85, height * .85);
  }
  function zoom(factor: number) {
    target.zoom = clamp(target.zoom * factor, .32, 3.4);
  }
  function orbit(dx: number, dy: number) {
    const speed = Math.PI * 1.32 / Math.max(230, Math.min(width, height));
    target.yaw += dx * speed;
    target.pitch = clamp(target.pitch + dy * speed, -Math.PI / 2 + .025, Math.PI / 2 - .025);
  }
  function down(event: PointerEvent) {
    if (!options.moving || !activeModel) return;
    event.preventDefault();
    gesture.focus({ preventScroll: true });
    gesture.setPointerCapture(event.pointerId);
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    mouseAction = event.altKey ? "roll" : event.shiftKey || event.button === 1 || event.button === 2 ? "pan" : "orbit";
    gesture.dataset.dragging = "true";
  }
  function move(event: PointerEvent) {
    const from = contacts.get(event.pointerId);
    if (!from) return;
    if (event.pointerType === "mouse" && event.buttons === 0) { up(event); return; }
    const to = { x: event.clientX, y: event.clientY };
    const dx = to.x - from.x, dy = to.y - from.y;
    if (contacts.size === 2) {
      const other = [...contacts.entries()].find(([id]) => id !== event.pointerId)![1];
      const ax = from.x - other.x, ay = from.y - other.y;
      const bx = to.x - other.x, by = to.y - other.y;
      const oldDistance = Math.hypot(ax, ay), newDistance = Math.hypot(bx, by);
      pan(dx / 2, dy / 2);
      if (oldDistance > 6 && newDistance > 6) {
        zoom(newDistance / oldDistance);
        target.roll -= wrap(Math.atan2(by, bx) - Math.atan2(ay, ax));
      }
    } else if (contacts.size === 1) {
      if (mouseAction === "pan" || event.shiftKey) pan(dx, dy);
      else if (mouseAction === "roll" || event.altKey) target.roll -= dx * .01;
      else orbit(dx, dy);
    }
    contacts.set(event.pointerId, to);
    schedule();
  }
  function up(event: PointerEvent) {
    contacts.delete(event.pointerId);
    if (!contacts.size) gesture.removeAttribute("data-dragging");
  }
  function cancelGesture() {
    contacts.clear();
    gesture.removeAttribute("data-dragging");
  }
  function wheel(event: WheelEvent) {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    if (options.moving) {
      event.preventDefault();
      zoom(Math.exp(-clamp(event.deltaY * unit, -200, 200) * .0028));
    } else {
      const beforeX = target.panX, beforeY = target.panY;
      target.panX -= (event.shiftKey ? event.deltaY : event.deltaX) * unit;
      target.panY -= (event.shiftKey ? 0 : event.deltaY) * unit;
      limitFrontPan();
      if (beforeX === target.panX && beforeY === target.panY) return;
      event.preventDefault();
    }
    schedule();
  }
  function key(event: KeyboardEvent) {
    if (!options.moving) return;
    const step = Math.PI / 12;
    switch (event.key) {
      case "ArrowRight": event.shiftKey ? pan(24, 0) : target.yaw += step; break;
      case "ArrowLeft": event.shiftKey ? pan(-24, 0) : target.yaw -= step; break;
      case "ArrowUp": event.shiftKey ? pan(0, -24) : target.pitch = clamp(target.pitch - step, -1.54, 1.54); break;
      case "ArrowDown": event.shiftKey ? pan(0, 24) : target.pitch = clamp(target.pitch + step, -1.54, 1.54); break;
      case "q": case "Q": target.roll += step; break;
      case "e": case "E": target.roll -= step; break;
      case "+": case "=": zoom(1.1); break;
      case "-": case "_": zoom(1 / 1.1); break;
      case "Home": reset(); break;
      case "Escape": callbacks().onExitMove(); break;
      default: return;
    }
    event.stopPropagation(); event.preventDefault(); schedule();
  }
  function context(event: Event) { if (options.moving) event.preventDefault(); }
  function measure() {
    width = Math.max(1, host.clientWidth); height = Math.max(1, host.clientHeight);
    if (!options.moving) limitFrontPan();
    schedule();
  }
  function lost(event: Event) { event.preventDefault(); ++generation; fail(); }
  function restored() { engine?.dispose(); engine = undefined; void init(); }
  function visibility() { if (!document.hidden) schedule(); }
  const observer = new ResizeObserver(measure);
  observer.observe(host); measure();
  gesture.addEventListener("pointerdown", down);
  // Some browsers release explicit capture as the pointer crosses a live
  // iframe compositor layer. Continue the active gesture until its actual up.
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("blur", cancelGesture);
  gesture.addEventListener("contextmenu", context);
  gesture.addEventListener("keydown", key);
  host.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  document.addEventListener("visibilitychange", visibility);
  void init();
  return {
    configure,
    dispose() {
      alive = false; ++generation;
      cancelAnimationFrame(frame); observer.disconnect();
      gesture.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", cancelGesture);
      gesture.removeEventListener("contextmenu", context);
      gesture.removeEventListener("keydown", key);
      host.removeEventListener("wheel", wheel);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      document.removeEventListener("visibilitychange", visibility);
      engine?.dispose();
    },
  };
}

export default function DeviceStudio(props: Props) {
  const { device, moving, children } = props;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef<HTMLDivElement>(null);
  const gesture = useRef<HTMLDivElement>(null);
  const floor = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof mountStudio>>(undefined);
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; instance.current?.configure(props); }, [props]);
  useLayoutEffect(() => {
    instance.current = mountStudio(host.current!, display.current!, canvas.current!, gesture.current!, floor.current!,
      latest.current, () => latest.current);
    return () => { instance.current?.dispose(); instance.current = undefined; };
  }, []);
  const m = deviceStudioMetrics[device];
  const radius = m.radius * m.screenWidth / m.glassWidth;
  return (
    <div className="device-studio" data-device={device} data-moving={moving} data-device-ready="false" ref={host}>
      <div className="device-studio-floor" aria-hidden="true" ref={floor} />
      <div className="device-studio-display" ref={display}
        style={{ width: m.screenWidth, height: m.screenHeight, borderRadius: radius }}>
        <div className="device-studio-glass">
          {children}
          {device === "phone" && <span className="device-studio-island" aria-hidden="true" />}
        </div>
      </div>
      <canvas className="device-studio-hardware" ref={canvas} aria-hidden="true" />
      <div className="device-studio-gesture" ref={gesture} role="group" tabIndex={moving ? 0 : -1}
        aria-hidden={!moving} aria-label={`Move the ${device}. Drag to rotate, shift-drag to pan, scroll to zoom. Use the arrow keys to rotate, Shift and arrows to pan, plus and minus to zoom, Q and E to roll, and Home to reset.`} />
    </div>
  );
}
