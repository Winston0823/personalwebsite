"use client";

import { useEffect, useRef } from "react";

type Point = [number, number];
const body: Point[] = [
  [-7, 2], [-6, 1], [-6, 2], [-5, 1], [-5, 2], [-4, 0], [-4, 1], [-4, 2],
  [-3, 0], [-3, 1], [-3, 2], [-2, -1], [-2, 0], [-2, 1], [-2, 2], [-1, -1],
  [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1],
  [2, -2], [2, -1], [2, 0], [3, -3], [3, -2], [3, -1], [4, -3], [4, -2], [5, -2],
];

function wing(rows: Array<[number, number, number]>): Point[] {
  return rows.flatMap(([y, first, last]) =>
    Array.from({ length: last - first + 1 }, (_, i): Point => [first + i, y]));
}

const farWing = wing([[-3, -2, 0], [-4, -3, 0], [-5, -4, -1], [-6, -5, -2], [-7, -5, -4]]);
const nearWing = wing([[-2, -2, 0], [-3, -3, 0], [-4, -4, 0], [-5, -5, 0], [-6, -6, -1],
  [-7, -7, -2], [-8, -8, -3], [-9, -8, -6], [-10, -9, -8]]);
// Keep one destination for each of the 91 stitches in the bird.
const heart = wing([[-5, -5, -3], [-5, 3, 5], [-4, -6, -2], [-4, 2, 6],
  [-3, -6, 6], [-2, -6, 6], [-1, -6, 6], [0, -5, 5], [1, -4, 4],
  [2, -3, 3], [3, -2, 2], [4, -1, 1], [5, 0, 0]]);

const flock = [
  { upper: false, offset: .33, size: 62, lane: -14, phase: .2 },
  { upper: false, offset: .27, size: 47, lane: 17, phase: 2.5 },
  { upper: false, offset: .19, size: 53, lane: -4, phase: 4.9 },
  { upper: true, offset: .22, size: 54, lane: 26, phase: 2.1 },
  { upper: true, offset: .15, size: 43, lane: 47, phase: 5.7 },
  { upper: true, offset: .10, size: 49, lane: 28, phase: 3.7 },
];

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

// Shoulder angle, wrist fold, wrist sweep and feather twist (radians).
// The shoulder reverses first. The outer wing reaches its lowest point later
// and stays folded through recovery. doi:10.3390/biomimetics9090555, Fig. 6.
const strokeKeys = [
  [1.08, -.52, -.18, .32],
  [.82, .09, -.04, .08],
  [.24, .26, .12, -.16],
  [-.39, .08, .19, -.23],
  [-.46, -.59, -.02, -.09],
  [-.12, -1.02, -.42, .53],
  [.38, -.98, -.60, .62],
  [.91, -.75, -.41, .49],
] as const;

function strokeAt(cycle: number) {
  const length = strokeKeys.length;
  const frame = ((cycle % 1 + 1) % 1) * length;
  const index = Math.floor(frame), t = frame - index;
  const previous = strokeKeys[(index + length - 1) % length];
  const from = strokeKeys[index];
  const to = strokeKeys[(index + 1) % length];
  const next = strokeKeys[(index + 2) % length];
  return from.map((value, i) => {
    const outgoing = (to[i] - previous[i]) / 2;
    const incoming = (next[i] - value) / 2;
    const eased = t * t * (3 - 2 * t);
    return value + (to[i] - value) * eased + outgoing * t * (1 - t) ** 2 - incoming * t * t * (1 - t);
  });
}

function pose(beat: number, direction: number, pitch: number, effort: number): Point[] {
  const projectWing = (points: Point[], near: boolean) => {
    const cycle = beat - (near ? 0 : .025);
    const [shoulder] = strokeAt(cycle);
    const [outerShoulder, fold, sweep, twist] = strokeAt(cycle - .10);
    const arm = shoulder * (.84 + .22 * effort);
    const hand = (outerShoulder + fold) * (.84 + .22 * effort);
    const side = near ? 1 : -1;
    const origin = near ? [0, -.1] : [1, -.55];
    return points.map(([x, y]): Point => {
      const span = -y, inner = Math.min(span, 4.2), outer = Math.max(0, span - inner);
      const depth = Math.cos(arm) * inner + Math.cos(hand) * outer;
      const elevation = Math.sin(arm) * inner + Math.sin(hand) * outer;
      // Project wings with depth and feather twist so the silhouette foreshortens
      // through midstroke while the shoulder remains attached to the body.
      const chord = x + .48 * span;
      return [
        origin[0] + chord * Math.cos(twist) - .48 * span + side * depth * .33 + sweep * outer,
        origin[1] - elevation + side * depth * .38 - chord * Math.sin(twist) * Math.min(1, outer / 3),
      ];
    });
  };
  const c = Math.cos(pitch), s = Math.sin(pitch);
  return [...projectWing(farWing, false), ...body, ...projectWing(nearWing, true)]
    .map(([x, y]) => [direction * (x * c - y * s), x * s + y * c]);
}

