"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { makeLiquidCurtain } from "./liquid-curtain";
import "./liquid-route.css";

type Zone = "work" | "sandbox";
const zone = (path: string): Zone | undefined =>
  path === "/" ? "work" : /^\/sandbox(?:\/|$)/.test(path) ? "sandbox" : undefined;
const smooth = (x: number) => x * x * (3 - 2 * x);
type LiquidNavigation = { warm(href: string): void; go(href: string): boolean };
const NavigationContext = createContext<LiquidNavigation>({ warm: () => {}, go: () => false });
export const useLiquidNavigation = () => useContext(NavigationContext);

type Journey = {
  destination: Zone;
  side: number;
  phase: "cover" | "wait" | "reveal";
  start: number;
  phaseStart: number;
  previousFrame: number;
  motionTime: number;
  entered: number;
  commit?: () => void;
  release?: () => void;
};
type TraverseEvent = Event & {
  navigationType: string;
  canIntercept: boolean;
  destination: { url: string; sameDocument: boolean };
  signal: AbortSignal;
  intercept: (options: { precommitHandler: () => Promise<void> }) => void;
};

// The SVG follows the same two shores when GPU drawing is unavailable.
function fallbackShape(front: number, tail: number, side: number) {
  const points: string[] = [];
  const shore = (y: number, p: number, end: boolean) => {
    const angle = end ? 2.4 + 0.64 * p : 0.52 + 0.9 * p;
    const row = y - 0.5 + (end ? 0.26 : 0);
    const edge =
      1.34 -
      1.68 * p +
      0.112 * Math.sin(5.4 * row + angle) +
      0.063 * Math.sin(9.7 * row - 0.6 * angle + 0.9);
    return (side > 0 ? edge : 1 - edge) * 1000;
  };
  for (let i = 0; i <= 36; i++) points.push(`${shore(i / 36, front, false)},${(i / 36) * 1000}`);
  for (let i = 36; i >= 0; i--) points.push(`${shore(i / 36, tail, true)},${(i / 36) * 1000}`);
  return `M${points.join(" L")} Z`;
}

