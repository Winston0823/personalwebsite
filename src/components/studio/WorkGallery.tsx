"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowUp, ArrowDown } from "@phosphor-icons/react";
import { projects } from "@/lib/detail-content";
import type { Project } from "@/lib/detail-types";
import { projectPath, projectSlug } from "@/lib/project-paths";
import { galleryCovers } from "./gallery-covers";
import GalleryTitleInk, { GalleryTitleText } from "./GalleryTitleInk";

const ordered = [...projects].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

function useTypedTitle(project: Project) {
  const [display, setDisplay] = useState({ project, text: project.title });
  const writing = useRef(display);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      clearTimeout(timer);
      const current = writing.current;
      const deleting = current.project !== project && current.text.length > 0 && !motion.matches;
      // The outgoing letters keep their face until the last one is erased.
      const next = deleting
        ? { project: current.project, text: current.text.slice(0, -1) }
        : { project, text: motion.matches ? project.title : project.title.slice(0, current.text.length + 1) };
      writing.current = next;
      setDisplay(next);
      if (next.project !== project || next.text !== project.title) {
        timer = setTimeout(tick, deleting ? 10 : 24);
      }
    }
    if (writing.current.project !== project || writing.current.text !== project.title) tick();
    motion.addEventListener("change", tick);
    return () => { clearTimeout(timer); motion.removeEventListener("change", tick); };
  }, [project]);
  return display;
}

