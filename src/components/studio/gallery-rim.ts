import type { makeWater } from "./gallery-water";

// Pointer contact uses the visible liquid boundary in the fixed simulation grid.
// A partially submerged stroke transfers momentum only along its wet sections.
export function makeGalleryRim(phase: number, columns: number, rows: number, water: ReturnType<typeof makeWater>) {
  const { height: heights, displacement } = water;
  const wx = new Float64Array(4), wy = new Float64Array(4);
  const sample = { dx: 0, dy: 0, height: 0 };
  const clockRate = .83 + .09 * Math.sin(phase);
  let aspect = 1, clock = 0;

  function setFrame(panelAspect: number, time: number) {
    aspect = panelAspect;
    clock = time * clockRate;
  }

  // CPU equivalent of the cubic texture filter used to render a moving current.
  function spline(t: number, weights: Float64Array) {
    const t2 = t * t, t3 = t2 * t;
    weights[0] = (1 - t) ** 3 / 6;
    weights[1] = (4 - 6 * t2 + 3 * t3) / 6;
    weights[2] = (1 + 3 * t + 3 * t2 - 3 * t3) / 6;
    weights[3] = t3 / 6;
  }
  function materialAt(px: number, py: number) {
    const gx = Math.max(0, Math.min(columns - 1, (.5 + px / 1.9) * (columns - 1)));
    const gy = Math.max(0, Math.min(rows - 1, (.5 - py / 2.2) * (rows - 1)));
    const col = Math.min(columns - 2, Math.floor(gx)), row = Math.min(rows - 2, Math.floor(gy));
    const fx = gx - col, fy = gy - row, base = row * columns + col;
    let dx = 0, dy = 0, h = 0;
    if (water.hasCurrent) {
      spline(fx, wx);
      spline(fy, wy);
      for (let j = 0; j < 4; j++) {
        const start = Math.max(0, Math.min(rows - 1, row + j - 1)) * columns;
        for (let i = 0; i < 4; i++) {
          const n = start + Math.max(0, Math.min(columns - 1, col + i - 1));
          const weight = wx[i] * wy[j];
          dx += displacement[2 * n] * weight;
          dy += displacement[2 * n + 1] * weight;
          h += heights[n] * weight;
        }
      }
    } else {
      // When only an existing scroll wave remains, match the height varying
      // on the two triangles of PlaneGeometry.
      const diagonal = Math.max(0, fx + fy - 1);
      h = (1 - fx - fy + diagonal) * heights[base] + (fx - diagonal) * heights[base + 1]
        + (fy - diagonal) * heights[base + columns] + diagonal * heights[base + columns + 1];
    }
    sample.dx = dx;
    sample.dy = dy;
    sample.height = h;
    return sample;
  }

  function wave(angle: number) {
    return .0085 * Math.sin(angle) + .0035 * Math.sin(1.7 * angle + .32 * clock);
  }

  function distance(px: number, py: number) {
    const { dx, dy, height } = materialAt(px, py);
    const u = px - dx, v = py - dy;
    const t = Math.max(0, Math.min(1, (Math.max(Math.abs(u), Math.abs(v)) - .28) / .21));
    const perimeter = t * t * (3 - 2 * t);
    const qx = u * aspect + .4 * height + wave(10 * v - clock + phase) * perimeter;
    const qy = v + .64 * height + wave(11 * u - 1.14 * clock - phase) * perimeter;
    const radius = .032;
    const bx = Math.abs(qx) - (.5 - .04 * v * v) * aspect + radius;
    const by = Math.abs(qy) - (.5 - .075 * u * u) + radius;
    return Math.hypot(Math.max(0, bx), Math.max(0, by)) + Math.min(Math.max(bx, by), 0) - radius;
  }

  function trace(x: number, y: number, dx: number, dy: number) {
    const startInside = distance(x, y) < 0;
    const hits: { t: number; nx: number; ny: number }[] = [];
    const steps = Math.min(128, Math.max(1, Math.ceil(Math.hypot(dx * aspect, dy) / .045)));
    let inside = startInside;
    for (let step = 1; step <= steps; step++) {
      const end = step / steps;
      const nextInside = distance(x + dx * end, y + dy * end) < 0;
      if (inside === nextInside) continue;
      let low = (step - 1) / steps, high = end;
      for (let i = 0; i < 7; i++) {
        const mid = (low + high) * .5;
        if ((distance(x + dx * mid, y + dy * mid) < 0) === inside) low = mid;
        else high = mid;
      }
      const t = (low + high) * .5;
      const hx = x + t * dx, hy = y + t * dy;
      const e = .0025;
      const nx = distance(hx + e / aspect, hy) - distance(hx - e / aspect, hy);
      const ny = distance(hx, hy + e) - distance(hx, hy - e);
      const length = Math.hypot(nx, ny) || 1;
      hits.push({ t, nx: nx / length, ny: ny / length });
      inside = nextInside;
    }
    return { startInside, hits };
  }
  return { setFrame, materialAt, distance, trace };
}
