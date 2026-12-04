// A swept pen deposits direction and wetness in a low-resolution field. The
// glyphs only lose pigment where that wetness exceeds their local ink density.
class InkField {
  readonly columns: number;
  readonly rows: number;
  readonly spacing: number;
  values: Float32Array;
  private scratch: Float32Array;

  constructor(width: number, height: number, fontSize: number) {
    this.spacing = Math.max(2.4, fontSize / 19);
    this.columns = Math.ceil(width / this.spacing) + 2;
    this.rows = Math.ceil(height / this.spacing) + 2;
    this.values = new Float32Array(this.columns * this.rows * 3);
    this.scratch = new Float32Array(this.values.length);
  }

  brush(x: number, y: number, dx: number, dy: number, elapsedMs: number, fontSize: number) {
    const length = Math.hypot(dx, dy);
    if (length < 0.15) return false;

    const speed = length / Math.max(2, Math.min(60, elapsedMs));
    const force = speed / (speed + 0.62);
    const radius = Math.min(22, Math.max(5, fontSize * (0.105 + 0.215 * force)));
    const padding = 1.5 * radius;
    const firstColumn = Math.max(1, Math.floor((Math.min(x, x + dx) - padding) / this.spacing));
    const lastColumn = Math.min(this.columns - 2, Math.ceil((Math.max(x, x + dx) + padding) / this.spacing));
    const firstRow = Math.max(1, Math.floor((Math.min(y, y + dy) - padding) / this.spacing));
    const lastRow = Math.min(this.rows - 2, Math.ceil((Math.max(y, y + dy) + padding) / this.spacing));
    if (firstColumn > lastColumn || firstRow > lastRow) return false;

    const forwardX = dx / length;
    const forwardY = dy / length;
    const pickup = 1 - Math.exp(-length / (0.38 * radius));
    const pull = radius * (0.56 + 0.74 * force);
    const wetness = 0.62 + 0.38 * force;
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const localX = column * this.spacing - x;
        const localY = row * this.spacing - y;
        const along = localX * forwardX + localY * forwardY;
        const beyondTip = (along - Math.max(0, Math.min(length, along))) / radius;
        const across = (-localX * forwardY + localY * forwardX) / radius;
        const distanceSquared = across * across + beyondTip * beyondTip;
        if (distanceSquared > 2.25) continue;

        const influence = Math.exp(-1.85 * distanceSquared) * pickup;
        const spread = radius * Math.tanh(3 * across) * 0.44;
        const cell = 3 * (row * this.columns + column);
        this.values[cell] += influence * (forwardX * pull - forwardY * spread - this.values[cell]);
        this.values[cell + 1] += influence * (forwardY * pull + forwardX * spread - this.values[cell + 1]);
        this.values[cell + 2] += influence * (wetness - this.values[cell + 2]);
      }
    }
    return true;
  }

  advance(seconds: number) {
    const current = this.values;
    const next = this.scratch;
    const stride = this.columns * 3;
    const diffusion = 0.15 * (1 - Math.exp(-40 * seconds));
    const settle = Math.exp(-7.9 * seconds);
    let peakWetness = 0;
    for (let row = 1; row < this.rows - 1; row++) {
      for (let index = row * stride + 3; index < (row + 1) * stride - 3; index++) {
        const neighbors = 0.25 * (current[index - 3] + current[index + 3] + current[index - stride] + current[index + stride]);
        next[index] = settle * (current[index] + diffusion * (neighbors - current[index]));
      }
      for (let cell = row * stride + 5; cell < (row + 1) * stride - 3; cell += 3) {
        peakWetness = Math.max(peakWetness, next[cell]);
      }
    }
    this.values = next;
    this.scratch = current;
    if (peakWetness > 0.013) return true;
    this.values.fill(0);
    this.scratch.fill(0);
    return false;
  }
}

