import {
  Color, DataTexture, LinearFilter, Mesh, NearestFilter, PlaneGeometry, RedFormat, RepeatWrapping, RGBAFormat,
  Scene, ShaderMaterial, Vector2, Vector4,
} from "three";

// Each cell carries the local grain velocity and the distance it has travelled
// from rest. Both are measured in viewport heights, including on a wide screen.
function makeSandCurrent(aspect: number) {
  const rows = 60, cols = Math.max(20, Math.min(190, Math.round((rows - 1) * aspect) + 1));
  const stepX = aspect / (cols - 1), stepY = 1 / (rows - 1);
  let cells = new Float32Array(cols * rows * 4), next = new Float32Array(cells.length);
  const pixels = new Uint8Array(cells.length);
  const texture = new DataTexture(pixels, cols, rows, RGBAFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  let awake = false, filteredSpeed = 0;

  function stroke(x0: number, y0: number, x1: number, y1: number, elapsedMs: number) {
    const ax = x0 * aspect, dx = (x1 - x0) * aspect, dy = y1 - y0;
    const distance = Math.hypot(dx, dy);
    if (distance < .00001) return;
    const elapsed = Math.min(.12, Math.max(.001, elapsedMs / 1000));
    const speed = Math.min(4, distance / elapsed);
    filteredSpeed += (speed - filteredSpeed) * (filteredSpeed ? 1 - Math.exp(-32 * elapsed) : 1);
    const strength = filteredSpeed / (.8 + filteredSpeed);
    const radius = .032 + .034 * strength, reach = 3 * radius;
    const ux = dx / distance, uy = dy / distance;
    const firstCol = Math.max(0, Math.floor((Math.min(ax, ax + dx) - reach) / stepX));
    const lastCol = Math.min(cols - 1, Math.ceil((Math.max(ax, ax + dx) + reach) / stepX));
    const firstRow = Math.max(0, Math.floor((Math.min(y0, y1) - reach) / stepY));
    const lastRow = Math.min(rows - 1, Math.ceil((Math.max(y0, y1) + reach) / stepY));
    if (firstCol > lastCol || firstRow > lastRow) return;
    const travel = Math.min(2.5, distance / radius);
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) {
        const px = col * stepX - ax, py = row * stepY - y0;
        const along = Math.min(distance, Math.max(0, px * ux + py * uy));
        const ex = (px - along * ux) / radius, ey = (py - along * uy) / radius;
        const r2 = ex * ex + ey * ey;
        if (r2 >= 9) continue;
        const side = ey * ux - ex * uy;
        const weight = 1 - Math.exp(-1.8 * travel * Math.exp(-.68 * r2));
        // Grains entrained at the center travel with the sweep. The slower
        // shoulders spread to either side and leave a pair of curling ridges.
        const forward = 1.45 * strength * (1 - .43 * Math.min(3, side * side));
        const outward = .42 * strength * side;
        const i = (row * cols + col) * 4;
        cells[i] += (ux * forward - uy * outward - cells[i]) * weight;
        cells[i + 1] += (uy * forward + ux * outward - cells[i + 1]) * weight;
      }
    }
    awake = true;
  }

  function advance(dt: number) {
    if (!awake || dt <= 0) return;
    // Backtrace the displaced grains in their own current. Slight viscosity
    // transfers momentum into neighboring grains before friction settles them.
    const steps = Math.min(5, Math.ceil(dt * 70)), h = Math.min(.075, dt) / steps;
    const drag = Math.exp(-12 * h), spread = 1 - Math.exp(-11 * h);
    for (let pass = 0; pass < steps; pass++) {
      let amplitude = 0;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++, i += 4) {
          const west = col ? i - 4 : i, east = col < cols - 1 ? i + 4 : i;
          const south = row ? i - cols * 4 : i, north = row < rows - 1 ? i + cols * 4 : i;
          const vx = cells[i], vy = cells[i + 1];
          const shearX = (cells[west] + cells[east] + cells[north] + cells[south]) * .25 - vx;
          const shearY = (cells[west + 1] + cells[east + 1] + cells[north + 1] + cells[south + 1]) * .25 - vy;
          const x = Math.max(0, Math.min(cols - 1.0001, col - h * (vx + spread * shearX) / stepX));
          const y = Math.max(0, Math.min(rows - 1.0001, row - h * (vy + spread * shearY) / stepY));
          const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
          const at = (iy * cols + ix) * 4, above = at + cols * 4;
          const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
          for (let k = 0; k < 4; k++) {
            next[i + k] = a * cells[at + k] + b * cells[at + 4 + k] + c * cells[above + k] + d * cells[above + 4 + k];
          }
          next[i] = (next[i] + spread * shearX - h * 53 * next[i + 2]) * drag;
          next[i + 1] = (next[i + 1] + spread * shearY - h * 53 * next[i + 3]) * drag;
          next[i + 2] = Math.max(-.22, Math.min(.22, next[i + 2] + h * next[i]));
          next[i + 3] = Math.max(-.22, Math.min(.22, next[i + 3] + h * next[i + 1]));
          amplitude = Math.max(amplitude, Math.abs(next[i + 2]), Math.abs(next[i + 3]), .08 * Math.abs(next[i]), .08 * Math.abs(next[i + 1]));
        }
      }
      [cells, next] = [next, cells];
      if (amplitude < .00009) {
        cells.fill(0);
        awake = false;
        return;
      }
    }
    // Two bytes per component keep subpixel travel smooth with linear
    // filtering on every WebGL2 device, including mobile GPUs.
    for (let i = 0; i < cells.length; i += 4) {
      const x = Math.round(32768 + cells[i + 2] * 131070);
      const y = Math.round(32768 + cells[i + 3] * 131070);
      pixels[i] = x >>> 8; pixels[i + 1] = x & 255;
      pixels[i + 2] = y >>> 8; pixels[i + 3] = y & 255;
    }
    texture.needsUpdate = true;
  }
  return { aspect, texture, grid: new Vector2(cols, rows), stroke, advance,
    get active() { return awake; }, resetPointer() { filteredSpeed = 0; } };
}

