"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowUp, ArrowDown } from "@phosphor-icons/react";
import { projects } from "@/lib/detail-content";
import { projectPath } from "@/lib/project-paths";

const ordered = [...projects].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

function useTypedTitle(title: string) {
  const [text, setText] = useState(title);
  const writing = useRef(title);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout>;
    let deleting = writing.current !== title;
    function tick() {
      clearTimeout(timer);
      if (motion.matches) writing.current = title;
      else if (deleting && writing.current.length) writing.current = writing.current.slice(0, -1);
      else {
        deleting = false;
        writing.current = title.slice(0, writing.current.length + 1);
      }
      setText(writing.current);
      if (writing.current !== title) timer = setTimeout(tick, deleting ? 10 : 24);
    }
    if (writing.current !== title) tick();
    motion.addEventListener("change", tick);
    return () => { clearTimeout(timer); motion.removeEventListener("change", tick); };
  }, [title]);
  return text;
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
  const title = useTypedTitle(project.title);
  const count = list.length;
  const reading = useRef({ active, ready: true });
  useLayoutEffect(() => {
    reading.current = { active, ready: title === project.title };
  }, [active, title, project.title]);

  useEffect(() => {
    const section = track.current!;
    const view = stage.current!;
    let destination: number | null = null;
    let requested: number | null = null;
    let retry = 0;
    let lastDelta = 0;
    let lastWheel = -Infinity;
    let consumed = false;
    let accumulated = 0;
    function advance() {
      window.clearTimeout(retry);
      const { active, ready } = reading.current;
      if (requested === null) return;
      if (!ready || (destination !== null && destination !== active)) {
        retry = window.setTimeout(advance, 45);
        return;
      }
      if (requested === active) return;
      destination = active + Math.sign(requested - active);
      const stride = (section.offsetHeight - view.offsetHeight) / Math.max(1, count - 1);
      window.scrollTo({
        top: window.scrollY + section.getBoundingClientRect().top + stride * destination,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
      if (destination !== requested) retry = window.setTimeout(advance, 45);
    }
    function step(direction: number) {
      const rect = section.getBoundingClientRect();
      if (rect.top > 1 || rect.bottom < view.offsetHeight - 2) return false;
      const { active, ready } = reading.current;
      const next = (requested ?? active) + direction;
      if (next < 0 || next >= count) return requested !== null && (requested !== active || !ready);
      requested = next;
      advance();
      return true;
    }
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !event.deltaY) return;
      const now = performance.now();
      // Line-mode wheels and conventional pixel-mode detents are discrete.
      // Trackpad deltas arrive in bursts, followed by a decaying momentum tail.
      const magnitude = Math.abs(event.deltaY);
      const detent = event.deltaMode !== 0 || magnitude === 100 || magnitude === 120;
      const newStroke = now - lastWheel > 150 || Math.sign(event.deltaY) !== Math.sign(lastDelta);
      lastDelta = event.deltaY;
      if (detent || newStroke) { consumed = false; accumulated = 0; }
      lastWheel = now;
      if (consumed) { event.preventDefault(); return; }
      if (section.getBoundingClientRect().bottom < view.offsetHeight - 2) return;
      accumulated += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.offsetHeight : 1);
      if (Math.abs(accumulated) < 8) { event.preventDefault(); return; }
      consumed = step(Math.sign(accumulated));
      if (consumed) event.preventDefault();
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
      if (e.cancelable && step(Math.sign(dy))) { swiped = true; e.preventDefault(); }
    }
    function releaseDestination(event: Event) {
      if (event instanceof PointerEvent && event.pointerType === "touch" && event.target instanceof Element && !event.target.closest("button,select")) return;
      requested = destination = null;
      window.clearTimeout(retry);
    }
    // Explicit navigation controls and scrollbar drags can supersede a wheel destination.
    window.addEventListener("pointerdown", releaseDestination);
    window.addEventListener("keydown", releaseDestination);
    window.addEventListener("wheel", wheel, { passive: false });
    view.addEventListener("touchstart", touchStart, { passive: true });
    view.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      window.clearTimeout(retry);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("pointerdown", releaseDestination);
      window.removeEventListener("keydown", releaseDestination);
      view.removeEventListener("touchstart", touchStart);
      view.removeEventListener("touchmove", touchMove);
    };
  }, [count, filter]);
  useLayoutEffect(() => {
    const section = track.current!;
    const view = stage.current!;
    const layer = canvas.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let surface: ReturnType<typeof import("./gallery-surface").mountGallerySurface> | undefined;
    let alive = true, generation = 0, frame = 0, previous = 0;
    let position = NaN, target = 0, bend = 0;
    let visible = true, idleTimer = 0, idleFrame = 0, lastIdle = 0;
    function stopIdle() {
      clearTimeout(idleTimer);
      cancelAnimationFrame(idleFrame);
      lastIdle = 0;
    }
    function startIdle() {
      if (!surface || !visible || document.hidden || reduced.matches) return;
      lastIdle ||= performance.now();
      idleTimer = window.setTimeout(() => {
        idleFrame = requestAnimationFrame(now => {
          surface?.renderIdle(Math.min(.12, (now - lastIdle) / 1000));
          lastIdle = now;
          startIdle();
        });
      }, 32);
    }
    function draw(now: number) {
      frame = 0;
      const dt = previous ? Math.min(.05, (now - previous) / 1000) : 1 / 60;
      previous = now;
      const prior = position;
      position += (target - position) * (1 - Math.exp(-13 * dt));
      if (Math.abs(target - position) < .0004 || reduced.matches) position = target;
      const speed = Math.max(-1, Math.min(1, (position - prior) / dt * .2));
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
  function jump(i: number, instant = false) {
    const section = track.current!;
    const distance = section.offsetHeight - stage.current!.offsetHeight;
    window.scrollTo({
      top: window.scrollY + section.getBoundingClientRect().top + distance * i / Math.max(1, count - 1),
      behavior: instant || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section id="work" ref={track} className="gallery-track" style={{ "--count": count } as CSSProperties} aria-label="Selected work">
      <div className="gallery-stops" aria-hidden="true">
        {list.map(p => <i key={p.id} />)}
      </div>
      <div className="gallery-stage" ref={stage}>
        <canvas className="gallery-surface" ref={canvas} aria-hidden="true" />
        <div className="gallery-art">
          {list.map((p, i) => (
            <Link key={p.id} href={projectPath(p)} aria-label={`Open ${p.title}`} tabIndex={active === i ? 0 : -1} className="gallery-panel" data-active={active === i} style={{ "--slot": i } as CSSProperties}>
              <img src={p.thumbnail} alt="" fetchPriority={i === 0 ? "high" : "auto"} />
            </Link>
          ))}
        </div>
        <div className="gallery-copy">
          <h1>Winston Gu <span>/ Selected work</span></h1>
          <h2><Link href={projectPath(project)} aria-label={project.title}><span aria-hidden="true">{title}<i className="gallery-caret">|</i></span></Link></h2>
        </div>
        <div className="gallery-controls">
          <button onClick={() => jump(active - 1)} disabled={!active} aria-label="Previous project"><ArrowUp size={18}/></button>
          <span>{String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}</span>
          <button onClick={() => jump(active + 1)} disabled={active === count - 1} aria-label="Next project"><ArrowDown size={18}/></button>
          <select aria-label="Filter projects" value={filter} onChange={e => { jump(0, true); setIndex(0); setFilter(e.target.value); }}>
            <option value="all">All work</option><option value="digital">Digital experiences</option><option value="games">Games &amp; worlds</option>
          </select>
        </div>
      </div>
    </section>
  );
}