// Keep the browser's line breaks, including the space taken up by the caret.
// Draw whole shaped runs so the raster has the same kerning as the DOM text.
function drawRun(context: CanvasRenderingContext2D, node: Text, bounds: DOMRect, padding: number) {
  const style = getComputedStyle(node.parentElement!);
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  context.fillStyle = style.color;
  const metrics = context.measureText("Hg");
  const range = document.createRange();
  let line = "";
  let lineTop = -Infinity;
  let lineLeft = 0;
  let baseline = 0;
  let offset = 0;
  for (const character of node.data) {
    range.setStart(node, offset);
    offset += character.length;
    range.setEnd(node, offset);
    const rect = range.getBoundingClientRect();
    if (!rect.width) continue;
    if (Math.abs(rect.top - lineTop) > 1) {
      if (line) context.fillText(line, lineLeft, baseline);
      line = "";
      lineTop = rect.top;
      lineLeft = rect.left - bounds.left + padding;
      baseline = lineTop - bounds.top + padding + 0.5 * (rect.height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent);
    }
    line += character;
  }
  if (line) context.fillText(line, lineLeft, baseline);
}

function seededNoise(seed: number) {
  let bits = Math.imul(seed ^ 0x7f4a7c15, 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return (bits >>> 0) / 4294967296;
}

// This coarser, continuous grain makes the torn edge break in little clumps.
// Both it and the fine grain belong to the dry paper and stay put over time.
function paperGrain(x: number, y: number) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const u = x - left;
  const v = y - top;
  const corner = left + top * 5813;
  const above = seededNoise(corner) * (1 - u) + seededNoise(corner + 1) * u;
  const below = seededNoise(corner + 5813) * (1 - u) + seededNoise(corner + 5814) * u;
  return above * (1 - v) + below * v;
}

function makePigments(mask: ImageData, field: InkField, scale: number, fontSize: number) {
  let count = 0;
  for (let alpha = 3; alpha < mask.data.length; alpha += 4) {
    if (mask.data[alpha]) count++;
  }
  const pixels = new Uint32Array(count);
  const cells = new Uint32Array(count);
  const weights = new Float32Array(count * 2);
  const thresholds = new Float32Array(count);
  const grains = new Float32Array(count);
  const fiberSize = Math.max(3, fontSize * 0.085) * scale;
  let particle = 0;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      const pixel = y * mask.width + x;
      const alpha = 4 * pixel + 3;
      if (!mask.data[alpha]) continue;
      const gridX = x / (scale * field.spacing);
      const gridY = y / (scale * field.spacing);
      const column = Math.floor(gridX);
      const row = Math.floor(gridY);
      pixels[particle] = pixel;
      cells[particle] = 3 * (row * field.columns + column);
      weights[2 * particle] = gridX - column;
      weights[2 * particle + 1] = gridY - row;
      const fine = seededNoise(pixel);
      const fiber = paperGrain(x / fiberSize, y / fiberSize);
      const grain = seededNoise(pixel ^ 0x7ac1397);
      // The most mobile grains are the last few to settle back into a stroke.
      thresholds[particle] = fine < 0.14
        ? 0.02 + 0.085 * fiber + 0.045 * grain
        : 0.15 + 0.34 * fiber + 0.24 * fine;
      grains[particle] = grain;
      if (fine < 0.1) mask.data[alpha] *= 0.74 + 0.24 * fiber;
      particle++;
    }
  }
  return { pixels, cells, weights, thresholds, grains };
}