function followBank(x: number, upper: boolean, time: number) {
  // Match the shoreline in gallery-sand.ts, expressed in screen coordinates.
  const base = upper ? .04 + .095 * Math.sin(4.7 * x - 3.9) + .10 * x :
    1 - (.205 + .088 * Math.cos(4.9 * x + .32) - .064 * Math.sin(6.1 * x - .25) + .026 * Math.sin(7.8 * x + .72));
  const tide = .007 * Math.sin(.17 * time + 3.1 * x) + .004 * Math.sin(.11 * time - 4 * (1 - base));
  return base - tide * (upper ? .7 : 1);
}

function pairStitches(points: Point[]) {
  const available = [...heart];
  return points.map(([x, y]) => {
    let nearest = 0, distance = Infinity;
    available.forEach(([hx, hy], i) => {
      const candidate = (hx - x) ** 2 + (hy - y) ** 2;
      if (candidate < distance) { nearest = i; distance = candidate; }
    });
    return available.splice(nearest, 1)[0];
  });
}

function stitchPath(points: Point[]) {
  return points.map(([x, y], index) => {
    // Vary the two threads slightly and keep that variation attached to the
    // stitch as it moves from wing to heart.
    const width = .30 + ((index * 11) % 7 - 3) * .014;
    const height = .30 + ((index * 13) % 9 - 4) * .012;
    const left = (x - width).toFixed(2), right = (x + width).toFixed(2);
    const top = (y - height).toFixed(2), bottom = (y + height).toFixed(2);
    return `M${left},${top}L${right},${bottom}M${right},${(y - height * .86).toFixed(2)}L${left},${(y + height * .90).toFixed(2)}`;
  }).join("");
}

type Flight = { started: number; start: Point; heart: Point[] };

