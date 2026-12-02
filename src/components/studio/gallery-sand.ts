import {
  Color, DataTexture, Mesh, NearestFilter, PlaneGeometry, RedFormat, RepeatWrapping,
  Scene, ShaderMaterial, Vector2,
} from "three";

// The grains stay registered to the paper. Only their concentration shifts as
// the broad banks drift or the pointer draws a shallow current through them.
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

  const size = new Vector2(1, 1), target = new Vector2();
  const lead = new Vector2(), wake = new Vector2();
  let hasPointer = false;
  const material = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      paper: { value: paper }, size: { value: size }, clock: { value: 0 },
      // The transparent pigment is composited directly over white in display space.
      accent: { value: new Color(accentColor).convertLinearToSRGB() },
      lead: { value: lead }, wake: { value: wake },
    },
    vertexShader: `
      varying vec2 p;
      varying float density, edge;
      uniform vec2 size, lead, wake;
      uniform float clock;
      float bank(float x, float width) {
        float d = x / width;
        return exp(-d*d);
      }
      void main() {
        p = uv;
        gl_Position = vec4(position.xy, 0., 1.);
        vec2 metric = vec2(size.x / size.y, 1.);
        vec2 trail = (lead-wake)*metric;
        vec2 fromWake = (p-wake)*metric;
        float t = clamp(dot(fromWake,trail)/max(dot(trail,trail),.0001),0.,1.);
        vec2 crossFlow = fromWake - t*trail;
        float influence = exp(-dot(crossFlow,crossFlow)*22.);
        vec2 q = p - .25*influence*trail/((1.+3.*length(trail))*metric);
        float tide = .007*sin(.17*clock + 3.1*q.x) + .004*sin(.11*clock - 4.*q.y);
        // A long bank rises into the left margin, with a softer countercurrent
        // high on the right. The center is left open for the project and title.
        float lower = q.y - (.205 + .088*cos(4.9*q.x+.32) - .064*sin(6.1*q.x-.25)
                              + .026*sin(7.8*q.x+.72) + tide);
        float upper = (1.-q.y) - (.04+.095*sin(4.7*q.x-3.9) + .10*q.x - .7*tide);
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
      varying vec2 p;
      varying float density, edge;
      uniform vec2 size;
      uniform sampler2D paper;
      uniform vec3 accent;
      void main() {
        vec2 pixel = p*size;
        float coarse = texture2D(paper, (floor(pixel*.39)+.5)/256.).r;
        float grain = texture2D(paper, (floor(pixel*1.32)+.5)/256.).r;
        float speck = smoothstep(1.-max(.002,.56*density),1.,grain)*smoothstep(.001,.04,density);
        float dust = .006*grain*grain + density*(.075+.065*coarse*coarse);
        float ink = min(.48, dust + (.19+.27*coarse)*speck);
        // A second grain size catches the light on the crests. Independent
        // samples leave gaps of white and graphite between the turquoise flecks.
        float salt = texture2D(paper, (floor(pixel*.85)+vec2(107.5,71.5))/256.).r;
        float scatter = edge*(.62+.38*coarse);
        float fleck = smoothstep(.985-.32*scatter,.999-.16*scatter,salt);
        float turquoise = edge*fleck*(.56+.41*grain);
        float graphite = ink*(1.-turquoise);
        float alpha = graphite+turquoise;
        vec3 pigment = (vec3(.19,.238,.229)*graphite + accent*turquoise)/max(alpha,.00001);
        gl_FragColor = vec4(pigment,alpha);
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

  function point(x: number, y: number) {
    target.set(x, y);
    if (!hasPointer) {
      lead.copy(target);
      wake.copy(target);
      hasPointer = true;
    }
  }
  function advance(time: number, dt: number) {
    lead.lerp(target, 1 - Math.exp(-9 * dt));
    wake.lerp(lead, 1 - Math.exp(-2.4 * dt));
    material.uniforms.clock.value = time;
  }
  function resetPointer() {
    hasPointer = false;
  }
  return { scene, size, point, advance, resetPointer, dispose() {
    plane.dispose();
    material.dispose();
    paper.dispose();
  } };
}