function makeFilm(canvas: HTMLCanvasElement, label: HTMLElement, link: HTMLElement, context: CanvasRenderingContext2D) {
  const bounds = link.getBoundingClientRect();
  const style = getComputedStyle(label);
  const fontSize = parseFloat(style.fontSize);
  if (!bounds.width || !bounds.height || !label.textContent) return;

  const padding = Math.ceil(Math.min(58, Math.max(28, fontSize * 0.85)));
  const cssWidth = bounds.width + 2 * padding;
  const cssHeight = bounds.height + 2 * padding;
  const scale = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(570_000 / (cssWidth * cssHeight)));
  if (scale < 1) return;
  const width = Math.ceil(cssWidth * scale);
  const height = Math.ceil(cssHeight * scale);
  canvas.width = width;
  canvas.height = height;
  Object.assign(canvas.style, {
    left: `${-padding}px`, top: `${-padding}px`,
    width: `${width / scale}px`, height: `${height / scale}px`,
  });
  context.setTransform(scale, 0, 0, scale, 0, 0);
  const runs = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  for (let node = runs.nextNode(); node; node = runs.nextNode()) {
    drawRun(context, node as Text, bounds, padding);
  }
  const dry = context.getImageData(0, 0, width, height);
  const field = new InkField(width / scale, height / scale, fontSize);
  const { pixels, cells, weights, thresholds, grains } = makePigments(dry, field, scale, fontSize);
  if (!pixels.length) return;

  const frame = context.createImageData(width, height);
  const erodedPixels = new Uint32Array(pixels.length);
  const travelingPixels = new Uint32Array(4 * pixels.length);
  const travelingDensity = new Float32Array(4 * pixels.length);
  let erodedCount = 0;
  let travelingCount = 0;
  context.fillStyle = style.color;
  context.fillRect(0, 0, 1, 1);
  const ink = context.getImageData(0, 0, 1, 1).data;
  for (let index = 0; index < frame.data.length; index += 4) {
    frame.data[index] = ink[0];
    frame.data[index + 1] = ink[1];
    frame.data[index + 2] = ink[2];
    frame.data[index + 3] = dry.data[index + 3];
  }
  context.putImageData(dry, 0, 0);
  const rowStride = field.columns * 3;

  function paint() {
    const values = field.values;
    for (let index = 0; index < erodedCount; index++) {
      const alpha = 4 * erodedPixels[index] + 3;
      frame.data[alpha] = dry.data[alpha];
    }
    for (let index = 0; index < travelingCount; index++) {
      const alpha = 4 * travelingPixels[index] + 3;
      frame.data[alpha] = dry.data[alpha];
    }
    erodedCount = 0;
    travelingCount = 0;
    for (let particle = 0; particle < pixels.length; particle++) {
      const pixel = pixels[particle];
      const cell = cells[particle];
      const u = weights[2 * particle];
      const v = weights[2 * particle + 1];
      const upperLeft = (1 - u) * (1 - v);
      const upperRight = u * (1 - v);
      const lowerLeft = (1 - u) * v;
      const lowerRight = u * v;
      const wetness = upperLeft * values[cell + 2] + upperRight * values[cell + 5]
        + lowerLeft * values[cell + rowStride + 2] + lowerRight * values[cell + rowStride + 5];
      const density = dry.data[4 * pixel + 3];
      const grain = grains[particle];
      // The wake opens down to bare paper. Surviving fibers at the threshold
      // stay sharp. Only a small portion of loosened grains drifts downstream.
      const softness = Math.min(0.045, 0.22 * thresholds[particle]);
      if (wetness <= thresholds[particle] - softness) continue;
      const erosion = Math.min(1, (wetness - thresholds[particle] + softness) / (2 * softness));
      frame.data[4 * pixel + 3] = density * (1 - erosion);
      erodedPixels[erodedCount++] = pixel;
      if (grain > 0.135) continue;

      const flowX = upperLeft * values[cell] + upperRight * values[cell + 3]
        + lowerLeft * values[cell + rowStride] + lowerRight * values[cell + rowStride + 3];
      const flowY = upperLeft * values[cell + 1] + upperRight * values[cell + 4]
        + lowerLeft * values[cell + rowStride + 1] + lowerRight * values[cell + rowStride + 4];
      const travel = 0.62 + 6 * grain;
      const across = (thresholds[particle] - 0.43) * 1.6;
      const x = pixel % width + scale * (travel * flowX - across * flowY);
      const y = Math.floor(pixel / width) + scale * (travel * flowY + across * flowX);
      const left = Math.floor(x);
      const top = Math.floor(y);
      if (left < 0 || top < 0 || left >= width - 1 || top >= height - 1) continue;
      const fractionX = x - left;
      const fractionY = y - top;
      const target = top * width + left;
      const amount = density * erosion * (0.55 + 0.35 * grain);
      travelingPixels[travelingCount] = target;
      travelingDensity[travelingCount++] = (1 - fractionX) * (1 - fractionY) * amount;
      travelingPixels[travelingCount] = target + 1;
      travelingDensity[travelingCount++] = fractionX * (1 - fractionY) * amount;
      travelingPixels[travelingCount] = target + width;
      travelingDensity[travelingCount++] = (1 - fractionX) * fractionY * amount;
      travelingPixels[travelingCount] = target + width + 1;
      travelingDensity[travelingCount++] = fractionX * fractionY * amount;
    }
    for (let index = 0; index < travelingCount; index++) {
      frame.data[4 * travelingPixels[index] + 3] += travelingDensity[index];
    }
    context.putImageData(frame, 0, 0);
  }
  return { field, fontSize, paint, restore: () => context.putImageData(dry, 0, 0) };
}

