// A slender capillary jet is represented by its moving head, wet root and
// four cross-sections. The neck loses radius under extension and drains into
// the head and the sheet when its wavelength exceeds its circumference.
const NODES_PER_STRAND = 6;
export const GALLERY_LIGAMENT_NODES = 2 * NODES_PER_STRAND;
const fractions = [0, .22, .42, .63, .82, 1];
const sectionRadii = [1.0, .93, .72, .47, .55, 1];

type RimDistance = (x: number, y: number) => number;
type MaterialAt = (x: number, y: number) => { dx: number; dy: number };
type Merge = (x: number, y: number, dx: number, dy: number, power: number) => void;
type Strand = {
  x: number; y: number; nx: number; ny: number;
  tipX: number; tipY: number; vx: number; vy: number;
  rootX: number; rootY: number; rootDepth: number;
  radius: number; throatRadius: number; neckLoss: number; proximal: number; distal: number;
  budget: number; pinched: boolean; touched: boolean; exposed: boolean;
};

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, value));
}

export function makeGalleryLigaments() {
  const nodes = new Float32Array(GALLERY_LIGAMENT_NODES * 3);
  const sources = new Float32Array(GALLERY_LIGAMENT_NODES * 2);
  const strands: (Strand | undefined)[] = [undefined, undefined];

  function geometry(slot: number, s: Strand, aspect: number, neck: number) {
    const dx = (s.tipX - s.rootX) * aspect, dy = s.tipY - s.rootY;
    const length = Math.hypot(dx, dy);
    // A wet root initially follows its normal, then shears toward the head.
    // Taper each section at fixed volume as the drawn-out column lengthens.
    const stretch = Math.sqrt(.047 / Math.max(.047, length));
    const bend = clamp((s.vy * dx - s.vx * dy) * .032, -.025, .025);
    const tipRadius = s.radius * Math.cbrt(1 + .12 * (1 - neck));
    for (let i = 0; i < NODES_PER_STRAND; i++) {
      let u = fractions[i];
      if (s.pinched && i < 3) u *= s.proximal;
      if (s.pinched && i === 4) u = 1 - (1 - u) * s.distal;
      const curve = 4 * u * (1 - u) * bend;
      const j = 3 * (slot * NODES_PER_STRAND + i);
      nodes[j] = s.rootX + (u * dx - s.ny * curve) / aspect;
      nodes[j + 1] = s.rootY + u * dy + s.nx * curve;
      let radius = s.radius * sectionRadii[i] * stretch;
      if (i === 0) radius = s.radius * .76;
      if (i === 3) radius = s.throatRadius * stretch * neck;
      if (i === 2 || i === 4) radius *= .65 + .35 * neck;
      if (s.pinched && i === 4) radius *= s.distal;
      if (i === 5) radius = tipRadius;
      nodes[j + 2] = radius;
    }
  }

  function release(x: number, y: number, dirX: number, dirY: number, nx: number, ny: number,
    outwardSpeed: number, aspect: number, materialAt?: MaterialAt) {
    if (![x, y, dirX, dirY, nx, ny, outwardSpeed, aspect].every(Number.isFinite)
      || aspect <= 0) return;
    const normal = Math.hypot(nx, ny), direction = Math.hypot(dirX, dirY);
    if (normal < .001 || direction < .001) return;
    nx /= normal; ny /= normal; dirX /= direction; dirY /= direction;
    const incidence = nx * dirX + ny * dirY;
    const normalPull = outwardSpeed * Math.min(1, Math.max(0, incidence) / .72) ** 2;
    if (incidence < .43 || normalPull <= .34) return;
    const slot = strands.findIndex(s => !s);
    if (slot < 0 || strands.some(s => s && Math.hypot((s.x - x) * aspect, s.y - y) < .12)) return;
    // A gentle exit draws a narrow thread. The available cross-section grows
    // with normal momentum, so a deliberate pull can release a smaller bead.
    const pickup = clamp((normalPull - .34) / .58, 0, 1);
    const drive = Math.sqrt(clamp((normalPull - .34) / 4.46, 0, 1));
    const radius = .010 + .012 * pickup + .014 * drive;
    const tangent = clamp((nx * dirY - ny * dirX) / incidence, -.88, .88);
    const launch = 1.25 + pickup * (1.12 + .92 * drive * (1 - drive)) + 1.38 * drive;
    const tipDepth = -.044 - 1.5 * radius;
    const rootDepth = tipDepth - .045;
    const s: Strand = {
      x, y, nx, ny, radius, throatRadius: radius * (.34 + .13 * drive),
      tipX: x + nx * tipDepth / aspect, tipY: y + ny * tipDepth,
      rootX: x + nx * rootDepth / aspect, rootY: y + ny * rootDepth, rootDepth: -1.05 * radius,
      vx: launch * (nx - .73 * ny * tangent), vy: launch * (ny + .73 * nx * tangent),
      neckLoss: 0, proximal: 1, distal: 1, budget: 1.2 + .7 * drive * drive,
      pinched: false, touched: false, exposed: false,
    };
    strands[slot] = s;
    geometry(slot, s, aspect, 1);
    for (let i = slot * NODES_PER_STRAND; i < (slot + 1) * NODES_PER_STRAND; i++) {
      const px = nodes[3 * i], py = nodes[3 * i + 1], sample = materialAt?.(px, py);
      sources[2 * i] = px - (sample?.dx ?? 0);
      sources[2 * i + 1] = py - (sample?.dy ?? 0);
    }
  }

  function stir(x0: number, y0: number, x1: number, y1: number, speed: number, aspect: number) {
    if (![x0, y0, x1, y1, speed, aspect].every(Number.isFinite) || speed <= 0 || aspect <= 0) return false;
    const dx = (x1 - x0) * aspect, dy = y1 - y0, length = Math.hypot(dx, dy);
    if (length < .0001) return false;
    let stirred = false;
    for (let slot = 0; slot < strands.length; slot++) {
      const s = strands[slot];
      if (!s || s.budget <= 0 || s.touched) continue;
      const reach = .045 + 1.65 * s.radius;
      let weight = 0;
      for (let i = s.pinched ? 4 : 2; i < NODES_PER_STRAND; i++) {
        const j = 3 * (slot * NODES_PER_STRAND + i);
        const px = (nodes[j] - x0) * aspect, py = nodes[j + 1] - y0;
        const u = clamp((px * dx + py * dy) / (length * length), 0, 1);
        const distance = Math.hypot(px - u * dx, py - u * dy);
        if (distance < reach) weight = Math.max(weight, fractions[i] * (1 - (distance / reach) ** 2) ** 2);
      }
      if (weight === 0) continue;
      const mix = (1 - Math.exp(-length / .084)) * weight;
      const transfer = 2.8 * speed / (1.6 + speed);
      let dvx = mix * (transfer * dx / length - s.vx), dvy = mix * (transfer * dy / length - s.vy);
      if (!s.pinched) {
        // A slower pointer following the jet can still shear it sideways.
        // Let its leading tip coast while the pointer continues outward.
        const following = Math.max(0, (dx * s.nx + dy * s.ny) / length) * clamp((4.2 - speed) / 1.8, 0, .82);
        const braking = Math.min(0, dvx * s.nx + dvy * s.ny) * following;
        dvx -= braking * s.nx; dvy -= braking * s.ny;
      }
      const cost = Math.hypot(dvx, dvy), gain = cost > 0 ? Math.min(1, s.budget / cost) : 0;
      s.vx += gain * dvx; s.vy += gain * dvy;
      s.budget -= gain * cost;
      stirred = true;
    }
    return stirred;
  }

  function advance(dt: number, aspect: number, rimDistance: RimDistance, onMerge?: Merge) {
    if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(aspect) || aspect <= 0) return strands.some(Boolean);
    const elapsed = Math.min(dt, .10), steps = Math.ceil(elapsed * 150), h = elapsed / steps;
    for (let slot = 0; slot < strands.length; slot++) {
      const s = strands[slot];
      if (!s) continue;
      const tangent = -(s.tipX - s.x) * aspect * s.ny + (s.tipY - s.y) * s.nx;
      const slide = clamp(tangent * .48, -.075, .075);
      const baseX = s.x - s.ny * slide / aspect, baseY = s.y + s.nx * slide;
      // Find the moving sheet along the local outward normal. A Newton step
      // uses its actual slope because transported artwork deforms this SDF.
      let depth = s.rootDepth;
      for (let iteration = 0; iteration < 3; iteration++) {
        const x = baseX + depth * s.nx / aspect, y = baseY + depth * s.ny;
        const d = rimDistance(x, y);
        const offset = .012;
        const slope = clamp((rimDistance(x + offset * s.nx / aspect, y + offset * s.ny) - d) / offset, .45, 2.4);
        depth = clamp(depth - (d + 1.05 * s.radius) / slope, -.32, .33);
      }
      let rootX = baseX + s.nx * depth / aspect, rootY = baseY + s.ny * depth;
      // A glancing root can slide past a rounded corner. Follow its nearest
      // face when the original normal no longer intersects the wet sheet.
      for (let correction = 0; correction < 2; correction++) {
        const gap = rimDistance(rootX, rootY) + 1.05 * s.radius;
        if (gap <= .003) break;
        const e = .008;
        const xSlope = (rimDistance(rootX + e / aspect, rootY) - rimDistance(rootX - e / aspect, rootY)) / (2 * e);
        const ySlope = (rimDistance(rootX, rootY + e) - rimDistance(rootX, rootY - e)) / (2 * e);
        const scale = gap / Math.max(.12, xSlope * xSlope + ySlope * ySlope);
        rootX -= scale * xSlope / aspect;
        rootY -= scale * ySlope;
      }
      const rimSpeed = clamp((depth - s.rootDepth) / elapsed, -2.5, 3.0);
      s.rootDepth = depth;
      // Glancing liquid can sweep around a corner. Its wetting force follows
      // the closest sheet at the head, including a different edge on return.
      const e = .007;
      const gx = rimDistance(s.tipX + e / aspect, s.tipY) - rimDistance(s.tipX - e / aspect, s.tipY);
      const gy = rimDistance(s.tipX, s.tipY + e) - rimDistance(s.tipX, s.tipY - e);
      const gradient = Math.hypot(gx, gy);
      const wetX = gradient > .0001 ? gx / gradient : s.nx;
      const wetY = gradient > .0001 ? gy / gradient : s.ny;
      let neck = 1;
      for (let step = 0; step < steps; step++) {
        // Ease the submerged supply point up from inside the existing sheet.
        const follow = rimSpeed < 0 ? 1 : 1 - Math.exp(-36 * h);
        s.rootX += (rootX - s.rootX) * follow;
        s.rootY += (rootY - s.rootY) * follow;
        const lx = (s.tipX - s.rootX) * aspect, ly = s.tipY - s.rootY;
        const length = Math.hypot(lx, ly);
        const gap = rimDistance(s.tipX, s.tipY);
        const freeRadius = s.radius * Math.cbrt(1.12);
        if (gap > -.40 * s.radius) s.exposed = true;
        const normalVelocity = s.vx * wetX + s.vy * wetY;
        if (s.pinched && !s.touched && gap <= freeRadius) {
          s.touched = true;
          const inward = Math.min(-.14, normalVelocity - rimSpeed);
          const lateral = wetX * s.vy - wetY * s.vx;
          const speed = Math.hypot(inward, lateral);
          onMerge?.(s.tipX - wetX * gap / aspect, s.tipY - wetY * gap,
            (inward * wetX - lateral * wetY) / speed, (inward * wetY + lateral * wetX) / speed,
            Math.min(1, speed / 2.0));
        }
        if (gap < -1.26 * freeRadius && normalVelocity < 0 && (s.exposed || length < .10)) {
          strands[slot] = undefined;
          nodes.fill(0, slot * NODES_PER_STRAND * 3, (slot + 1) * NODES_PER_STRAND * 3);
          break;
        }

        const localRadius = s.throatRadius * Math.sqrt(.047 / Math.max(.047, length));
        if (!s.pinched) {
          const slenderness = length / (2 * Math.PI * Math.max(.002, localRadius - s.neckLoss));
          // Rayleigh–Plateau drainage accelerates as the neck gets thinner.
          // A short submerged column is continuously replenished from the sheet.
          const exposure = clamp((gap - .15 * s.radius) / s.radius, 0, 1);
          s.neckLoss = Math.max(0, s.neckLoss + h * (.17 * clamp(slenderness - .88, 0, 2.5) * exposure
            - 5 * (1 - exposure) * s.neckLoss));
          if (s.neckLoss >= localRadius && gap > 1.12 * freeRadius) s.pinched = true;
        }
        neck = s.pinched ? 0 : Math.max(.045, 1 - s.neckLoss / localRadius);
        if (s.pinched) {
          // The two broken ends retract into their own reservoirs.
          s.proximal *= Math.exp(-13 * h);
          s.distal *= Math.exp(-16 * h);
        }
        // Immersed liquid is carried by the moving sheet. Outside, the bead
        // retains the momentum it acquired and its surrounding fluid is still.
        const carrier = s.pinched && !s.touched ? 0 : .75 * rimSpeed * clamp(1 - gap / (2.4 * s.radius), 0, 1);
        const slipX = s.vx - s.nx * carrier, slipY = s.vy - s.ny * carrier;
        const drag = 4.0 + 2.03 * Math.hypot(slipX, slipY);
        // While connected, line tension acts along the filament. A released
        // bead glides along the rim in a shallow wetting field; capture grows
        // as it approaches the surface. Gravity gives oblique paths a slight sag.
        const tension = s.pinched || length < .015 ? 0 : 2.25 * neck / length;
        const wetting = (s.pinched ? 4.8 : 3.8) + 3.4 / (1 + 9 * Math.max(0, gap));
        s.vx += h * (-drag * slipX - tension * lx - wetting * wetX);
        s.vy += h * (-drag * slipY - tension * ly - wetting * wetY - .20);
        s.tipX += h * s.vx / aspect;
        s.tipY += h * s.vy;
      }
      if (strands[slot]) geometry(slot, s, aspect, neck);
    }
    return strands.some(Boolean);
  }
  return { nodes, sources, release, stir, advance, get active() { return strands.some(Boolean); } };
}
