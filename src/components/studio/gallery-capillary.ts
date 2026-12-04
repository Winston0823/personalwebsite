// The thin-layer capillary/gravity dispersion is omega² = gH k² + (sigma H/rho) k⁴.
// Its shorter waves run ahead of a packet. A moving, localized surface pressure
// supplies the wake and releases it when the pointer passes.
const halfWidth = .65, halfHeight = .72;
const gravity = .18 ** 2;
const tension = .00112 ** 2;
const viscosity = .000036;

type Stroke = { x: number; y: number; dx: number; dy: number; duration: number; pressure: number; radius: number };

export function makeCapillarySurface(panelAspect: number) {
  const aspect = Math.max(.20, Math.min(5, Number.isFinite(panelAspect) ? panelAspect : 1));
  const height = 193;
  const cellY = 2 * halfHeight / (height - 1);
  const width = Math.max(49, Math.min(417, 1 + Math.round(2 * halfWidth * aspect / cellY)));
  const cellX = 2 * halfWidth * aspect / (width - 1);
  const field = new Float32Array(width * height);
  const velocity = new Float32Array(field.length), pressure = new Float32Array(field.length);
  const potential = new Float32Array(field.length), drag = new Float32Array(field.length);
  const strokes: Stroke[] = [];
  let duration = 0, carriedTime = 0, awake = false;
  let left = width, right = 0, top = height, bottom = 0;
  let travelX = 0, travelY = 0;

  const xx = 1 / (cellX * cellX), yy = 1 / (cellY * cellY);
  // An isotropic nine-point Laplacian keeps diagonal ripples round even when
  // a short crest spans just a handful of texels.
  const diagonal = Math.min((xx + yy) / 12, .45 * Math.min(xx, yy));
  const horizontal = xx - 2 * diagonal, vertical = yy - 2 * diagonal;
  const center = -2 * (horizontal + vertical + 2 * diagonal);
  const maxK2 = 4 * (xx + yy);
  const h = Math.min(1 / 120, 1.50 / Math.sqrt((gravity + tension * maxK2) * maxK2));
  const uptake = 1 - Math.exp(-h / .017);

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const margin = Math.min(Math.min(col, width - 1 - col) * cellX, Math.min(row, height - 1 - row) * cellY);
      const sponge = Math.max(0, 1 - margin / .13);
      drag[row * width + col] = 3.60 + 28 * sponge * sponge;
    }
  }

  function laplacian(a: Float32Array, i: number) {
    return center * a[i] + horizontal * (a[i - 1] + a[i + 1]) + vertical * (a[i - width] + a[i + width])
      + diagonal * (a[i - width - 1] + a[i - width + 1] + a[i + width - 1] + a[i + width + 1]);
  }

  function stroke(x0: number, y0: number, x1: number, y1: number, speed: number) {
    if (![x0, y0, x1, y1, speed].every(Number.isFinite) || speed <= 0) return;
    const dx = (x1 - x0) * aspect, dy = y1 - y0;
    const length = Math.hypot(dx, dy);
    if (length <= .00001 || Math.max(x0, x1) < -halfWidth || Math.min(x0, x1) > halfWidth
      || Math.max(y0, y1) < -halfHeight || Math.min(y0, y1) > halfHeight) return;
    const contactSpeed = Math.min(8, speed);
    const radius = .025 + .006 * speed / (1 + speed);
    // Dynamic pressure rises with speed; a fast pass has much less time
    // to load any one patch of the sheet than a slow one.
    const depression = .0175 * contactSpeed * contactSpeed / (.52 + contactSpeed)
      + .0011 * contactSpeed / (.21 + contactSpeed);
    const dwell = Math.min(.10, length / speed);
    strokes.push({ x: x0 * aspect, y: y0, dx, dy, duration: dwell, pressure: gravity * depression, radius });
    duration += dwell;
    awake = true;
  }

  // Integrate compact C³ pressure footprints along the *wet* segment. The
  // Laplacian of this pressure lowers the center while lifting its shoulders.
  function deposit(s: Stroke, from: number, to: number, dwell: number) {
    const length = (to - from) * Math.hypot(s.dx, s.dy);
    const samples = Math.max(1, Math.min(320, Math.ceil(length / (.24 * s.radius))));
    const inverseRadius2 = 1 / (s.radius * s.radius);
    const amount = s.pressure * dwell / samples;
    for (let n = 0; n < samples; n++) {
      const u = from + (to - from) * (n + .5) / samples;
      const x = s.x + u * s.dx, y = s.y + u * s.dy;
      const cx = (width - 1) / 2 + x / cellX, cy = (height - 1) / 2 - y / cellY;
      const x0 = Math.max(1, Math.floor(cx - s.radius / cellX)), x1 = Math.min(width - 2, Math.ceil(cx + s.radius / cellX));
      const y0 = Math.max(1, Math.floor(cy - s.radius / cellY)), y1 = Math.min(height - 2, Math.ceil(cy + s.radius / cellY));
      if (x0 > x1 || y0 > y1) continue;
      left = Math.min(left, Math.max(1, x0 - 5)); right = Math.max(right, Math.min(width - 2, x1 + 5));
      top = Math.min(top, Math.max(1, y0 - 5)); bottom = Math.max(bottom, Math.min(height - 2, y1 + 5));
      for (let row = y0; row <= y1; row++) {
        const ay = (row - cy) * cellY;
        for (let col = x0; col <= x1; col++) {
          const ax = (col - cx) * cellX;
          const weight = 1 - (ax * ax + ay * ay) * inverseRadius2;
          if (weight > 0) pressure[row * width + col] += amount * weight ** 4;
        }
      }
    }
  }

  function advance(dt: number) {
    if (!awake || !(dt > 0) || !Number.isFinite(dt)) return awake;
    // Alternating long and short display frames can feed the shortest waves
    // energy through a varying integration step. Keep all physics steps equal,
    // including after a stall; input stays queued between high-refresh draws.
    carriedTime += Math.min(.10, dt);
    const steps = Math.floor((carriedTime + 1e-10) / h);
    if (!steps) return true;
    const elapsed = steps * h;
    carriedTime = Math.max(0, carriedTime - elapsed);
    const contactTime = Math.min(duration, elapsed), scale = contactTime > 0 ? duration / contactTime : 1;
    let segment = 0, consumed = 0, within = 0, peak = 0;
    for (let step = 0; step < steps; step++) {
      const target = Math.min(duration, Math.max(0, ((step + 1) * h - elapsed + contactTime) * scale));
      while (segment < strokes.length && consumed < target - 1e-9) {
        const s = strokes[segment];
        const amount = Math.min(s.duration - within, target - consumed);
        deposit(s, within / s.duration, (within + amount) / s.duration, amount / scale);
        consumed += amount;
        within += amount;
        if (within >= s.duration - 1e-9) { segment++; within = 0; }
      }
      if (left > right) continue;
      // A five-cell guard surrounds every input. Grow it ahead of the fastest
      // resolved wave packet so a short stroke needn't update distant water.
      travelX += h / cellX; travelY += h / cellY;
      const growX = Math.floor(travelX), growY = Math.floor(travelY);
      travelX -= growX; travelY -= growY;
      left = Math.max(1, left - growX); right = Math.min(width - 2, right + growX);
      top = Math.max(1, top - growY); bottom = Math.min(height - 2, bottom + growY);
      for (let row = top; row <= bottom; row++) {
        const end = row * width + right;
        for (let i = row * width + left; i <= end; i++) {
          const forcing = pressure[i] * uptake;
          pressure[i] -= forcing;
          potential[i] = gravity * field[i] - tension * laplacian(field, i) + viscosity * velocity[i] + forcing / h;
        }
      }
      peak = 0;
      for (let row = top; row <= bottom; row++) {
        const end = row * width + right;
        for (let i = row * width + left; i <= end; i++) {
          velocity[i] = (velocity[i] + h * laplacian(potential, i)) / (1 + drag[i] * h);
          field[i] += h * velocity[i];
          peak = Math.max(peak, Math.abs(field[i]), .014 * Math.abs(velocity[i]));
        }
      }
    }
    if (peak < .000005 && !strokes.length) {
      field.fill(0); velocity.fill(0); pressure.fill(0); potential.fill(0);
      left = width; right = 0; top = height; bottom = 0;
      travelX = travelY = 0;
      carriedTime = 0;
      awake = false;
    }
    strokes.length = 0;
    duration = 0;
    return awake;
  }

  return { width, height, field, stroke, advance, get active() { return awake; } };
}