export default function WorkGallery() {
  const track = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [filter, setFilter] = useState("all");
  const list = ordered.filter(p => filter === "all" || (filter === "games") === (p.domain === "games"));
  const [index, setIndex] = useState(0);
  const active = Math.min(index, list.length - 1);
  const project = list[active];
  const title = useTypedTitle(project);
  const titleSlug = projectSlug(title.project);
  const stackArticle = titleSlug === "the-unrealtor";
  const capitals = titleSlug === "usc-formula-electric" || titleSlug === "assassins-weakness-is-love";
  const displayText = capitals ? title.text.toUpperCase() : title.text;
  const fullTitle = capitals ? title.project.title.toUpperCase() : title.project.title;
  const count = list.length;
  const moveBy = useCallback((units: number) => {
    const section = track.current!;
    const stride = (section.offsetHeight - stage.current!.offsetHeight) / Math.max(1, count - 1);
    if (!stride) return false;
    const top = section.getBoundingClientRect().top;
    const current = Math.max(0, Math.min(count - 1, Math.round(-top / stride)));
    const next = Math.max(0, Math.min(count - 1, current + units));
    if (next === current) return false;
    // Move the document to its stop now. The pinned stage animates there,
    // so a second tick or a reversal can retarget it on the very next frame.
    window.scrollTo({ top: window.scrollY + top + stride * next, behavior: "instant" });
    return true;
  }, [count]);

  useEffect(() => {
    const section = track.current!;
    const view = stage.current!;
    let lastWheel = -Infinity, lastDirection = 0, lastMode = -1, wheelUnit = 0;
    let input: "unknown" | "wheel" | "trackpad" = "unknown";
    let tookStep = false;
    let accumulated = 0;

    function pinned(rect: DOMRect) {
      return rect.top <= 1 && rect.bottom >= view.offsetHeight - 2;
    }
    function wheel(event: WheelEvent) {
      const mode = event.deltaMode;
      const magnitude = Math.abs(event.deltaY);
      if (event.defaultPrevented || event.ctrlKey || !magnitude || Math.abs(event.deltaX) > magnitude) return;
      const rect = section.getBoundingClientRect();
      if (!pinned(rect)) return;
      const direction = Math.sign(event.deltaY);
      const gap = event.timeStamp - lastWheel;
      const fresh = gap > 150 || direction !== lastDirection || mode !== lastMode;
      if (fresh) {
        // A mouse can reverse with a coalesced event. Keep its measured unit
        // when the new event is an integral multiple, across either direction.
        const multiple = wheelUnit ? Math.round(magnitude / wheelUnit) : 0;
        const calibrated = input === "wheel" && lastMode === mode && gap < 1200 &&
          multiple >= 1 && Math.abs(magnitude - multiple * wheelUnit) < .35;
        // Chromium can combine the first few physical notches into one event.
        // Its native wheel count corroborates the pixel unit in that case.
        const nativeDelta = Math.abs((event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0);
        const nativeTicks = Math.round(nativeDelta / 120);
        const firstUnit = nativeTicks > 1 && Math.abs(nativeDelta - nativeTicks * 120) < 1
          ? magnitude / nativeTicks : magnitude;
        const conventional = firstUnit === 100 || firstUnit === 120;
        if (!calibrated) wheelUnit = conventional ? firstUnit : magnitude;
        input = calibrated || mode !== 0 || conventional ? "wheel" : "unknown";
        tookStep = false;
        accumulated = 0;
      }
      lastWheel = event.timeStamp;
      lastDirection = direction;
      lastMode = mode;
      const units = Math.max(1, Math.round(magnitude / wheelUnit));
      const quantized = Math.abs(magnitude - units * wheelUnit) < .35;
      if (!fresh && input !== "trackpad") {
        // Repeated coarse pulses establish a mouse's unit even with custom
        // wheel settings. Later events may contain several of those ticks.
        if (quantized && (input === "wheel" || (wheelUnit >= 12 && units === 1))) input = "wheel";
        else if (mode === 0) input = "trackpad";
      }
      if (input !== "wheel") {
        if (tookStep) { event.preventDefault(); return; }
        accumulated += magnitude;
        if (accumulated < 8) {
          const room = direction > 0 ? rect.bottom > view.offsetHeight + 2 : rect.top < -1;
          if (room) event.preventDefault();
          return;
        }
      }
      if (moveBy(direction * (input === "wheel" ? units : 1))) {
        tookStep = true;
        event.preventDefault();
      }
    }
    let startX = 0, startY = 0, swiped = false;
    function touchStart(e: TouchEvent) {
      startX = e.touches[0].clientX; startY = e.touches[0].clientY; swiped = false;
    }
    function touchMove(e: TouchEvent) {
      if (e.touches.length !== 1) return;
      if (swiped) { if (e.cancelable) e.preventDefault(); return; }
      const dy = startY - e.touches[0].clientY;
      if (Math.abs(dy) < 4 || Math.abs(dy) < Math.abs(startX - e.touches[0].clientX)) return;
      if (e.cancelable && pinned(section.getBoundingClientRect()) && moveBy(Math.sign(dy))) {
        swiped = true;
        e.preventDefault();
      }
    }
    window.addEventListener("wheel", wheel, { passive: false });
    view.addEventListener("touchstart", touchStart, { passive: true });
    view.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      window.removeEventListener("wheel", wheel);
      view.removeEventListener("touchstart", touchStart);
      view.removeEventListener("touchmove", touchMove);
    };
  }, [moveBy, filter]);
  useLayoutEffect(() => {
    const section = track.current!;
    const view = stage.current!;
    const layer = canvas.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let surface: ReturnType<typeof import("./gallery-surface").mountGallerySurface> | undefined;
    let alive = true, generation = 0, frame = 0, previous = 0;
    let position = NaN, target = 0, velocity = 0, bend = 0;
    let visible = true, idleTimer = 0, idleFrame = 0, lastIdle = 0;
    function stopIdle() {
      clearTimeout(idleTimer);
      cancelAnimationFrame(idleFrame);
      idleTimer = idleFrame = lastIdle = 0;
    }
    function startIdle() {
      if (!surface || !visible || document.hidden || reduced.matches || idleFrame || idleTimer) return;
      lastIdle ||= performance.now();
      const queueFrame = () => {
        idleTimer = 0;
        idleFrame = requestAnimationFrame(now => {
          idleFrame = 0;
          // The paper can react at 60 Hz even on high-refresh screens. Project
          // interaction uses its own animation loop at the display's refresh rate.
          const interval = 1000 / 60;
          if (!surface?.sandActive || Math.floor(now / interval) !== Math.floor(lastIdle / interval)) {
            surface?.renderIdle(Math.min(.12, (now - lastIdle) / 1000));
            lastIdle = now;
          }
          startIdle();
        });
      };
      if (surface.sandActive) queueFrame();
      else idleTimer = window.setTimeout(queueFrame, 32);
    }
    function draw(now: number) {
      frame = 0;
      const dt = previous ? Math.min(.05, (now - previous) / 1000) : 1 / 60;
      previous = now;
      // A critically damped spring carries velocity between wheel targets.
      const offset = position - target;
      const frequency = 22;
      const impulse = (velocity + frequency * offset) * dt;
      const decay = Math.exp(-frequency * dt);
      position = target + (offset + impulse) * decay;
      velocity = (velocity - frequency * impulse) * decay;
      if ((Math.abs(target - position) < .0004 && Math.abs(velocity) < .012) || reduced.matches) {
        position = target;
        velocity = 0;
      }
      const speed = Math.max(-1, Math.min(1, velocity * .2));
      bend += (speed - bend) * (1 - Math.exp(-17 * dt));
      view.style.setProperty("--position", String(position));
      const rippling = surface?.draw(position, bend, dt, target);
      setIndex(Math.round(position));
      if (rippling || position !== target || Math.abs(bend) > .002) frame = requestAnimationFrame(draw);
      else {
        previous = 0;
        startIdle();
      }
    }
    function schedule() {
      stopIdle();
      if (!visible || document.hidden) {
        cancelAnimationFrame(frame);
        frame = previous = 0;
        return;
      }
      const travel = section.offsetHeight - view.offsetHeight;
      const fraction = travel > 0 ? -section.getBoundingClientRect().top / travel : 0;
      const raw = Math.min(1, Math.max(0, fraction)) * (count - 1);
      const t = raw % 1;
      // Quicker through the gap, slower around the featured artwork.
      target = Math.floor(raw) + t * t * (3 - 2 * t);
      if (!Number.isFinite(position)) position = target;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function setupSurface() {
      const request = ++generation;
      surface?.dispose();
      surface = undefined;
      schedule();
      if (reduced.matches) return;
      import("./gallery-surface").then(({ mountGallerySurface }) => {
        if (!alive || request !== generation) return;
        surface = mountGallerySurface(view.querySelector<HTMLElement>(".gallery-art")!, layer);
        schedule();
      }).catch(() => { /* The DOM gallery handles devices without WebGL. */ });
    }
    let lastPointer: { id: number; x: number; y: number; time: number } | undefined;
    function forgetPointer() {
      lastPointer = undefined;
      surface?.resetPointer();
    }
    function handleSample(event: PointerEvent) {
      const { pointerId: id, clientX: x, clientY: y, timeStamp: time } = event;
      const from = lastPointer;
      lastPointer = { id, x, y, time };
      if (from?.id !== id || (from.x === x && from.y === y)) return false;
      return surface?.stirAt(from.x, from.y, x, y, time - from.time);
    }
    function pointerMove(event: PointerEvent) {
      if (!surface || event.pointerType === "touch" || !visible || reduced.matches) return;
      // A high-rate mouse can cross a border twice in one browser event.
      const samples = event.getCoalescedEvents?.();
      let touched = false;
      if (samples) for (const sample of samples) {
        if (handleSample(sample)) touched = true;
      }
      if (handleSample(event) || touched) {
        stopIdle();
        if (!frame) frame = requestAnimationFrame(draw);
      } else if (!frame && surface.sandActive && idleTimer) {
        // A stroke on the paper only needs another paint. Keep the resting
        // project in its idle loop until the pointer actually touches it.
        clearTimeout(idleTimer);
        idleTimer = 0;
        startIdle();
      }
    }
    function pointerLeave(event: PointerEvent) {
      pointerMove(event);
      forgetPointer();
    }
    view.addEventListener("pointerenter", pointerMove, { passive: true });
    view.addEventListener("pointermove", pointerMove, { passive: true });
    view.addEventListener("pointerleave", pointerLeave, { passive: true });
    view.addEventListener("pointercancel", forgetPointer);
    window.addEventListener("blur", forgetPointer);
    const lost = (event: Event) => {
      event.preventDefault();
      ++generation;
      surface?.dispose();
      surface = undefined;
    };
    layer.addEventListener("webglcontextlost", lost);
    layer.addEventListener("webglcontextrestored", setupSurface);
    reduced.addEventListener("change", setupSurface);
    setupSurface();
    const observer = new ResizeObserver(schedule);
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    viewport.observe(view);
    document.addEventListener("visibilitychange", schedule);
    observer.observe(section);
    observer.observe(view);
    window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      alive = false;
      stopIdle();
      viewport.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      surface?.dispose();
      observer.disconnect();
      view.removeEventListener("pointerenter", pointerMove);
      view.removeEventListener("pointermove", pointerMove);
      view.removeEventListener("pointerleave", pointerLeave);
      view.removeEventListener("pointercancel", forgetPointer);
      window.removeEventListener("blur", forgetPointer);
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      layer.removeEventListener("webglcontextlost", lost);
      layer.removeEventListener("webglcontextrestored", setupSurface);
      reduced.removeEventListener("change", setupSurface);
    };
  }, [count, filter]);
  function resetFilter(value: string) {
    const section = track.current!;
    window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top, behavior: "instant" });
    setIndex(0);
    setFilter(value);
  }

  return (
    <section id="work" ref={track} className="gallery-track" style={{ "--count": count } as CSSProperties} aria-label="Selected work">
      <div className="gallery-stops" aria-hidden="true">
        {list.map(p => <i key={p.id} />)}
      </div>
      <div className="gallery-stage" ref={stage}>
        <canvas className="gallery-surface" ref={canvas} aria-hidden="true" />
        <div className="gallery-art">
          {list.map((p, i) => {
            const cover = galleryCovers[p.id];
            const focus = cover && `${cover.position[0] * 100}% ${cover.position[1] * 100}%`;
            return (
              <Link key={p.id} href={projectPath(p)} aria-label={`Open ${p.title}`}
                tabIndex={active === i ? 0 : -1} className="gallery-panel" data-project-id={p.id}
                data-active={active === i} style={{ "--slot": i } as CSSProperties}>
                <img src={cover?.src ?? p.thumbnail} alt="" fetchPriority={i === 0 ? "high" : "auto"}
                  style={cover ? { objectPosition: focus, transformOrigin: focus, transform: `scale(${cover.zoom})` } : undefined} />
              </Link>
            );
          })}
        </div>
        <div className="gallery-copy" data-project={titleSlug}>
          <h1><Link href={projectPath(project)} aria-label={project.title}>
            <span className="gallery-title-reserve" aria-hidden="true">
              <GalleryTitleText text={fullTitle} stackArticle={stackArticle} /><i className="gallery-caret" />
            </span>
            <span aria-hidden="true">
              <GalleryTitleInk text={displayText} stackArticle={stackArticle} /><i className="gallery-caret" />
            </span>
          </Link></h1>
        </div>
        <div className="gallery-controls">
          <button onClick={() => moveBy(-1)} disabled={!active} aria-label="Previous project"><ArrowUp size={18}/></button>
          <span>{String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}</span>
          <button onClick={() => moveBy(1)} disabled={active === count - 1} aria-label="Next project"><ArrowDown size={18}/></button>
          <select aria-label="Filter projects" value={filter} onChange={e => resetFilter(e.target.value)}>
            <option value="all">All work</option><option value="digital">Digital experiences</option><option value="games">Games &amp; worlds</option>
          </select>
        </div>
      </div>
    </section>
  );
}