function mountCurtain(layer: HTMLDivElement, pathname: string, push: (href: string) => void) {
  const canvas = layer.querySelector("canvas")!;
  const fallback = layer.querySelector("path")!;
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let display = zone(pathname);
  let trip: Journey | undefined;
  let metal: ReturnType<typeof makeLiquidCurtain>;
  let attempted = false;
  let frame = 0;

  function warm(href: string) {
    const dest = zone(new URL(href, location.href).pathname);
    if (attempted || !dest || !display || display === dest || reduced.matches) return;
    attempted = true;
    try {
      metal = makeLiquidCurtain(canvas);
    } catch {
      /* A disabled or lost GPU context uses the vector sheet. */
    }
  }
  function paint(front: number, tail: number, shift: number, now: number) {
    if (!trip) return;
    const drawn = metal?.draw(front, tail, trip.side, (now - trip.start) / 1000);
    canvas.hidden = !drawn;
    if (!drawn) fallback.setAttribute("d", fallbackShape(front, tail, trip.side));
    layer.dataset.surface = drawn ? "metal" : "vector";
    root.style.setProperty("--route-slide", `${shift * trip.side}vw`);
  }
  function end() {
    cancelAnimationFrame(frame);
    frame = 0;
    const release = trip?.release;
    trip = undefined;
    layer.hidden = true;
    delete root.dataset.liquidRoute;
    root.style.removeProperty("--route-slide");
    metal?.rest();
    release?.();
  }
  function animate(now: number) {
    if (!trip) return;
    const elapsed = now - trip.phaseStart;
    // A newly mounted 3D stage can momentarily occupy the render thread.
    // Keep its first slow frame from consuming the entire reveal.
    trip.motionTime += Math.max(0, Math.min(40, now - trip.previousFrame));
    trip.previousFrame = now;
    if (trip.phase === "cover") {
      const t = Math.min(1, trip.motionTime / 470);
      paint(smooth(t), 0, -19 * smooth(t), now);
      if (t === 1) {
        trip.phase = "wait";
        trip.phaseStart = now;
      }
    } else if (trip.phase === "wait") {
      paint(1, 0, 0, now);
      const commit = trip.commit;
      trip.commit = undefined;
      commit?.();
      // Give the new route a paint under the metal. The phone can already
      // appear in its fallback frame while a slower model download finishes.
      const scenePending =
        trip.destination === "sandbox" && document.querySelector('[data-device-ready="false"]');
      if (
        (trip.entered && now - trip.entered > 30 && (!scenePending || now - trip.entered > 420)) ||
        elapsed > 8000
      ) {
        trip.phase = "reveal";
        trip.phaseStart = now;
        trip.motionTime = 0;
      }
    } else {
      const t = Math.min(1, trip.motionTime / 485);
      paint(1, smooth(t), 9 * (1 - t) ** 3, now);
      if (t === 1) {
        end();
        return;
      }
    }
    frame = requestAnimationFrame(animate);
  }
  function start(destination: Zone, commit?: () => void, covered = false, release?: () => void) {
    const now = performance.now();
    warm(destination === "work" ? "/" : "/sandbox");
    trip = {
      destination,
      side: destination === "sandbox" ? 1 : -1,
      phase: covered ? "wait" : "cover",
      start: now,
      phaseStart: now,
      previousFrame: now,
      motionTime: 0,
      entered: covered ? now : 0,
      commit,
      release,
    };
    root.dataset.liquidRoute = "moving";
    layer.hidden = false;
    paint(covered ? 1 : 0, 0, 0, now);
    frame = requestAnimationFrame(animate);
  }
  function go(href: string) {
    const destination = zone(new URL(href, location.href).pathname);
    if (!display || !destination || reduced.matches) return false;
    if (trip) return true;
    if (destination === display) return false;
    start(destination, () => push(href));
    return true;
  }
  function arrive(path: string) {
    const next = zone(path);
    if (next === display) return;
    if (trip && trip.destination === next) {
      trip.entered = performance.now();
    } else {
      if (trip) end();
      // Browsers without precommit history events already committed the route.
      // Paint an opaque sheet before that commit is visible, then reveal it.
      if (display && next && !reduced.matches) start(next, undefined, true);
    }
    display = next;
  }
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  function traverse(event: Event) {
    const e = event as TraverseEvent;
    if (e.navigationType !== "traverse") return;
    if (trip) end();
    if (
      reduced.matches ||
      !display ||
      !e.canIntercept ||
      !e.cancelable ||
      !e.destination.sameDocument ||
      !("NavigationPrecommitController" in window)
    )
      return;
    const next = zone(new URL(e.destination.url).pathname);
    if (!next || display === next) return;
    e.intercept({
      precommitHandler: () =>
        new Promise<void>((resolve) => {
          const abort = () => end();
          e.signal.addEventListener("abort", abort, { once: true });
          const release = () => {
            e.signal.removeEventListener("abort", abort);
            resolve();
          };
          start(next, release, false, release);
        }),
    });
  }
  function simplify() {
    if (!reduced.matches || !trip) return;
    const commit = trip.commit;
    end();
    commit?.();
  }
  function pageHide() {
    if (trip) end();
  }
  function interruptLink() {
    if (trip?.phase === "cover" && !trip.release) end();
  }
  navigation?.addEventListener("navigate", traverse);
  reduced.addEventListener("change", simplify);
  window.addEventListener("pagehide", pageHide);
  window.addEventListener("popstate", interruptLink);
  return {
    go,
    warm,
    arrive,
    dispose() {
      pageHide();
      metal?.dispose();
      navigation?.removeEventListener("navigate", traverse);
      reduced.removeEventListener("change", simplify);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("popstate", interruptLink);
    },
  };
}

export default function LiquidRouteTransition({ children }: { children: ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  const driver = useRef<ReturnType<typeof mountCurtain>>(undefined);
  const router = useRouter();
  const pathname = usePathname();
  useLayoutEffect(() => {
    driver.current = mountCurtain(layer.current!, location.pathname, (href) => router.push(href));
    return () => {
      driver.current?.dispose();
      driver.current = undefined;
    };
  }, [router]);
  useLayoutEffect(() => {
    driver.current?.arrive(pathname);
  }, [pathname]);
  const navigation = useMemo(
    () => ({
      go: (href: string) => driver.current?.go(href) ?? false,
      warm: (href: string) => driver.current?.warm(href),
    }),
    [],
  );
  return (
    <NavigationContext.Provider value={navigation}>
      {children}
      <div ref={layer} className="liquid-route" hidden aria-hidden="true">
        <canvas width="1" height="1" />
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient
              id="route-alloy"
              x1=".1"
              y1="1"
              x2=".87"
              y2=".07"
              gradientUnits="objectBoundingBox"
            >
              <stop stopColor="#033239" />
              <stop offset=".17" stopColor="#548e99" />
              <stop offset=".28" stopColor="#b4e3ea" />
              <stop offset=".32" stopColor="#24636a" />
              <stop offset=".49" stopColor="#006e76" />
              <stop offset=".65" stopColor="var(--aqua-splash, #85d3e0)" />
              <stop offset=".77" stopColor="#d8f5ee" />
              <stop offset=".81" stopColor="#518b8b" />
              <stop offset="1" stopColor="#06424b" />
            </linearGradient>
          </defs>
          <path fill="url(#route-alloy)" stroke="#7dd4d0" strokeWidth="1.7" />
        </svg>
      </div>
    </NavigationContext.Provider>
  );
}
