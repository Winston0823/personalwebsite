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
      rippleMap: { value: null },
      hasRipples: { value: false },
      viewportSize: { value: new Vector2(1, 1) },
      crop: { value: new Vector2(1, 1) },
      cropAnchor: { value: new Vector2(.5, .5) },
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
      uniform sampler2D art, currentMap, rippleMap;
      uniform bool hasCurrent, hasRipples, hasLigament;
      uniform vec2 crop, cropAnchor, viewportSize;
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

      // Successive departure points follow the bend of a current. This lets
      // suspended pigment wind around a circular stroke and unwind on reversal.
      vec2 pigmentTravel(vec2 point, vec2 firstStep, vec2 metric) {
        vec2 upstream = point-firstStep;
        for (int i=0; i<2; ++i) upstream -= sampleCurrent(upstream).xy;
        vec2 offset = upstream-point;
        vec2 excursion = offset*metric/.24;
        return offset*inversesqrt(1.+dot(excursion,excursion));
      }

      float grainCell(vec2 cell) {
        vec3 p = fract(cell.xyx*vec3(.1031,.1030,.0973));
        p += dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }

      float surfaceGrain(vec2 point) {
        vec2 grain = 340.*point + vec2(phase,patternPhase.y)*13.;
        vec2 cell = floor(grain), f = fract(grain);
        f = f*f*(3.-2.*f);
        float a = mix(grainCell(cell),grainCell(cell+vec2(1.,0.)),f.x);
        float b = mix(grainCell(cell+vec2(0.,1.)),grainCell(cell+1.),f.x);
        vec2 footprint = fwidth(grain);
        return (2.*mix(a,b,f.y)-1.)/(1.+.27*dot(footprint,footprint));
      }

      // A soft union gives connected liquid a narrowing neck before pinch-off.
      float joinLiquid(float a, float b, float width) {
        float overlap = max(width - abs(a - b), 0.) / width;
        return min(a, b) - .25 * overlap * overlap * width;
      }

      float heightPair(vec2 a, vec2 b, float blend) {
        return mix(texture2D(rippleMap,a).r,texture2D(rippleMap,b).r,blend);
      }

      // Differentiate a cubic B-spline in grid space. Along each derivative
      // the two negative weights and two positive weights form bilinear pairs.
      vec3 rippleSurface(vec2 point) {
        vec2 size = vec2(textureSize(rippleMap,0));
        vec2 chart = vec2(1.30,-1.44);
        vec2 grid = clamp(.5 + point/chart,0.,1.) * (size-1.);
        vec2 cell = floor(grid), f = grid-cell, back = 1.-f;
        vec2 w0 = back*back*back/6., w3 = f*f*f/6.;
        vec2 w1 = (4.+f*f*(3.*f-6.))/6.;
        vec2 w2 = (4.+back*back*(3.*back-6.))/6.;
        vec2 high = w2+w3;
        vec2 a = (cell-.5+w1/(w0+w1))/size, b = (cell+1.5+w3/high)/size;

        vec2 derivativeWeight = .5+f*back;
        vec2 da = (cell-.5+f*(2.-1.5*f)/derivativeWeight)/size;
        vec2 db = (cell+1.5+.5*f*f/derivativeWeight)/size;
        float dx = heightPair(vec2(db.x,a.y),vec2(db.x,b.y),high.y)
                 - heightPair(vec2(da.x,a.y),vec2(da.x,b.y),high.y);
        float dy = heightPair(vec2(a.x,db.y),vec2(b.x,db.y),high.x)
                 - heightPair(vec2(a.x,da.y),vec2(b.x,da.y),high.x);
        vec2 slope = vec2(dx,dy)*derivativeWeight*(size-1.)/(chart*vec2(aspect,1.));
        return vec3(slope,texture2D(rippleMap,(grid+.5)/size).r);
      }

      // Two neighboring swells form a traveling group; a shorter crossing
      // wave breaks up its crests. The normal is the gradient of their height.
      vec3 swellSurface(vec2 point) {
        vec3 kx = vec3(8.4,10.6,-6.8), ky = vec3(9.7,7.4,13.1);
        vec3 theta = kx*point.x + ky*point.y - idleTime*vec3(.94,1.03,1.24) + patternPhase;
        vec3 amplitude = vec3(.00225,.00155,.0010);
        vec3 derivative = amplitude*cos(theta);
        return vec3(dot(derivative,kx),dot(derivative,ky),dot(amplitude,sin(theta)));
      }

      // Intersect the reflected ray with a finite overhead diffuser. Its
      // feathered perimeter and the bounce off the opposite wall share a
      // fixed studio coordinate system even as the artwork crosses the view.
      vec2 studioLights(vec2 origin, vec3 direction) {
        vec2 hit = origin + 2.1*direction.xy/max(.24,direction.z);
        vec2 v = hit - vec2(.40,-.10);
        vec2 edge = abs(mat2(.971,-.239,.239,.971)*v) - vec2(.61,.085);
        float distanceToBox = length(max(edge,0.)) + min(max(edge.x,edge.y),0.);
        float box = 1. - smoothstep(-.10,.24,distanceToBox);
        box *= .65 + .35*box;
        vec2 wall = (hit-vec2(1.06,-.75))*vec2(.98,1.75);
        float bounce = 1./(1.+dot(wall,wall));
        return vec2(box,bounce);
      }

      float waterFresnel(float cosine) {
        const float flatReflectance = .02037; // ((1.333 - 1) / (1.333 + 1))²
        return flatReflectance + (1.-flatReflectance)*pow(1.-clamp(cosine,0.,1.),5.);
      }

      void main() {
        vec2 metric = vec2(aspect, 1.);
        vec2 dragOffset = vec2(0.);
        vec3 ripple = meshWave;
        if (hasCurrent) {
          vec3 current = sampleCurrent(panel);
          dragOffset = current.xy;
          ripple.x = current.z;
        }
        float scrollBlend = smoothstep(.04,.33,flow);
        vec2 surfacePoint = panel*metric;
        vec3 swell = swellSurface(surfacePoint-dragOffset*metric);
        vec3 wave = swell;
        if (hasRipples) wave += rippleSurface(panel);
        vec2 longSlope = vec2(ripple.y*48./(3.8*aspect),-ripple.z*28./4.4);
        wave.xy += .35*longSlope;
        vec3 incident = normalize(vec3(.12,-.16,-1.));
        vec2 rayShift = vec2(0.);
        float concentration = 0.;
        if (scrollBlend < 1.) {
          vec3 wetNormal = normalize(vec3(-wave.xy,1.));
          vec3 up = vec3(0.,0.,1.);
          const float eta = 1./1.333;
          const float depth = .76;
          vec3 flatRay = refract(incident,up,eta), waterRay = refract(incident,wetNormal,eta);
          // The cover is aligned with the ray through still water. A change
          // in the surface normal changes where that ray meets the cover.
          rayShift = (depth+wave.z)*waterRay.xy/(-waterRay.z) - depth*flatRay.xy/(-flatRay.z);
          vec2 imagePoint = surfacePoint+rayShift;
          // For near-coaxial illumination the viewed patch also receives
          // this light bundle. Concentration is bounded at sharp focal lines.
          float surfaceArea = abs(determinant(mat2(dFdx(surfacePoint),dFdy(surfacePoint))));
          float imageArea = abs(determinant(mat2(dFdx(imagePoint),dFdy(imagePoint))));
          concentration = .24*(surfaceArea-imageArea)/max(surfaceArea+imageArea,.000000000001);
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
        vec2 slope = vec2(ripple.y/aspect,-.53*ripple.z);
        vec2 waveLens = 2.6 * slope;
        waveLens /= 1. + length(waveLens)/.024;
        float pointerPass = (hasCurrent || hasRipples) ? 1.-scrollBlend : 0.;
        vec2 waveUv = mix(waveLens/metric,2.*ripple.yz,scrollBlend);
        waveUv = mix(waveUv,rayShift/metric,1.-scrollBlend);
        vec2 lens = q-sheet - (1.-scrollBlend)*(1.-perimeter)*ripple.x*vec2(.4,.64);
        vec2 drag = dragOffset * metric;
        // Carry the rim with the current and pull the image through its interior.
        vec2 flowUv = .5 + panel + (.65*lens - drag*perimeter)/metric + waveUv;
        if (hasCurrent && scrollBlend < 1.) {
          flowUv += pigmentTravel(panel,dragOffset,metric)*(1.-perimeter)*(1.-scrollBlend);
        }
        flowUv = (1.-parcelShare)*flowUv + parcelUv;
        flowUv -= normal * rim * rimLens / metric;
        vec2 reflected = 1. - abs(mod(flowUv, 2.) - 1.);
        vec3 color = texture2D(art, cropAnchor + (reflected-cropAnchor)*crop).rgb;
        float light = pow(max(dot(normal, normalize(vec2(-.52,.85))),0.), 3.);
        float glint = .5 + .5 * sin(8.*panel.x - 6.*panel.y - clock + phase);
        light += .21 * glint * glint * (1. - flow);
        color *= 1. - .17 * rim;
        color += vec3(.83,.93,1.) * (rim*(.055 + light*.64) + scrollBlend*min(.09,length(ripple.yz)*2.2));
        // Grazing light turns toward the crest and away on the trailing face.
        float crest = clamp(2.1*dot(slope,vec2(-.65,.76)),-.025,.045);
        float scrollLight = clamp(dot(3.8*ripple.yz,vec2(-.65,.76)),-.14,.14);
        float rippleLight = (1.-pointerPass)*mix(crest,scrollLight,scrollBlend);
        vec3 reflection = mix(vec3(.16,.20,.21)+.20*color,vec3(.80,.92,1.),scrollBlend);
        color = color*(1. + min(0.,rippleLight)) + max(0.,rippleLight)*reflection;
        color *= 1. + concentration*(1.-scrollBlend)*(1.-parcelShare);
        // The lip and spherical bead turn the same incident light as the
        // traveling wave. Still water retains a faint image of the diffuser.
        vec2 facing = wave.xy*(1.-parcelShare) - .35*rim*vec2(normal.x,-normal.y);
        vec3 wetNormal = normalize(vec3(-facing,1.));
        vec3 flatRay = vec3(incident.xy,-incident.z);
        vec2 studioPoint = (gl_FragCoord.xy-.5*viewportSize)/viewportSize.y;
        float f = waterFresnel(dot(-incident,wetNormal));
        float flatF = waterFresnel(-incident.z);
        vec2 sources = f*studioLights(studioPoint,reflect(incident,wetNormal))
                     - flatF*studioLights(studioPoint,flatRay)*vec2(.84,1.);
        sources.x *= 1.10;
        vec3 reflectedLight = vec3(3.9,4.0,4.02)*sources.x
                            + vec3(.64,.60,.54)*sources.y + vec3(.16)*(f-flatF);
        // Filmic headroom in the whites; a reflected dark wall cannot remove
        // more light than the original project texture supplies.
        vec3 lift = max(reflectedLight,0.);
        color += lift/(1.+2.8*lift)*max(1.-color,0.)
               + min(reflectedLight,0.)*color/(color+.09);
        gl_FragColor = vec4(color,coverage);
        #include <colorspace_fragment>
        vec2 film = (1.-parcelShare)*sheetPanel + parcelUv - .5*parcelShare;
        float luminance = dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
        float exposure = smoothstep(0.,.10,min(luminance,1.-luminance));
        gl_FragColor.rgb += surfaceGrain(film*metric)*(.005+.019*exposure);
      }
    `,
  });
}