export default function GalleryPigeons() {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = layer.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const birds = Array.from(element.querySelectorAll("button")).map((button, i) => ({
      ...flock[i], button, path: button.querySelector("path")!,
      center: [0, 0] as Point, points: body, flight: null as Flight | null, beat: flock[i].phase / (Math.PI * 2),
    }));
    let frame = 0, lastFrame = 0, time = 0, visible = false;
    let width = element.clientWidth, height = element.clientHeight;

    function draw() {
      const laneScale = width <= 700 ? .73 : 1;
      const scale = width <= 700 ? .84 : 1.22;
      for (const bird of birds) {
        const { upper, offset, phase, lane, button } = bird;
        const direction = upper ? -1 : 1;
        const travel = .72, speed = Math.min(.06, 36 / width);
        const progress = motion.matches ? offset : (offset + time * speed) % travel;
        const x = upper ? 1.13 - progress : progress - .10;
        const bank = followBank(x, upper, time) * height;
        const y = upper ? Math.max(126, bank + lane * laneScale) :
          Math.min(height - 86, bank + lane * laneScale);
        const effort = bird.flight && !motion.matches ? Math.exp(-(time - bird.flight.started) * 2.7) : 0;
        const bankAhead = followBank(x + direction * .012, upper, time) * height;
        const trend = Math.max(-.12, Math.min(.12, Math.atan2(bankAhead - bank, width * .012)));
        const beat = motion.matches ? .12 : bird.beat;
        const pitch = trend - .24 * effort + .025 * Math.sin(beat * Math.PI * 2 - .6);
        const heave = motion.matches ? 0 : 2.1 * Math.sin(time * 1.55 + phase) + .8 * Math.cos(beat * Math.PI * 2);
        const base: Point = [width * x, y + heave];
        let [px, py] = base;
        let points = pose(beat, direction, pitch, effort);
        const fade = smooth((progress - .07) / .065) * (1 - smooth((progress - .49) / .10));
        let opacity = .58 * fade, morph = 0, zoom = 1;

        if (bird.flight) {
          const { started, start, heart: target } = bird.flight;
          const elapsed = time - started;
          if (elapsed >= 3.15 && !motion.matches) {
            bird.flight = null;
          } else {
            const climb = smooth(elapsed / .78);
            const returning = smooth((elapsed - 1.8) / 1.35);
            const lift = Math.min(height * .16, Math.max(28, start[1] - 103), 136);
            const coast = smooth((elapsed - .42) / 1.33);
            const edge = bird.size * scale * .4;
            const tipX = Math.max(edge, Math.min(width - edge, start[0] + direction * Math.min(68, width * .07)));
            const flightX = start[0] + (tipX - start[0]) * (climb * .84 + coast * .16);
            const flightY = start[1] - lift * (climb * .86 + coast * .14) - Math.sin(Math.PI * returning) * 23;
            px = flightX + (base[0] - flightX) * returning;
            py = flightY + (base[1] - flightY) * returning;
            morph = motion.matches ? 1 : smooth((elapsed - .37) / .66) * (1 - smooth((elapsed - 1.72) / .64));
            if (motion.matches) [px, py] = base;
            points = points.map(([x0, y0], i): Point => {
              const [hx, hy] = target[i];
              return [x0 + (hx - x0) * morph, y0 + (hy - y0) * morph];
            });
            zoom = 1 + .24 * morph;
            opacity += (.94 - opacity) * morph;
          }
        }
        bird.center = [px, py];
        bird.points = points;
        button.style.transform = `translate3d(${px}px,${py}px,0) translate(-50%,-50%) scale(${scale * zoom})`;
        button.style.opacity = String(opacity);
        button.style.setProperty("--pigeon-heart", `${morph * 100}%`);
        button.dataset.flying = String(!!bird.flight);
        button.tabIndex = opacity > .24 ? 0 : -1;
        button.style.pointerEvents = opacity > .24 ? "auto" : "none";
        if (opacity > 0) bird.path.setAttribute("d", stitchPath(points));
      }
    }

    function animate(now: number) {
      frame = 0;
      if (!visible || document.hidden || motion.matches) { lastFrame = 0; return; }
      const dt = lastFrame ? Math.min(.05, (now - lastFrame) / 1000) : 0;
      lastFrame = now;
      time += dt;
      for (const bird of birds) {
        const surge = bird.flight ? 1.55 * Math.exp(-(time - bird.flight.started) * 2.7) : 0;
        bird.beat += dt * (3.1 + .22 * Math.sin(bird.phase) + .30 * Math.sin(time * 1.2 + bird.phase) + surge);
      }
      draw();
      frame = requestAnimationFrame(animate);
    }

    function syncAnimation() {
      cancelAnimationFrame(frame);
      frame = lastFrame = 0;
      draw();
      if (visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(animate);
    }

    const clickHandlers = birds.map(bird => {
      const click = () => {
        if (bird.flight && !motion.matches) return;
        bird.flight = bird.flight ? null : {
          started: time, start: bird.center, heart: pairStitches(bird.points),
        };
        draw();
      };
      bird.button.addEventListener("click", click);
      return click;
    });
    const resize = new ResizeObserver(() => {
      width = element.clientWidth;
      height = element.clientHeight;
      draw();
    });
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncAnimation();
    });
    resize.observe(element);
    visibility.observe(element);
    motion.addEventListener("change", syncAnimation);
    document.addEventListener("visibilitychange", syncAnimation);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
      motion.removeEventListener("change", syncAnimation);
      document.removeEventListener("visibilitychange", syncAnimation);
      birds.forEach(({ button }, i) => button.removeEventListener("click", clickHandlers[i]));
    };
  }, []);

  return (
    <div ref={layer} className="gallery-pigeons">
      {flock.map(({ size, phase }) => (
        <button type="button" aria-label="Make pigeon form a heart" key={phase} style={{ width: size }} tabIndex={-1}>
          <svg aria-hidden="true" viewBox="-12 -12 24 24"><path /></svg>
        </button>
      ))}
    </div>
  );
}
