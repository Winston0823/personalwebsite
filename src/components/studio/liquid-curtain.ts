// A travelling sheet with a rounded meniscus. The colour comes from reflections
// of long studio softboxes and dark flags in the moving surface normals.
const fragment = `
precision highp float;
uniform vec2 size;
uniform float front;
uniform float tail;
uniform float side;
uniform float time;
uniform vec3 tint;

float merge(float a, float b, float k) {
  float overlap = max(k - abs(a-b), 0.0) / k;
  return max(a,b) + overlap*overlap*k*.25;
}

float shore(float y, float clock) {
  return .115*sin(5.4*y + clock) + .074*sin(9.7*y - .6*clock + .9)
       + .031*sin(16.1*y + .5*clock - .4);
}

float outline(vec2 p, float aspect) {
  float span = aspect*.5 + .52;
  float headX = mix(span, -span, front) + shore(p.y, .52 + .9*front);
  float tailX = mix(span, -span, tail) + shore(p.y+.26, 2.4 + .64*tail);
  float a = p.x - headX;
  float b = tailX - p.x;
  // Narrow necks reach ahead, then pinch off into beads as the sheet passes.
  float y = p.y - .14 + .065*sin(front*3.4);
  float neck = .047 - length(vec2((a+.047)*.40, y + .085*a));
  float tip = .032 - length(vec2((a+.158)*.83, y+.018));
  a = merge(merge(a, neck, .035), tip, .023);
  a = max(a, .012 - length(vec2((p.x-headX+.208)*.95, y+.031)));
  y = p.y+.23-.070*tail;
  float curl = .046 - length(vec2((b+.071)*.43, y-.11*b));
  b = merge(b, curl, .049);
  b = max(b, .019 - length(vec2((tailX-p.x+.201)*.82, y+.029)));
  return min(a,b);
}

float surface(vec2 p) {
  vec2 q = p;
  q.x += .16*sin(3.4*p.y - 1.7*p.x + .10*time);
  q.y += .12*sin(3.9*p.x + 1.4*p.y);
  float fold = .78*q.x + .94*q.y + .12*sin(3.5*q.y-1.5*q.x);
  return .135*sin(5.5*fold + .49*sin(3.2*q.x)) + .035*sin(12.0*fold - .7*q.x)
       + .114*cos(3.1*q.x - 3.6*q.y) + .018*cos(9.0*q.y - 4.0*q.x);
}

float band(float x, float width, float feather) {
  return 1. - smoothstep(width, width+feather, abs(x));
}

void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float aspect = size.x/size.y;
  vec2 p = (uv-.5)*vec2(aspect,1.);
  vec2 travel = vec2(side*p.x,p.y);
  float d = outline(travel,aspect);
  float pixel = 1. / size.y;
  if (d < -pixel) { gl_FragColor=vec4(0.); return; }
  float coverage = smoothstep(-pixel,pixel,d);
  vec2 cloth = p + vec2(side*(front*.53 + tail*.43 + .035*time), .075*front);
  float e = .0018;
  float z = surface(cloth);
  vec2 slope = (vec2(surface(cloth+vec2(e,0.)), surface(cloth+vec2(0.,e)))-z)/e;
  // Across the first few millimetres the normals turn steeply into the edge.
  if (d < .076) {
    vec2 inward = vec2(outline(travel+vec2(side*e,0.),aspect)-d,
                       outline(travel+vec2(0.,e),aspect)-d)/e;
    slope += inward * (1.-smoothstep(0.,.076,d)) * 2.7;
  }
  vec3 N = normalize(vec3(-slope,1.));
  vec3 R = reflect(normalize(vec3(.055*p.x,-.06*p.y,-1.)),N);
  vec2 studio = vec2(.69*R.x/max(.58,length(R.xz)) + .10*R.z, asin(clamp(R.y,-1.,1.))/1.5708);
  float sky = smoothstep(-.95,.62, R.y + .18*R.z);
  vec3 metal = mix(vec3(.012,.015,.024) + .096*tint, vec3(.018,.003,0.) + .875*tint, sky);
  float flag = band(studio.y + .26*studio.x + .24, .10,.12);
  metal *= 1.-.65*flag;
  float broad = band(studio.y - .28*studio.x - .35,.056,.16);
  metal = mix(metal, vec3(.65,.91,.90), .77*broad);
  float key = band(studio.y - .28*studio.x - .40,.018,.038);
  float strip = band(studio.x + .16*studio.y + .46, .013,.040)
              * smoothstep(-.63,.03, studio.y);
  metal = mix(metal, vec3(.93,.99,.96), .79*max(key,strip));
  float edge = exp(-max(0.,d)*190.);
  metal += edge*(.05+.48*pow(1.-N.z,3.))*vec3(.47,.97,.94);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  metal += .022*grain;
  gl_FragColor = vec4(metal*coverage,coverage);
}`;

export function makeLiquidCurtain(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return;
  function compile(type: number, source: string) {
    const shader = gl!.createShader(type)!;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    return shader;
  }
  const vertex = compile(
    gl.VERTEX_SHADER,
    "attribute vec2 vertex; void main(){gl_Position=vec4(vertex,0.,1.);}",
  );
  const pixel = compile(gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram()!;
  gl.attachShader(program, vertex);
  gl.attachShader(program, pixel);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(pixel);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const studio = document.querySelector(".studio") ?? canvas;
  const accent = getComputedStyle(studio).getPropertyValue("--studio-accent-bright").trim();
  const tint = /^#[\da-f]{6}$/i.test(accent) ? parseInt(accent.slice(1), 16) : 0x00bfc3;
  gl.uniform3f(gl.getUniformLocation(program, "tint"), (tint >> 16) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "vertex");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniforms = {
    size: gl.getUniformLocation(program, "size"),
    front: gl.getUniformLocation(program, "front"),
    tail: gl.getUniformLocation(program, "tail"),
    side: gl.getUniformLocation(program, "side"),
    time: gl.getUniformLocation(program, "time"),
  };
  return {
    draw(front: number, tail: number, side: number, seconds: number) {
      if (gl.isContextLost()) return false;
      const ratio = Math.min(devicePixelRatio || 1, 1.5, 1650 / Math.max(innerWidth, innerHeight));
      const width = Math.max(1, Math.round(innerWidth * ratio)),
        height = Math.max(1, Math.round(innerHeight * ratio));
      if (width !== canvas.width || height !== canvas.height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      gl.uniform2f(uniforms.size, width, height);
      gl.uniform1f(uniforms.front, front);
      gl.uniform1f(uniforms.tail, tail);
      gl.uniform1f(uniforms.side, side);
      gl.uniform1f(uniforms.time, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    rest() {
      canvas.width = 1;
      canvas.height = 1;
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