export function attachTitleInk(canvas: HTMLCanvasElement, label: HTMLElement) {
  const link = label.closest("a");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!link || !context || !("letterSpacing" in context)
    || !Number.isFinite(context.measureText("Hg").fontBoundingBoxAscent)) return;

  const makeCurrentFilm = () => makeFilm(canvas, label, link, context);
  const enabled = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)");
  let film: ReturnType<typeof makeFilm>;
  let frame = 0;
  let rebuildTimer = 0;
  let previousFrame = 0;
  let disposed = false;
  let pointer: { id: number; x: number; y: number; time: number } | undefined;

  function layout() {
    cancelAnimationFrame(frame);
    clearTimeout(rebuildTimer);
    frame = 0;
    previousFrame = 0;
    film = undefined;
    pointer = undefined;
    delete label.dataset.inkReady;
    if (disposed || !enabled.matches) return;
    // Keep the native glyphs live during typing. Rasterize once their layout
    // settles after a keystroke, wrap change or font load.
    rebuildTimer = window.setTimeout(() => {
      film = makeCurrentFilm();
      if (film) label.dataset.inkReady = "true";
    }, 55);
  }

  function draw(now: number) {
    frame = 0;
    if (!film) return;
    const seconds = previousFrame ? Math.min(0.05, (now - previousFrame) / 1000) : 1 / 60;
    previousFrame = now;
    film.paint();
    if (film.field.advance(seconds)) {
      frame = requestAnimationFrame(draw);
    } else {
      previousFrame = 0;
      film.restore();
    }
  }

  function move(event: PointerEvent) {
    if (!film || event.pointerType === "touch") return;
    const activeFilm = film;
    const bounds = canvas.getBoundingClientRect();
    function sample(point: PointerEvent) {
      const from = pointer;
      pointer = { id: point.pointerId, x: point.clientX, y: point.clientY, time: point.timeStamp };
      if (!from || from.id !== point.pointerId) return;
      const dx = point.clientX - from.x;
      const dy = point.clientY - from.y;
      if (activeFilm.field.brush(from.x - bounds.left, from.y - bounds.top, dx, dy, point.timeStamp - from.time, activeFilm.fontSize) && !frame) {
        frame = requestAnimationFrame(draw);
      }
    }
    for (const point of event.getCoalescedEvents?.() ?? []) sample(point);
    sample(event);
  }

  function leave(event: PointerEvent) {
    if (!event.relatedTarget) pointer = undefined;
  }
  function visibility() {
    if (document.hidden) pointer = undefined;
    else layout();
  }
  const resize = new ResizeObserver(layout);
  resize.observe(link);
  document.fonts.addEventListener("loadingdone", layout);
  enabled.addEventListener("change", layout);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("pointerout", leave, { passive: true });
  layout();

  return {
    layout,
    dispose() {
      disposed = true;
      clearTimeout(rebuildTimer);
      cancelAnimationFrame(frame);
      resize.disconnect();
      document.fonts.removeEventListener("loadingdone", layout);
      enabled.removeEventListener("change", layout);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerout", leave);
      delete label.dataset.inkReady;
    },
  };
}
