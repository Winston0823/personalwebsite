"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { takeDoggoDeparture } from "./doggo-departure";
import { createPortal } from "react-dom";

function drawHop(flyer: HTMLImageElement, start: DOMRect, end: DOMRect, t: number, tilt = 0) {
  const startY = start.top + start.height / 2;
  const endY = end.top + end.height / 2;
  const width = start.width + (end.width - start.width) * t;
  const height = start.height + (end.height - start.height) * t;
  const arc = Math.sin(Math.PI * t);
  const hopHeight = Math.min(66, Math.max(15, (startY + endY) / 2 - start.height * 0.25 - 18));
  const x = start.left + (end.left - start.left) * t + width / 2;
  const y = startY + (endY - startY) * t - arc * hopHeight;
  const angle = tilt - arc * 15;
  flyer.style.width = `${width}px`;
  flyer.style.height = `${height}px`;
  flyer.style.transform = `translate3d(${x - width / 2}px,${y - height / 2}px,0) rotate(${angle}deg)`;
}

/** One decorative copy bridges the hero and the live, resizing navbar slot. */
export default function DoggoTransfer({ sandbox = false }: { sandbox?: boolean }) {
  const [mounted, setMounted] = useState(false);
  const flyerRef = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => setMounted(true), []);

  useLayoutEffect(() => {
    if (!mounted) return;
    const hero = document.querySelector<HTMLImageElement>("[data-hero-doggo]");
    const sticker = hero?.closest<HTMLElement>(".doggo-sticker");
    const destination =
      document.querySelector<HTMLImageElement>("[data-nav-doggo]");
    const ghost = document.querySelector<HTMLImageElement>(".doggo-ghost");
    const flyer = flyerRef.current;
    if (!destination || !flyer) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (sandbox) {
      const start = takeDoggoDeparture();
      if (!start || reduced.matches) return;
      let frame = 0;
      const started = performance.now();
      destination.style.opacity = "0";
      flyer.style.visibility = "visible";
      const finish = () => {
        destination.style.removeProperty("opacity");
        flyer.style.visibility = "hidden";
      };
      const animate = (now: number) => {
        const t = Math.min(1, (now - started) / 720);
        if (t >= 1 || reduced.matches) return finish();
        drawHop(flyer, start, destination.getBoundingClientRect(), t * t * (3 - 2 * t));
        frame = requestAnimationFrame(animate);
      };
      animate(started);
      return () => {
        cancelAnimationFrame(frame);
        finish();
      };
    }
    if (!hero || !sticker || !ghost) return;
    let frame = 0,
      alive = true,
      initialized = false;
    let progress = 0,
      from = 0,
      to = 0,
      started = 0,
      wantsNav = false;
    const departure = takeDoggoDeparture();
    let arriving = Boolean(departure) && !reduced.matches;
    const arrivalStart = performance.now();
    let launchBox: DOMRect | null = null;
    let lastVisibleBox: DOMRect | null = null;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    const render = (now: number) => {
      frame = 0;
      const liveSource = hero.getBoundingClientRect();
      const targetBox = destination.getBoundingClientRect();
      const stickerBox = sticker.getBoundingClientRect();
      const navBottom = destination
        .closest("header")!
        .getBoundingClientRect().bottom;
      // Hysteresis prevents hovering near the exit edge from retriggering the hop.
      const shouldDock = stickerBox.top < navBottom + (wantsNav ? 64 : 24);
      if (!initialized || arriving) {
        initialized = true;
        wantsNav = shouldDock;
        progress = from = to = shouldDock ? 1 : 0;
      } else if (shouldDock !== wantsNav) {
        wantsNav = shouldDock;
        from = progress;
        to = shouldDock ? 1 : 0;
        started = now;
        if (shouldDock)
          launchBox =
            liveSource.bottom > navBottom
              ? liveSource
              : (lastVisibleBox ?? liveSource);
      }
      const elapsed = clamp((now - started) / 720);
      const eased = elapsed * elapsed * (3 - 2 * elapsed);
      progress = reduced.matches ? to : from + (to - from) * eased;
      const arrivalTime = clamp((now - arrivalStart) / 720);
      if (arrivalTime >= 1 || reduced.matches) arriving = false;
      const atHome = progress <= 0.0001;
      const docked = progress >= 0.9999;
      const sourceBox = wantsNav && launchBox ? launchBox : liveSource;
      if (atHome && liveSource.top > navBottom) lastVisibleBox = liveSource;
      if (reduced.matches) {
        const inNav = progress >= 0.5;
        hero.style.opacity = inNav ? "0" : "1";
        destination.style.opacity = inNav ? "1" : "0";
        ghost.style.opacity = inNav ? "0" : "1";
        flyer.style.visibility = "hidden";
      } else {
        hero.style.opacity = atHome && !arriving ? "1" : "0";
        destination.style.opacity = docked && !arriving ? "1" : "0";
        ghost.style.opacity = `${1 - progress}`;
        flyer.style.visibility = !arriving && (atHome || docked) ? "hidden" : "visible";
        if (arriving || (!atHome && !docked)) {
          const start = arriving && departure ? departure : sourceBox;
          const end = arriving && !wantsNav ? liveSource : targetBox;
          const t = arriving ? arrivalTime * arrivalTime * (3 - 2 * arrivalTime) : progress;
          const drift = hero.closest(".doggo-drift");
          const transform = drift ? getComputedStyle(drift).transform : "none";
          const matrix = transform === "none" ? null : new DOMMatrixReadOnly(transform);
          const stickerAngle = matrix ? Math.atan2(matrix.b, matrix.a) * 180 / Math.PI : 0;
          const stickerWeight = arriving ? (wantsNav ? 0 : t) : 1 - t;
          drawHop(flyer, start, end, t, stickerAngle * stickerWeight);
        }
      }
      // Finish the hop even if scrolling stops; continue tracking the live nav slot.
      if (arriving || progress !== to) frame = requestAnimationFrame(render);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(destination);
    observer.observe(sticker);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    reduced.addEventListener("change", schedule);
    document.fonts.ready.then(() => {
      if (alive) schedule();
    });
    render(performance.now());
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
      hero.style.removeProperty("opacity");
      destination.style.removeProperty("opacity");
      ghost.style.removeProperty("opacity");
    };
  }, [mounted, sandbox]);

  return mounted
    ? createPortal(
        <img
          ref={flyerRef}
          className="doggo-flight"
          src="/images/cat-mark.png"
          alt=""
          aria-hidden="true"
          draggable="false"
        />,
        document.body,
      )
    : null;
}
