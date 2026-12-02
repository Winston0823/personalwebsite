export const DROPLET_COUNT = 10;

type Bead = {
  homeX: number;
  homeY: number;
  radius: number;
  tension: number;
  mobility: number;
  tangent: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
};

/** The state is in units of panel height, with y pointing up as in texture UVs. */
export class GalleryDroplets {
  readonly balls = new Float32Array(DROPLET_COUNT * 3);
  private readonly beads: Bead[] = [];
  private lastDrive = 0;
  private awake = false;

  constructor(projectKey: string) {
    let seed = 2166136261;
    for (const letter of projectKey) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const side of [0, 1]) {
      const cluster = .21 + random() * .56;
      const sideCluster = .25 + random() * .5;
      for (let i = 0; i < DROPLET_COUNT / 2; i++) {
        // A heavier lobe stays joined while smaller neighbors shear away.
        const radius = [ .082, .051, .029, .063, .04 ][i] * (.85 + .3 * random());
        const inset = radius + .025;
        const onEnd = i < 3;
        const spread = (.041 + .022 * random()) * (onEnd ? i - 1 : i - 3.5);
        let homeX = onEnd ? cluster + spread : 1 - inset;
        let homeY = onEnd ? inset : sideCluster + spread;
        if (side) { homeX = 1 - homeX; homeY = 1 - homeY; }
        this.beads.push({
          homeX, homeY, radius,
          tension: 41 + 26 * random() + 200 * radius,
          mobility: (.9 + .3 * random()) * (.045 / radius) ** .6,
          tangent: (random() - .5) * .44,
          x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0,
        });
      }
    }
    this.writeBalls(1);
  }

  update(dt: number, signedSpeed: number, panelAspect: number) {
    const aspect = Math.max(.2, panelAspect);
    const drive = Math.tanh(signedSpeed / 2);
    if (!this.awake && Math.abs(drive) < .0001) return false;
    const elapsed = Math.max(0, Math.min(.05, dt));
    if (!elapsed) return this.awake;
    const substeps = Math.ceil(elapsed * 120);
    const h = elapsed / substeps;
    const impulse = drive - this.lastDrive;
    this.lastDrive = drive;
    let energy = 0;
    for (let step = 0; step < substeps; step++) {
      energy = 0;
      for (const bead of this.beads) {
        // Scroll acceleration kicks the film; the drag on moving fluid
        // sustains a tail until the carrier stops. Momentum survives landing.
        const refill = 1 + Math.hypot(bead.x, bead.y) ** 2 * 8;
        const drag = 5.5 + bead.radius * 42;
        const push = bead.mobility * (drive * 14 + (step === 0 ? impulse / h * .57 : 0));
        bead.ax = push * (.56 + bead.tangent) - bead.x * bead.tension * refill - drag * bead.vx;
        bead.ay = push * (-.84 + bead.tangent * .45) - bead.y * bead.tension * refill - drag * bead.vy;
      }
      // Short-range pressure and cohesion exchange equal and opposite impulses.
      // At rest the beads are submerged, so only exposed material interacts.
      for (let i = 0; i < this.beads.length; i++) {
        const a = this.beads[i];
        for (let j = i + 1; j < this.beads.length; j++) {
          const b = this.beads[j];
          const dx = (b.homeX - a.homeX) * aspect + b.x - a.x;
          const dy = b.homeY - a.homeY + b.y - a.y;
          const reach = (a.radius + b.radius) * 1.75;
          const r2 = dx * dx + dy * dy;
          if (r2 >= reach * reach || r2 < 1e-8) continue;
          const r = Math.sqrt(r2);
          const exposure = Math.min(1, (Math.abs(a.x) + Math.abs(a.y) + Math.abs(b.x) + Math.abs(b.y)) * 4);
          const force = 85 * (r - .85 * (a.radius + b.radius)) * (1 - r / reach) * exposure / r;
          a.ax += dx * force; a.ay += dy * force;
          b.ax -= dx * force; b.ay -= dy * force;
        }
      }
      for (const bead of this.beads) {
        bead.vx += bead.ax * h; bead.vy += bead.ay * h;
        bead.x += bead.vx * h; bead.y += bead.vy * h;
        energy = Math.max(energy, Math.abs(bead.x), Math.abs(bead.y), Math.abs(bead.vx) * .12, Math.abs(bead.vy) * .12);
      }
    }
    this.awake = energy > .00035 || Math.abs(drive) > .0001;
    if (!this.awake) {
      for (const bead of this.beads) bead.x = bead.y = bead.vx = bead.vy = 0;
    }
    this.writeBalls(aspect);
    return this.awake;
  }

  private writeBalls(aspect: number) {
    for (const [i, bead] of this.beads.entries()) {
      this.balls[i * 3] = bead.homeX + bead.x / aspect;
      this.balls[i * 3 + 1] = bead.homeY + bead.y;
      this.balls[i * 3 + 2] = bead.radius;
    }
  }
}