export function makeGallerySand(accentColor: string) {
  const side = 256;
  const grains = new Uint8Array(side * side);
  let seed = 0x871dac39;
  for (let i = 0; i < grains.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grains[i] = seed >>> 24;
  }
  const paper = new DataTexture(grains, side, side, RedFormat);
  paper.minFilter = paper.magFilter = NearestFilter;
  paper.wrapS = paper.wrapT = RepeatWrapping;
  paper.needsUpdate = true;

  const size = new Vector2(1, 1);
  const clearArea = new Vector4();
  let current: ReturnType<typeof makeSandCurrent> | undefined;
  const material = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      paper: { value: paper }, size: { value: size }, clock: { value: 0 }, clearArea: { value: clearArea },
      // The transparent pigment is composited directly over white in display space.
      accent: { value: new Color(accentColor).convertLinearToSRGB() },
      moving: { value: false }, current: { value: null as DataTexture | null }, grid: { value: new Vector2(1, 1) },
    },
    vertexShader: `
      varying vec2 p, grainsAt, bankOffsets;
      varying float density, edge, agitation;
      uniform vec2 size, grid;
      uniform sampler2D current;
      uniform bool moving;
      uniform float clock;
      float bank(float x, float width) {
        float d = x / width;
        return exp(-d*d);
      }
      void main() {
        p = uv;
        gl_Position = vec4(position.xy, 0., 1.);
        vec2 metric = vec2(size.x / size.y, 1.);
        vec2 offset = vec2(0.);
        if (moving) {
          vec4 bytes = texture2D(current, (uv*(grid-1.)+.5)/grid) * 255.;
          offset = (vec2(dot(bytes.rg,vec2(256.,1.)),dot(bytes.ba,vec2(256.,1.))) - 32768.) / 131070.;
        }
        vec2 q = p - offset / metric;
        grainsAt = q;
        agitation = smoothstep(.0003,.040,length(offset));
        float tide = .007*sin(.17*clock + 3.1*q.x) + .004*sin(.11*clock - 4.*q.y);
        // A long bank rises into the left margin, with a softer countercurrent
        // high on the right. The center is left open for the project and title.
        float lower = q.y - (.205 + .088*cos(4.9*q.x+.32) - .064*sin(6.1*q.x-.25)
                              + .026*sin(7.8*q.x+.72) + tide);
        float upper = (1.-q.y) - (.04+.095*sin(4.7*q.x-3.9) + .10*q.x - .7*tide);
        bankOffsets = vec2(lower, -upper);
        float shoal = smoothstep(.04,.91,q.x);
        // Windward grains catch in the lip. A narrow clearing immediately
        // behind it gives the bank depth even in the almost-white palette.
        float lee = smoothstep(-.022,.023,-lower);
        float lowerBed = .43*bank(lower+.038,.10)*lee + .12*bank(lower+.14,.18);
        float sandbar = .26*bank(lower+.003,.014)*(.70+.30*sin(6.8*q.x+.55));
        lowerBed *= 1.-.53*bank(lower+.031,.014);
        float upperBed = shoal*(.37*bank(upper+.047,.078) + .13*bank(upper-.025,.021));
        density = clamp(lowerBed+sandbar+upperBed,0.,1.);
        float windward = bank(lower-.003,.020)*(.83+.17*sin(10.*q.x+.4));
        edge = max(windward, shoal*bank(upper-.025,.024));
      }
    `,
    fragmentShader: `
      varying vec2 p, grainsAt, bankOffsets;
      varying float density, edge, agitation;
      uniform vec2 size;
      uniform bool moving;
      uniform float clock;
      uniform sampler2D paper;
      uniform vec3 accent;
      uniform vec4 clearArea;
      void main() {
        // A grain holds its offset from the local shoreline as it travels.
        // This carries it around the same bends that define the visible lip.
        bool upperBank = abs(bankOffsets.y) < abs(bankOffsets.x);
        float lane = upperBank ? bankOffsets.y : bankOffsets.x;
        float direction = upperBank ? -1. : 1.;
        float x = grainsAt.x;
        float distanceAlong = size.x*(x + .022*sin(6.*x + direction));
        float speed = clamp(size.y*.024,12.,24.);
        float travel = speed*(clock + .48*sin(.57*clock + direction));
        float along = distanceAlong - direction*travel;
        float across = lane*size.y;
        // Broad pulses pass through the finer grains; a small transverse
        // swell gives the edges some lift without pulling them off course.
        float swell = sin(along*.015 + across*.019 + direction);
        vec2 pixel = vec2(along + 3.*sin(across*.035 + swell),
                          across + 2.4*swell);
        float crest = sin(along*.024 + 1.8*swell + across*.038);
        float coarse = texture2D(paper, (floor(pixel*.39)+.5)/256.).r;
        float grain = texture2D(paper, (floor(pixel*1.32)+.5)/256.).r;
        float bed = density, lip = edge;
        if (moving) {
          // The area of paper feeding a screen pixel increases on the windward
          // shoulder and decreases in its lee. This exposes fine dust in an
          // otherwise white area and gathers the denser turquoise banks.
          float restingArea = abs(dFdx(p.x)*dFdy(p.y));
          float area = abs(determinant(mat2(dFdx(grainsAt),dFdy(grainsAt)))) / max(restingArea,1e-10);
          float squeeze = clamp(area-1.,-.74,1.35);
          float ridge = max(0.,squeeze);
          bed = max(0., density*(1.+.9*squeeze) + .075*agitation + .21*ridge);
          lip = max(0., edge*(1.+.45*squeeze) + .11*ridge);
        }
        // Traveling concentrations of grains make the direction legible
        // even where the individual particles are smaller than one pixel.
        float ribbon = smoothstep(.24,.95,crest);
        lip *= .76 + .52*ribbon;
        bed *= .9 + .23*ribbon;
        float speck = smoothstep(1.-max(.002,.56*bed),1.,grain)*smoothstep(.001,.04,bed);
        float paperGrain = texture2D(paper,(floor(grainsAt*size)+.5)/256.).r;
        float dust = .006*paperGrain*paperGrain + bed*(.075+.065*coarse*coarse);
        float ink = min(.48, dust + (.19+.27*coarse)*speck);
        // A second grain size catches the light on the crests. Independent
        // samples leave gaps of white and graphite between the turquoise flecks.
        float salt = texture2D(paper, (floor(pixel*.85)+vec2(107.5,71.5))/256.).r;
        float scatter = lip*(.62+.38*coarse);
        float fleck = smoothstep(.985-.32*scatter,.999-.16*scatter,salt);
        float turquoise = min(1.,lip)*fleck*(.56+.41*grain);
        float graphite = ink*(1.-turquoise);
        float alpha = graphite+turquoise;
        vec3 pigment = (vec3(.19,.238,.229)*graphite + accent*turquoise)/max(alpha,.00001);
        // Fade in screen space so the clearing stays in place as the grains flow.
        float clearing = length((vec2(p.x,1.-p.y)-clearArea.xy)/clearArea.zw);
        gl_FragColor = vec4(pigment,alpha*smoothstep(.54,1.,clearing));
      }
    `,
  });
  // Resolve the shape of the drifts on a grid. Only the individual grains
  // need to be shaded at screen resolution, including on Retina displays.
  const plane = new PlaneGeometry(2, 2, 80, 144);
  const mesh = new Mesh(plane, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);

  function stroke(x0: number, y0: number, x1: number, y1: number, elapsedMs: number) {
    const aspect = size.x / size.y;
    if (!current || Math.abs(current.aspect - aspect) > .015) {
      current?.texture.dispose();
      current = makeSandCurrent(aspect);
      material.uniforms.current.value = current.texture;
      material.uniforms.grid.value.copy(current.grid);
    }
    current.stroke(x0, y0, x1, y1, elapsedMs);
  }
  function advance(time: number, dt: number) {
    current?.advance(dt);
    material.uniforms.moving.value = !!current?.active && current.texture.version > 0;
    material.uniforms.clock.value = time;
  }
  function resetPointer() {
    current?.resetPointer();
  }
  return { scene, size, clearArea, stroke, get active() { return !!current?.active; }, advance, resetPointer, dispose() {
    current?.texture.dispose();
    plane.dispose();
    material.dispose();
    paper.dispose();
  } };
}
