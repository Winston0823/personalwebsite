import {
  BufferAttribute, DataTexture, DataUtils, DynamicDrawUsage, FloatType, HalfFloatType, LinearFilter, Mesh,
  OrthographicCamera, PlaneGeometry, RedFormat, RGBAFormat, Scene, SRGBColorSpace, Texture, WebGLRenderer,
} from "three";
import { makeCapillarySurface } from "./gallery-capillary";
import { makeLiquidMaterial } from "./gallery-liquid-material";
import { galleryCovers } from "./gallery-covers";
import { makeWater } from "./gallery-water";
import { GalleryDroplets } from "./gallery-droplets";
import { makeGalleryLigaments } from "./gallery-ligament";
import { makeGalleryRim } from "./gallery-rim";
import { makeGallerySand } from "./gallery-sand";

const columns = 65, rows = 41;
function projectSeed(key: string) {
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function makeRippleMap(aspect: number, floatLinear: boolean) {
  const waves = makeCapillarySurface(aspect);
  const halfPixels = floatLinear ? null : new Uint16Array(waves.field.length);
  const texture = new DataTexture(halfPixels ?? waves.field, waves.width, waves.height,
    RedFormat, halfPixels ? HalfFloatType : FloatType);
  texture.minFilter = texture.magFilter = LinearFilter;
  function advance(dt: number) {
    if (!waves.advance(dt)) return false;
    if (halfPixels) {
      for (let i = 0; i < halfPixels.length; i++) halfPixels[i] = DataUtils.toHalfFloat(waves.field[i]);
    }
    texture.needsUpdate = true;
    return true;
  }
  return { aspect, waves, texture, advance };
}

// The canvas extends beyond each link so a detached bead can remain visible.
export function mountGallerySurface(art: HTMLElement, canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setClearColor(0, 0);
  renderer.autoClear = false;
  const floatLinear = renderer.extensions.has("OES_texture_float_linear");
  const scene = new Scene();
  const sand = makeGallerySand(getComputedStyle(art).getPropertyValue("--studio-accent-bright").trim());
  const stage = canvas.parentElement!;
  const camera = new OrthographicCamera(0, 1, 1, 0, .1, 2000);
  camera.position.z = 1000;
  let disposed = false;
  let height = 0, panelWidth = 0, panelHeight = 0, panelStep = 0, panelDrift = 0;
  let clipTop = 0, clipBottom = 0;
  let originX = 0, originY = 0, position = 0, flex = 0;
  let idleTime = 0, tipPosition = NaN, trailingPosition = NaN;
  let landing = 0;
  let lastContact: { index: number; x: number; y: number; exiting: boolean; time: number } | undefined;

  const panels = Array.from(art.querySelectorAll<HTMLAnchorElement>(".gallery-panel"));
  const surfaces = panels.map(panel => {
    const key = panel.pathname;
    const cover = galleryCovers[panel.dataset.projectId ?? ""];
    const seed = projectSeed(key);
    const water = makeWater(seed, columns, rows);
    const beads = new GalleryDroplets(key);
    const ligaments = makeGalleryLigaments();
    function absorb(x: number, y: number, dirX: number, dirY: number, power: number) {
      water.absorb(x, y, dirX, dirY, power, panelWidth / panelHeight);
    }
    const geometry = new PlaneGeometry(1.9, 2.2, columns - 1, rows - 1);
    const field = new BufferAttribute(new Float32Array(columns * rows * 3), 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute("water", field);
    const pixels = new Uint16Array(columns * rows * 4);
    const currentMap = new DataTexture(pixels, columns, rows, RGBAFormat, HalfFloatType);
    currentMap.minFilter = currentMap.magFilter = LinearFilter;
    currentMap.needsUpdate = true;
    const material = makeLiquidMaterial(seed, beads.balls);
    if (cover) material.uniforms.cropAnchor.value.set(cover.position[0], 1 - cover.position[1]);
    material.uniforms.currentMap.value = currentMap;
    material.uniforms.ligamentNodes.value = ligaments.nodes;
    material.uniforms.ligamentSources.value = ligaments.sources;
    const rim = makeGalleryRim(material.uniforms.phase.value, columns, rows, water);
    const mesh = new Mesh(geometry, material);
    scene.add(mesh);
    return { panel, cover, image: panel.querySelector("img")!, water, beads, ligaments, absorb, rim, field, pixels, currentMap, material,
      mesh, geometry, seed, flow: 0, waterActive: false, ripples: null as ReturnType<typeof makeRippleMap> | null,
      texture: null as Texture<HTMLImageElement> | null };
  });

  function renderIdle(dt: number) {
    idleTime += dt;
    for (const { material, rim } of surfaces) {
      material.uniforms.idleTime.value = idleTime;
      rim.setFrame(panelWidth / panelHeight, idleTime);
    }
    sand.advance(idleTime, dt);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.render(sand.scene, camera);
    if (clipTop || clipBottom) {
      renderer.setScissor(0, clipBottom, sand.size.x, Math.max(0, height - clipTop - clipBottom));
      renderer.setScissorTest(true);
    }
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  }

  function draw(next: number, bend: number, dt = 0, scrollTarget = next) {
    const speed = dt > 0 ? (next - position) / dt : 0;
    // Choose the destination as soon as movement starts. Adjacent panels get
    // different patterns and each project changes roles on the next step.
    if (Math.abs(speed) > .001) {
      landing = speed > 0 ? Math.ceil(next - .003) : Math.floor(next + .003);
      landing = Math.max(0, Math.min(panels.length - 1, landing));
    }
    if (!Number.isFinite(tipPosition) || Math.abs(next - position) > 1.1) {
      tipPosition = trailingPosition = next;
    }
    // The tip responds to the scroll directly. The body follows the eased
    // gallery position, and the back of the sheet retains its own momentum.
    const direction = Math.sign(speed);
    const departure = landing - direction;
    const fraction = Math.max(0, Math.min(1, (scrollTarget - departure) * direction));
    const tipTarget = direction ? landing - direction * (1 - fraction) ** 6 : next;
    tipPosition += (tipTarget - tipPosition) * (1 - Math.exp(-24 * dt));
    trailingPosition += (next - trailingPosition) * (1 - Math.exp(-6 * dt));
    const front = Math.max(-.8, Math.min(.8, tipPosition - next));
    const tail = Math.max(-.44, Math.min(.44, trailingPosition - next));
    position = next;
    flex = bend;
    let moving = Math.abs(front) + Math.abs(tail) > .0004;
    for (const [i, surface] of surfaces.entries()) {
      const { mesh, material, water, beads, seed, field } = surface;
      const offset = i - position;
      mesh.visible = !!surface.texture && Math.abs(offset) < 2;
      const aspect = panelWidth / panelHeight;
      const proximity = Math.max(.1, 1 - Math.abs(offset) * .48);
      if (!mesh.visible && !surface.waterActive && !surface.ligaments.active && !surface.ripples?.waves.active) continue;
      const hasRipples = surface.ripples?.waves.active && surface.ripples.advance(dt);
      material.uniforms.hasRipples.value = !!hasRipples;
      water.advance(mesh.visible ? bend * proximity : 0, dt);
      if (surface.ligaments.active) {
        surface.rim.setFrame(aspect, idleTime + dt);
        surface.ligaments.advance(dt, aspect, surface.rim.distance, surface.absorb);
      }
      material.uniforms.hasLigament.value = surface.ligaments.active;
      const hasCurrent = water.hasCurrent;
      material.uniforms.hasCurrent.value = hasCurrent;
      if (water.active || surface.waterActive) {
        const heights = water.height;
        for (let n = 0; n < field.count; n++) {
          const col = n % columns, row = Math.floor(n / columns);
          const dx = heights[col < columns - 1 ? n + 1 : n] - heights[col > 0 ? n - 1 : n];
          const dy = heights[row < rows - 1 ? n + columns : n] - heights[row > 0 ? n - columns : n];
          // Keep the optical slope independent of the finer simulation grid.
          field.setXYZ(n, heights[n], dx * (columns - 1) / 48, dy * (rows - 1) / 28);
          if (hasCurrent) {
            surface.pixels[4 * n] = DataUtils.toHalfFloat(water.displacement[2 * n]);
            surface.pixels[4 * n + 1] = DataUtils.toHalfFloat(water.displacement[2 * n + 1]);
            surface.pixels[4 * n + 2] = DataUtils.toHalfFloat(heights[n]);
          }
        }
        field.needsUpdate = true;
        if (hasCurrent) surface.currentMap.needsUpdate = true;
      }
      surface.waterActive = water.active;
      moving ||= water.active || surface.ligaments.active || !!hasRipples;
      if (!mesh.visible) continue;
      const droplets = beads.update(dt, speed * proximity, aspect);
      const target = Math.min(1, Math.abs(bend) * 2.25 * proximity);
      const response = target > surface.flow ? 14 : 4 + seed % 3;
      surface.flow += (target - surface.flow) * (1 - Math.exp(-dt * response));
      if (target < .001 && surface.flow < .001) surface.flow = 0;
      moving ||= droplets || surface.flow > .001;

      mesh.position.set(originX + offset * panelDrift,
        height - originY - offset * panelStep, 0);
      mesh.scale.set(panelWidth, panelHeight, 1);
      material.uniforms.stride.value.set(-panelDrift / panelWidth, panelStep / panelHeight);
      material.uniforms.front.value = front;
      material.uniforms.tail.value = tail;
      material.uniforms.flow.value = surface.flow;
      material.uniforms.travel.value = offset * 2.7;
      const pattern = (i + landing) % 3;
      const weights = material.uniforms.motionMix.value;
      const blend = 1 - Math.exp(-28 * dt);
      weights.x += (Number(pattern === 0) - weights.x) * blend;
      weights.y += (Number(pattern === 1) - weights.y) * blend;
      weights.z += (Number(pattern === 2) - weights.z) * blend;
    }
    renderIdle(dt);
    return moving;
  }

  function resize() {
    height = art.clientHeight;
    const panel = panels[0];
    panelWidth = Math.max(1, panel.offsetWidth);
    panelHeight = Math.max(1, panel.offsetHeight);
    originX = panel.offsetLeft;
    originY = panel.offsetTop;
    sand.size.set(Math.max(1, art.clientWidth), Math.max(1, height));
    const style = getComputedStyle(art);
    panelDrift = window.innerWidth * parseFloat(style.getPropertyValue("--panel-drift")) / 100;
    const nextPanelEdge = parseFloat(style.getPropertyValue("--next-panel-edge")) / 100;
    panelStep = Math.max(panelHeight + height * .06, nextPanelEdge * height - originY + panelHeight / 2);
    sand.clearArea.set(
      parseFloat(style.getPropertyValue("--sand-clear-x")) / 100,
      parseFloat(style.getPropertyValue("--sand-clear-y")) / 100,
      parseFloat(style.getPropertyValue("--sand-clear-width")) / 100,
      parseFloat(style.getPropertyValue("--sand-clear-height")) / 100,
    );
    clipTop = parseFloat(style.getPropertyValue("--clip-top")) || 0;
    clipBottom = Math.round(height * (parseFloat(style.getPropertyValue("--clip-bottom")) || 0) / 100);
    renderer.setSize(art.clientWidth, height, false);
    camera.right = art.clientWidth;
    camera.top = height;
    camera.updateProjectionMatrix();
    const aspect = panelWidth / panelHeight;
    for (const surface of surfaces) {
      const { material, texture } = surface;
      material.uniforms.viewportSize.value.set(canvas.width, canvas.height);
      if (surface.ripples && Math.abs(surface.ripples.aspect - aspect) > .001) {
        surface.ripples.texture.dispose();
        surface.ripples = null;
        material.uniforms.rippleMap.value = null;
        material.uniforms.hasRipples.value = false;
      }
      material.uniforms.aspect.value = aspect;
      if (!texture) continue;
      const image = texture.image;
      const ratio = aspect / (image.naturalWidth / image.naturalHeight);
      material.uniforms.crop.value.set(Math.min(1, ratio), Math.min(1, 1 / ratio)).divideScalar(surface.cover?.zoom ?? 1);
    }
    draw(position, flex);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(art);
  resize();
  stage.dataset.sand = "ready";
  for (const surface of surfaces) {
    // Three sizes the mip chain from image.width. Keep gallery CSS sizing
    // off the texture source so even a small cover gets valid mip levels.
    const artwork = new Image();
    artwork.src = surface.image.currentSrc || surface.image.src;
    artwork.decode().then(() => {
      if (disposed || renderer.getContext().isContextLost()) return;
      const texture = new Texture(artwork);
      texture.colorSpace = SRGBColorSpace;
      texture.needsUpdate = true;
      surface.texture = texture;
      surface.material.uniforms.art.value = texture;
      resize();
      surface.panel.dataset.surface = "ready";
    }).catch(() => { /* Keep the HTML image if decoding fails. */ });
  }
  function stirAt(startX: number, startY: number, endX: number, endY: number, elapsedMs: number) {
    const rect = art.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    sand.stroke(
      (startX - rect.left) / rect.width, (rect.bottom - startY) / rect.height,
      (endX - rect.left) / rect.width, (rect.bottom - endY) / rect.height, elapsedMs,
    );
    const index = Math.round(position);
    const offset = index - position;
    const surface = surfaces[index];
    if (!surface?.mesh.visible || Math.abs(offset) > .025 || Math.abs(flex) > .08) return false;
    const cx = rect.left + originX + offset * panelDrift;
    const cy = rect.top + originY + offset * panelStep;
    const aspect = panelWidth / panelHeight;
    const x = (startX - cx) / panelWidth, y = (cy - startY) / panelHeight;
    const dx = (endX - startX) / panelWidth, dy = (startY - endY) / panelHeight;
    const distance = Math.hypot(dx * aspect, dy);
    if (!distance) return false;
    const speed = Math.min(7, 1000 * distance / Math.max(3, Math.min(80, elapsedMs)));
    const brushedBead = surface.ligaments.active && surface.ligaments.stir(x, y, x + dx, y + dy, speed, aspect);
    if (Math.min(x, x + dx) > .75 || Math.max(x, x + dx) < -.75 ||
        Math.min(y, y + dy) > .75 || Math.max(y, y + dy) < -.75) return brushedBead;
    const dirX = dx * aspect / distance, dirY = dy / distance;
    const { startInside, hits } = surface.rim.trace(x, y, dx, dy);
    if (!startInside && !hits.length) return brushedBead;

    let inside = startInside, from = 0;
    const now = performance.now();
    function stir(to: number) {
      if (inside && to > from) {
        const x0 = x + dx * from, y0 = y + dy * from, x1 = x + dx * to, y1 = y + dy * to;
        surface.water.stroke(x0, y0, x1, y1, speed, aspect);
        if (!surface.ripples) {
          surface.ripples = makeRippleMap(aspect, floatLinear);
          surface.material.uniforms.rippleMap.value = surface.ripples.texture;
        }
        surface.ripples.waves.stroke(x0, y0, x1, y1, speed);
      }
      from = to;
    }
    for (const hit of hits) {
      stir(hit.t);
      const incidence = dirX * hit.nx + dirY * hit.ny;
      const contactSpeed = speed * (.35 + .65 * Math.abs(incidence));
      const halfStrengthSpeed = 1.2 - .46 * Math.max(0, incidence);
      const strength = contactSpeed ** 2 / (contactSpeed ** 2 + halfStrengthSpeed ** 2);
      const hx = x + dx * hit.t, hy = y + dy * hit.t;
      // A moving bow can briefly overtake the pointer. Do not kick the same
      // patch twice as the cursor catches up, but allow immediate reversals.
      if (!lastContact || lastContact.index !== index || lastContact.exiting !== inside ||
          now - lastContact.time > 180 || Math.hypot((hx - lastContact.x) * aspect, hy - lastContact.y) > .38) {
        if (inside && incidence > 0) {
          surface.ligaments.release(hx, hy, dirX, dirY, hit.nx, hit.ny, speed * incidence, aspect, surface.rim.materialAt);
        }
        surface.water.cross(hx, hy, dirX, dirY, hit.nx, hit.ny, strength, aspect);
        lastContact = { index, x: hx, y: hy, exiting: inside, time: now };
      }
      inside = !inside;
    }
    stir(1);
    return true;
  }
  return { draw, renderIdle, stirAt, get sandActive() { return sand.active; }, resetPointer: sand.resetPointer, dispose() {
    disposed = true;
    delete stage.dataset.sand;
    sand.dispose();
    observer.disconnect();
    for (const surface of surfaces) {
      delete surface.panel.dataset.surface;
      surface.geometry.dispose();
      surface.texture?.dispose();
      surface.currentMap.dispose();
      surface.ripples?.texture.dispose();
      surface.material.dispose();
    }
    renderer.dispose();
  } };
}
