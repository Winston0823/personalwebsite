import { ShaderMaterial, Vector2, Vector3 } from "three";
import { DROPLET_COUNT } from "./gallery-droplets";
import { GALLERY_LIGAMENT_NODES } from "./gallery-ligament";

export function makeLiquidMaterial(seed: number, balls: Float32Array) {
  // A project carries three reproducible flow profiles through filtering and reloads.
  function patternPhase(index: number) {
    let bits = seed ^ Math.imul(index + 1, 0x9e3779b9);
    bits = Math.imul(bits ^ (bits >>> 16), 0x21f0aaad);
    return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296 * 2 * Math.PI;
  }
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      art: { value: null },
      currentMap: { value: null },
      hasCurrent: { value: false },
      crop: { value: new Vector2(1, 1) },
      aspect: { value: 1 },
      phase: { value: (seed % 1009) * .017 },
      patternPhase: { value: new Vector3(patternPhase(0), patternPhase(1), patternPhase(2)) },
      motionMix: { value: new Vector3(1, 0, 0) },
      flow: { value: 0 },
      travel: { value: 0 },
      idleTime: { value: 0 },
      stride: { value: new Vector2() },
      front: { value: 0 },
      tail: { value: 0 },
      balls: { value: balls },
      hasLigament: { value: false },
      ligamentNodes: { value: new Float32Array(GALLERY_LIGAMENT_NODES * 3) },
      ligamentSources: { value: new Float32Array(GALLERY_LIGAMENT_NODES * 2) },
    },
    vertexShader: `
      attribute vec3 water;
      uniform vec2 stride;
      uniform float front, tail, aspect;
      uniform vec3 patternPhase, motionMix;
      varying vec2 panel;
      varying vec3 meshWave;
      void main() {
        panel = position.xy;
        meshWave = water;
        vec2 axis = normalize(stride * vec2(aspect, 1.) + vec2(.000001));
        vec2 metric = position.xy * vec2(aspect, 1.);
        float along = dot(metric,axis);
        vec2 side = vec2(-axis.y,axis.x);
        float across = dot(metric,side);
        float headward = along * sign(front);
        float cap = smoothstep(-.17,.27,headward);
        // Each advancing edge tapers to a tip that can reach the destination
        // ahead of the heavier sheet. Fork prongs arrive at different times.
        float streamLane = .15*sin(patternPhase.x) + .035*sin(3.*headward + patternPhase.x);
        float stream = (across - streamLane) / mix(.28,.16,cap);
        float curlHand = mix(-1.,1.,step(3.14159,patternPhase.y));
        float curlLane = .12*cos(patternPhase.y) + curlHand*.11*sin(cap*2.6);
        float hook = (across - curlLane) / mix(.32,.22,cap);
        float forkCenter = across - .12*sin(patternPhase.z);
        float gap = mix(.13,.23 + .04*cos(patternPhase.z),cap);
        float forkHand = mix(-1.,1.,step(3.14159,patternPhase.z));
        vec2 prongs = (forkCenter*forkHand + vec2(-gap,gap)) / mix(.23,.15,cap);
        vec2 lobes = exp(-prongs*prongs);
        vec3 reach = vec3(exp(-stream*stream),exp(-hook*hook),max(lobes.x,.67*lobes.y));
        float pull = cap * (.045 + .955 * dot(reach,motionMix));
        float lag = smoothstep(-.23,.34,along * sign(tail));
        vec2 displaced = position.xy + stride * (front*pull + tail*lag);
        // Bend the stretched neck in its new position. The leading tip exits
        // the bend aligned with travel, without twisting the sheet over itself.
        float stretched = dot(displaced * vec2(aspect,1.),axis)*sign(front);
        float throat = smoothstep(.06,.50,stretched) * (1.-smoothstep(.52,.93,stretched));
        float bend = motionMix.y * curlHand*.32 + motionMix.z * .18*tanh(7.*forkCenter);
        displaced += side / vec2(aspect,1.) * (abs(front)*throat*bend);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced,position.z,1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D art, currentMap;
      uniform bool hasCurrent, hasLigament;
      uniform vec2 crop;
      uniform float aspect, phase, flow, travel, idleTime;
      uniform vec3 patternPhase, motionMix;
      uniform vec3 balls[${DROPLET_COUNT}];
      uniform vec3 ligamentNodes[${GALLERY_LIGAMENT_NODES}];
      uniform vec2 ligamentSources[${GALLERY_LIGAMENT_NODES}];
      varying vec2 panel;
      varying vec3 meshWave;

      // Pair the four cubic B-spline weights along each axis. Hardware
      // bilinear filtering reconstructs the entire 4x4 footprint in four reads.
      vec3 sampleCurrent(vec2 point) {
        vec2 size = vec2(textureSize(currentMap,0));
        vec2 grid = clamp(.5 + point / vec2(1.9,-2.2),0.,1.) * (size-1.);
        vec2 cell = floor(grid), f = grid-cell, back = 1.-f;
        vec2 w0 = back*back*back/6., w3 = f*f*f/6.;
        vec2 w1 = (4.+f*f*(3.*f-6.))/6.;
        vec2 w2 = (4.+back*back*(3.*back-6.))/6.;
        vec2 high = w2+w3;
        vec2 a = (cell-.5+w1/(w0+w1))/size;
        vec2 b = (cell+1.5+w3/high)/size;
        vec3 rowA = mix(texture2D(currentMap,a).rgb,texture2D(currentMap,vec2(b.x,a.y)).rgb,high.x);
        vec3 rowB = mix(texture2D(currentMap,vec2(a.x,b.y)).rgb,texture2D(currentMap,b).rgb,high.x);
        return mix(rowA,rowB,high.y);
      }

      // A soft union gives connected liquid a narrowing neck before pinch-off.
      float joinLiquid(float a, float b, float width) {
        float overlap = max(width - abs(a - b), 0.) / width;
        return min(a, b) - .25 * overlap * overlap * width;
      }

      // A family of tilted normals reflects a long strip light. Its narrow
      // axis picks out a crest; its long axis lets the reflection follow it.
      float stripReflection(vec2 tilt, vec2 axis, float center, vec2 spread) {
        vec2 face = vec2(dot(tilt,axis)-center,dot(tilt,vec2(-axis.y,axis.x))) / spread;
        return exp(-dot(face,face));
      }

      void main() {
        vec2 metric = vec2(aspect, 1.);
        vec2 dragOffset = vec2(0.);
        vec3 ripple = meshWave;
        if (hasCurrent) {
          vec3 current = sampleCurrent(panel);
          dragOffset = current.xy;
          ripple.x = current.z;
          // The shallow fold around an entrained parcel can catch light even
          // during a gentle pass. Its slope steers refraction and reflection
          // together while the underlying height still defines the silhouette.
          float excursion = length(dragOffset*metric);
          float opticalHeight = current.z + .145*excursion/(1.+excursion/.060);
          vec2 dx = dFdx(panel), dy = dFdy(panel);
          vec2 dh = vec2(dFdx(opticalHeight),dFdy(opticalHeight));
          float det = dx.x*dy.y - dx.y*dy.x;
          if (abs(det) > .000000000001) {
            vec2 gradient = (dh.x*vec2(dy.y,-dy.x) + dh.y*vec2(-dx.y,dx.x)) / det;
            ripple.yz = gradient * vec2(3.8/48.,-4.4/28.);
          }
        }
        // Sample the moving liquid at fixed locations. Cursor flow transports
        // material coordinates without pulling the vertices of the mesh.
        vec2 sheetPanel = panel - dragOffset;
        vec2 sheet = sheetPanel * metric;
        // Local undulations travel across each sheet at its own phase.
        vec2 streamEddy = vec2(
          sin(8.*sheetPanel.y + 3.*sheetPanel.x + patternPhase.x + travel),
          sin(9.*sheetPanel.x - 3.*sheetPanel.y - patternPhase.x*.73 - travel)
        );
        vec2 vortex = sheet - .20*vec2(cos(patternPhase.y), sin(patternPhase.y));
        float angle = flow * .89 * sin(patternPhase.y + travel*.55) * exp(-dot(vortex,vortex)*2.6);
        vec2 curlEddy = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*vortex - vortex;
        vec2 forkEddy = vec2(sin(9.*sheetPanel.y + patternPhase.z - travel),
                             cos(13.*sheetPanel.x + patternPhase.z + travel));
        vec2 q = sheet + motionMix.x * flow * (.10*streamEddy + .04*sin(streamEddy*2.1 + patternPhase.x))
                       + motionMix.y * curlEddy + motionMix.z * flow * vec2(.056,.115)*forkEddy;
        q += ripple.x * vec2(.4, .64);
        // Two long capillary waves cross at the rim, with displacement fading
        // into the center so captions in the artwork stay easy to read.
        float clock = idleTime * (.83 + .09 * sin(phase));
        vec2 carrier = vec2(10. * sheetPanel.y - clock + phase, 11. * sheetPanel.x - 1.14 * clock - phase);
        vec2 smallWave = .0085 * sin(carrier) + .0035 * sin(1.7 * carrier + clock * .32);
        float perimeter = smoothstep(.28, .49, max(abs(sheetPanel.x), abs(sheetPanel.y)));
        q += smallWave * perimeter * (1. - .85 * flow);
        vec2 crown = vec2(.04*aspect*sheetPanel.y*sheetPanel.y, .075*sheetPanel.x*sheetPanel.x);
        vec2 halfSize = .5 * metric - crown - flow * vec2(.09*aspect,.10);
        float radius = mix(.032,.275,flow);
        vec2 box = abs(q) - halfSize + radius;
        float sdf = length(max(box,0.)) + min(max(box.x,box.y),0.) - radius;
        // Submerged beads follow the same contour as the resting sheet. As a
        // scroll lifts them clear, they follow their existing simulated paths.
        vec2 beadProbe = mix(q,sheet,smoothstep(0.,.12,flow));
        for (int i = 0; i < ${DROPLET_COUNT}; ++i) {
          vec3 bead = balls[i];
          float d = length(beadProbe - (bead.xy - .5) * metric) - bead.z;
          sdf = joinLiquid(sdf, d, mix(.024,.082,flow));
        }
        vec2 parcelUv = vec2(0.);
        float parcelShare = 0.;
        float rimWidth = mix(.006,.016,flow);
        float rimLens = .018 + flow*.036;
        if (hasLigament) {
          for (int i = 0; i < ${GALLERY_LIGAMENT_NODES}; ++i) {
            vec3 node = ligamentNodes[i];
            if (node.z < .0001) continue;
            vec2 local = panel - node.xy;
            float distanceToCenter = length(local*metric);
            float d = distanceToCenter - node.z;
            float width = 1.1*node.z;
            if (d >= sdf + width) continue;
            float h = clamp(.5 + .5*(sdf-d)/width,0.,1.);
            // The surface and its optical properties share the same blend.
            // Each parcel carries the artwork picked up beneath the rim.
            sdf = mix(sdf,d,h) - width*h*(1.-h);
            float radial = min(1.,distanceToCenter/node.z);
            vec2 pickup = .5 + ligamentSources[i] + local*(.60 + .22*radial*radial);
            parcelUv = mix(parcelUv,pickup,h);
            parcelShare = mix(parcelShare,1.,h);
            rimWidth = mix(rimWidth,min(.006,.18*node.z),h);
            rimLens = mix(rimLens,min(.018,.32*node.z),h);
          }
        }
        float aa = max(fwidth(sdf), .0006);
        float coverage = 1. - smoothstep(-aa,aa,sdf);
        if (coverage < .002) discard;

        // Refraction and the meniscus both use the actual contour, so the light
        // wraps around separated beads and disappears again at the join.
        vec2 normal = normalize(vec2(dFdx(sdf), -dFdy(sdf)) + .000001);
        float rim = exp(-max(0.,-sdf) / rimWidth);
        // A traveling wave bends the artwork along its slope. Carry the rim
        // fully with the current and scale back the shift through the center.
        float scrollBlend = smoothstep(.04,.33,flow);
        vec2 slope = vec2(ripple.y/aspect,-.53*ripple.z);
        vec2 waveLens = 2.6 * slope;
        waveLens /= 1. + length(waveLens)/.024;
        vec2 tilt = vec2(ripple.y*48./(3.8*aspect),-ripple.z*28./4.4);
        if (hasCurrent) {
          // The optical shift bends image detail through each passing crest.
          // Limit the angle at steep faces to keep the artwork recognizable.
          waveLens = .25*tilt / (1.+length(tilt)/.17);
        }
        vec2 waveUv = mix(waveLens/metric,2.*ripple.yz,scrollBlend);
        vec2 lens = q-sheet - (1.-scrollBlend)*(1.-perimeter)*ripple.x*vec2(.4,.64);
        vec2 drag = dragOffset * metric;
        vec2 interior = .44*drag / (1.+length(drag)/.105);
        vec2 flowUv = .5 + panel + (.65*lens - mix(interior,drag,perimeter))/metric + waveUv;
        flowUv = (1.-parcelShare)*flowUv + parcelUv;
        flowUv -= normal * rim * rimLens / metric;
        vec2 reflected = 1. - abs(mod(flowUv, 2.) - 1.);
        vec3 color = texture2D(art, .5 + (reflected-.5)*crop).rgb;
        float light = pow(max(dot(normal, normalize(vec2(-.52,.85))),0.), 3.);
        float glint = .5 + .5 * sin(8.*panel.x - 6.*panel.y - clock + phase);
        light += .21 * glint * glint * (1. - flow);
        color *= 1. - .17 * rim;
        color += vec3(.83,.93,1.) * (rim*(.055 + light*.64) + scrollBlend*min(.09,length(ripple.yz)*2.2));
        // Grazing light turns toward the crest and away on the trailing face.
        float crest = clamp(2.1*dot(slope,vec2(-.65,.76)),-.025,.045);
        float scrollLight = clamp(dot(3.8*ripple.yz,vec2(-.65,.76)),-.14,.14);
        float rippleLight = mix(crest,scrollLight,scrollBlend);
        vec3 reflection = mix(vec3(.16,.20,.21)+.20*color,vec3(.80,.92,1.),scrollBlend);
        color = color*(1. + min(0.,rippleLight)) + max(0.,rippleLight)*reflection;
        if (hasCurrent) {
          // A reflection sweeps across the sheet even while the actual
          // change in height is small. Strong impacts compress the response.
          vec2 facing = 3.8*tilt/(1.+3.6*length(tilt));
          vec2 key = vec2(-.60,.80);
          float exposure = (1.-scrollBlend)*(1.-parcelShare);
          float lift = smoothstep(.008,.095,length(facing))*exposure;
          float feather = stripReflection(facing,key,.094,vec2(.099,.45));
          float crestGlint = stripReflection(facing,key,.104,vec2(.028,.29));
          float returnGlint = stripReflection(facing,vec2(.84,.54),.15,vec2(.043,.27));
          float shoulder = stripReflection(facing,key,.175,vec2(.048,.36));
          float angleToKey = dot(facing,key);
          float backFace = smoothstep(.012,.18,-angleToKey);
          // Very shallow swells catch the broad edge of the light before
          // their normals turn far enough to reflect its bright center.
          float grazing = exposure * angleToKey / (.036+abs(angleToKey))
                        * (1.-smoothstep(.03,.13,length(facing)));
          float luminance = clamp(dot(color,vec3(.2126,.7152,.0722)),0.,1.);
          float shade = lift * (backFace + .65*shoulder) * mix(.075,.23,sqrt(luminance))
                      + .09*max(0.,-grazing)*(.55+.45*luminance);
          float core = crestGlint*crestGlint*crestGlint;
          float shine = lift * (.022*feather + .075*crestGlint + .135*core + .040*returnGlint)
                      + .036*max(0.,grazing);
          vec3 reflectedLight = mix(vec3(.92,.965,.956),vec3(1.),luminance);
          color = mix(color*(1.-shade),reflectedLight,shine*mix(.78,1.,luminance));
        }
        gl_FragColor = vec4(color,coverage);
        #include <colorspace_fragment>
      }
    `,
  });
}
