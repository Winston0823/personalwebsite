const PLANE_WIDTH = 1.9, PLANE_HEIGHT = 2.2;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

// Eulerian velocity is measured in panel heights per second; row zero is the
// top of the grid. The transported map stores x/y offsets in panel coordinates.
function makeCursorFlow(columns: number, rows: number, verticalVelocity: Float32Array) {
  const size = columns * rows;
  const flow = new Float32Array(size * 2), transported = new Float32Array(size * 2);
  // Momentum under the brush takes a short time to entrain the surrounding
  // sheet. Store its two horizontal components and the bow's vertical impulse.
  const pickup = new Float32Array(size * 3);
  const displacement = new Float32Array(size * 2), mapBeforeStep = new Float32Array(size * 2);
  let pressure = new Float32Array(size), previousPressure = new Float32Array(size);
  const divergence = new Float32Array(size);
  const left = new Int32Array(size), right = new Int32Array(size);
  const up = new Int32Array(size), down = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    left[i] = i % columns > 0 ? i - 1 : i;
    right[i] = i % columns < columns - 1 ? i + 1 : i;
    up[i] = i >= columns ? i - columns : i;
    down[i] = i < size - columns ? i + columns : i;
  }
  let flowing = false, freshInput = false, aspect = 1;

  // Deposit a swept momentum dipole. Its central jet carries fluid along the
  // stroke; the shoulders entrain nearby fluid and recirculate it in the wake.
  function push(x0: number, y0: number, x1: number, y1: number, dirX: number, dirY: number,
    speed: number, transfer: number, breadth: number, panelAspect: number, entryPressure = 0, bow = 0) {
    aspect = panelAspect;
    const cellX = PLANE_WIDTH * aspect / (columns - 1), cellY = PLANE_HEIGHT / (rows - 1);
    const dx = (x1 - x0) * aspect, dy = y1 - y0;
    const length = Math.hypot(dx, dy);
    const extent = breadth * 1.28;
    const reach = 3 * extent;
    const direct = bow > 0 ? .16 : .42;
    const startCol = Math.max(0, Math.floor((Math.min(x0, x1) * aspect - reach) / cellX + (columns - 1) / 2));
    const endCol = Math.min(columns - 1, Math.ceil((Math.max(x0, x1) * aspect + reach) / cellX + (columns - 1) / 2));
    const startRow = Math.max(0, Math.floor((rows - 1) / 2 - (Math.max(y0, y1) + reach) / cellY));
    const endRow = Math.min(rows - 1, Math.ceil((rows - 1) / 2 - (Math.min(y0, y1) - reach) / cellY));
    for (let row = startRow; row <= endRow; row++) {
      const py = ((rows - 1) / 2 - row) * cellY - y0;
      for (let col = startCol; col <= endCol; col++) {
        const px = (col - (columns - 1) / 2) * cellX - x0 * aspect;
        const distance = px * dirX + py * dirY;
        const along = (distance - clamp(distance, 0, length)) / extent;
        const across = (-px * dirY + py * dirX) / breadth;
        const r2 = along * along + across * across;
        if (r2 >= 9) continue;
        const mix = transfer * Math.exp(-.5 * r2);
        const jet = speed * (1 - .77 * across * across);
        // At entry the bow pushes liquid sideways around the cursor. The jet
        // and its shoulders then travel and mix in the same velocity field.
        const circulation = speed * across * (.77 * along * breadth / extent + entryPressure);
        const i = (row * columns + col) * 2;
        const p = (row * columns + col) * 3;
        const vx = mix * (dirX * jet - dirY * circulation - flow[i] - pickup[p]);
        const vy = mix * (dirY * jet + dirX * circulation - flow[i + 1] - pickup[p + 1]);
        flow[i] += direct * vx;
        flow[i + 1] += direct * vy;
        pickup[p] += (1 - direct) * vx;
        pickup[p + 1] += (1 - direct) * vy;
        if (bow > 0) {
          // The pressure footprint moves with the actual pointer segment.
          // Adjacent segments cancel at their shared endpoint, leaving a
          // crest ahead and relaxing the patch the pointer has just vacated.
          const from = distance / extent, to = (distance - length) / extent;
          const acrossWeight = Math.exp(-.5 * across * across);
          pickup[p + 2] += bow * acrossWeight * (Math.exp(-.5 * to * to) - Math.exp(-.5 * from * from));
        }
        flowing = freshInput = true;
      }
    }
  }

  // Semi-Lagrangian transport: sample the quantity the fluid carried to
  // each fixed grid site. The padded outer grid lies beyond the visible rim.
  function advect(source: Float32Array, target: Float32Array, h: number, invX: number, invY: number) {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const i = (row * columns + col) * 2;
        const x = clamp(col - h * invX * flow[i], 0, columns - 1);
        const y = clamp(row + h * invY * flow[i + 1], 0, rows - 1);
        const ix = Math.min(columns - 2, Math.floor(x)), iy = Math.min(rows - 2, Math.floor(y));
        const u = x - ix, v = y - iy;
        const a = (iy * columns + ix) * 2, b = a + columns * 2;
        for (let k = 0; k < 2; k++) {
          const upper = source[a + k] + (source[a + k + 2] - source[a + k]) * u;
          const lower = source[b + k] + (source[b + k + 2] - source[b + k]) * u;
          target[i + k] = upper + (lower - upper) * v;
        }
      }
    }
  }

  function advance(dt: number) {
    if (!flowing || !(dt > 0)) return flowing;
    const invX = (columns - 1) / (PLANE_WIDTH * aspect), invY = (rows - 1) / PLANE_HEIGHT;
    const xx = invX * invX, yy = invY * invY, inverseDiagonal = .5 / (xx + yy);
    const elapsed = Math.min(dt, .075), steps = Math.ceil(elapsed * 60), h = elapsed / steps;
    const drag = Math.exp(-4.0 * h), refill = Math.exp(-3.0 * h);
    const entrainment = 1 - Math.exp(-h / .070);
    const diffusion = Math.min(.007 * h, .40 / (xx + yy));
    const mixX = diffusion * xx, mixY = diffusion * yy;
    let peak = 0;
    for (let step = 0; step < steps; step++) {
      let liftSum = 0, pending = 0;
      for (let i = 0; i < size; i++) {
        const p = 3 * i;
        const vx = pickup[p] * entrainment, vy = pickup[p + 1] * entrainment;
        const lift = pickup[p + 2] * entrainment;
        flow[2 * i] += vx;
        flow[2 * i + 1] += vy;
        verticalVelocity[i] += lift;
        liftSum += lift;
        pickup[p] -= vx;
        pickup[p + 1] -= vy;
        pickup[p + 2] -= lift;
        pending = Math.max(pending, Math.abs(pickup[p]), Math.abs(pickup[p + 1]), Math.abs(pickup[p + 2]));
      }
      advect(flow, transported, h, invX, invY);
      let divergenceSum = 0;
      for (let i = 0; i < size; i++) {
        divergence[i] = .5 * (invX * (transported[2 * right[i]] - transported[2 * left[i]])
          + invY * (transported[2 * up[i] + 1] - transported[2 * down[i] + 1]));
        divergenceSum += divergence[i];
      }
      // Project the transported velocity toward incompressibility. Fluid
      // displaced by the jet can flow around both sides of its leading tip.
      pressure.fill(0);
      for (let pass = 0; pass < 7; pass++) {
        for (let i = 0; i < size; i++) {
          previousPressure[i] = ((pressure[left[i]] + pressure[right[i]]) * xx
            + (pressure[up[i]] + pressure[down[i]]) * yy - divergence[i]) * inverseDiagonal;
        }
        const swap = pressure; pressure = previousPressure; previousPressure = swap;
      }
      const meanDivergence = divergenceSum / size;
      const meanLift = liftSum / size;
      for (let i = 0; i < size; i++) {
        flow[2 * i] = drag * (transported[2 * i] - .5 * invX * (pressure[right[i]] - pressure[left[i]]));
        flow[2 * i + 1] = drag * (transported[2 * i + 1] - .5 * invY * (pressure[up[i]] - pressure[down[i]]));
        // Convergence lifts the surface ahead of the jet. Removing the mean
        // prevents strokes near a padding boundary from changing its level.
        verticalVelocity[i] -= 1.35 * h * (divergence[i] - meanDivergence) + meanLift;
      }

      advect(displacement, mapBeforeStep, h, invX, invY);
      peak = .12 * pending;
      for (let i = 0; i < size; i++) {
        const j = 2 * i;
        // Sub-cell shear cannot be resolved by the displayed image. Diffuse
        // it locally while preserving the larger rolling wake of the jet.
        const l = 2 * left[i], r = 2 * right[i], t = 2 * up[i], b = 2 * down[i];
        const cx = mapBeforeStep[j], cy = mapBeforeStep[j + 1];
        const x = refill * (cx + mixX * (mapBeforeStep[l] + mapBeforeStep[r] - 2 * cx)
          + mixY * (mapBeforeStep[t] + mapBeforeStep[b] - 2 * cx)) + h * flow[j] / aspect;
        const y = refill * (cy + mixX * (mapBeforeStep[l + 1] + mapBeforeStep[r + 1] - 2 * cy)
          + mixY * (mapBeforeStep[t + 1] + mapBeforeStep[b + 1] - 2 * cy)) + h * flow[j + 1];
        // The stirred-up core mixes faster than the quieter wake. Dissipate
        // accumulated shear there while the fluid's momentum travels onward.
        const mixing = 1 / (1 + 180 * h * (x * x * aspect * aspect + y * y));
        displacement[j] = x * mixing;
        displacement[j + 1] = y * mixing;
        peak = Math.max(peak, Math.abs(x) * aspect, Math.abs(y), .12 * Math.abs(flow[j]), .12 * Math.abs(flow[j + 1]));
      }
    }
    if (peak < .00025 && !freshInput) {
      displacement.fill(0);
      flow.fill(0);
      pickup.fill(0);
      flowing = false;
    }
    freshInput = false;
    return flowing;
  }
  return { displacement, push, advance, get active() { return flowing; } };
}

// Height is row-major with the top edge first, matching PlaneGeometry's vertices.
export function makeWater(seed: number, columns = 49, rows = 29) {
  const height = new Float32Array(columns * rows);
  const velocity = new Float32Array(height.length);
  let state = seed | 0;
  function random() {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  }

  // A diagonal impact pushes up a crest and leaves a shallow trough behind it.
  // Precompute a different pair of collision points for each direction of travel.
  function impulseField(forward: boolean) {
    const field = new Float32Array(height.length);
    const spread = .065 + random() * .055;
    const edgeX = forward ? .98 : .02;
    const edgeY = forward ? .98 : .02;
    const sideY = .15 + .7 * random();
    const endX = .2 + .6 * random();
    function lobe(x: number, y: number) {
      return Math.exp(-(x * x + y * y) / (2 * spread * spread));
    }
    let mean = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const x = col / (columns - 1), y = row / (rows - 1);
        const i = row * columns + col;
        field[i] = lobe((x - edgeX) * 1.5, y - sideY)
          + .7 * lobe((x - endX) * 1.5, y - edgeY);
        mean += field[i];
      }
    }
    // A closed panel redistributes its liquid; an impulse adds no net volume.
    mean /= height.length;
    for (let i = 0; i < height.length; i++) field[i] -= mean;
    return field;
  }
  const forward = impulseField(true), backward = impulseField(false);
  const resolution = .5 * ((columns - 1) / 48 + (rows - 1) / 28);
  const cSquared = ((28 + random() * 9) * resolution) ** 2;
  const drag = 3.8 + random();
  // Irregular render intervals can repeatedly excite the shortest grid waves
  // when the integrator changes step size. Keep its clock independent of RAF.
  const waveStep = 1 / Math.max(120, 1.6 * Math.sqrt(cSquared));
  let waveTime = 0;
  let previousBend = 0, awake = false;
  const incomingWave = new Float32Array(height.length * 2);
  let uptakeTime = 0;

  function wave(gridX: number, gridY: number, dirX: number, dirY: number, strength: number, aspect: number) {
    if (![gridX, gridY, dirX, dirY, strength, aspect].every(Number.isFinite)
      || strength <= 0 || aspect <= 0) return;
    const cellX = 1.9 * aspect / (columns - 1), cellY = 2.2 / (rows - 1);
    const vx = dirX / cellX, vy = -dirY / cellY;
    const length = Math.hypot(vx, vy);
    if (length < .0001) return;
    const nx = vx / length, ny = vy / length;
    const cx = gridX * (columns - 1), cy = gridY * (rows - 1);
    const power = Math.min(1, strength);
    const amplitude = .051 * power;
    const width = resolution * (1.20 + .30 * power), breadth = resolution * (1.8 + .65 * power);
    const radius = Math.ceil(3.5 * breadth);
    const speed = Math.sqrt(cSquared);
    const top = Math.max(0, Math.floor(cy - radius)), bottom = Math.min(rows - 1, Math.ceil(cy + radius));
    const left = Math.max(0, Math.floor(cx - radius)), right = Math.min(columns - 1, Math.ceil(cx + radius));
    if (right < left || bottom < top) return;
    let mass = 0, momentum = 0;
    // Seed a crest and trailing trough together. Setting the initial velocity
    // to -c times the directional derivative sends the packet into the stroke.
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const x = col - cx, y = row - cy;
        const along = (x * nx + y * ny) / width;
        const across = (-x * ny + y * nx) / breadth;
        const envelope = Math.exp(-.5 * (along * along + across * across));
        const crest = amplitude * along * envelope;
        const impulse = amplitude * speed / width * (along * along - 1) * envelope;
        const i = row * columns + col;
        // Saturate only the added impact. A reversal can immediately undo it.
        const j = 2 * i;
        const dh = crest * clamp(1 - Math.sign(crest) * (height[i] + incomingWave[j]) / .095, 0, 1);
        const dv = impulse * clamp(1 - Math.sign(impulse) * (velocity[i] + incomingWave[j + 1]) / 1.9, 0, 1);
        incomingWave[j] += dh; incomingWave[j + 1] += dv;
        mass += dh; momentum += dv;
      }
    }
    // Clipping and saturation can unbalance the two lobes. Remove their
    // residual over the footprint so repeated hits preserve the water level.
    const cells = (bottom - top + 1) * (right - left + 1);
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const j = 2 * (row * columns + col);
        incomingWave[j] -= mass / cells;
        incomingWave[j + 1] -= momentum / cells;
      }
    }
    uptakeTime = .32;
    awake = true;
  }

  const current = makeCursorFlow(columns, rows, velocity);
  return {
    height, displacement: current.displacement,
    get active() { return awake || current.active; },
    get hasCurrent() { return current.active; },
    stroke(fromX: number, fromY: number, toX: number, toY: number, speed: number, aspect: number) {
      if (![fromX, fromY, toX, toY, speed, aspect].every(Number.isFinite) || speed <= 0 || aspect <= 0) return;
      const dx = (toX - fromX) * aspect, dy = toY - fromY, length = Math.hypot(dx, dy);
      if (length < .00001) return;
      const drive = speed / (1.15 + speed);
      const jet = 2.55 * Math.sqrt(drive) * (.42 + .58 * drive);
      current.push(fromX, fromY, toX, toY, dx / length, dy / length, jet,
        1 - Math.exp(-length / .145), .103 + .051 * drive, aspect, 0, .56 * Math.sqrt(drive));
    },
    cross(x: number, y: number, dirX: number, dirY: number, nx: number, ny: number, strength: number, aspect: number) {
      if (![x, y, dirX, dirY, nx, ny, strength, aspect].every(Number.isFinite) || strength <= 0 || aspect <= 0) return;
      strength = Math.min(1, strength);
      const direction = Math.hypot(dirX, dirY), normal = Math.hypot(nx, ny);
      if (direction < .001 || normal < .001) return;
      dirX /= direction; dirY /= direction;
      nx /= normal; ny /= normal;
      // Inject the passing jet through the rim. Only its height wave reflects;
      // exiting material keeps the pointer's outgoing momentum.
      const incidence = dirX * nx + dirY * ny;
      // A fast normal exit carries some of the impulse away with the bead;
      // the sheet can roll behind the departing tip without overtaking it.
      const sheetSpeed = 2.85 * Math.sqrt(strength) * (1 - .20 * Math.max(0, incidence) * strength);
      current.push(x - .045 * dirX / aspect, y - .045 * dirY, x + .065 * dirX / aspect, y + .065 * dirY,
        dirX, dirY, sheetSpeed, .92 * Math.sqrt(strength), .142 + .055 * strength, aspect,
        .78 * Math.max(0, -incidence) * Math.sqrt(strength));
      const reflection = 2 * Math.max(0, incidence);
      wave(.5 + x / PLANE_WIDTH, .5 - y / PLANE_HEIGHT, dirX - reflection * nx, dirY - reflection * ny, strength, aspect);
    },
    absorb(x: number, y: number, dirX: number, dirY: number, power: number, aspect: number) {
      // The returning drop transfers its remaining momentum to the sheet.
      wave(.5 + x / PLANE_WIDTH, .5 - y / PLANE_HEIGHT, dirX, dirY, .27 * power, aspect);
    },
    advance(bend: number, dt: number) {
      // Texture loads and resizes request a redraw with no elapsed physics time.
      const flowing = current.advance(dt);
      if (!(dt > 0)) return awake || flowing;
      const drive = Math.max(-1, Math.min(1, bend));
      const impulse = (drive - previousBend) * 1.7;
      const field = (drive || previousBend) >= 0 ? forward : backward;
      previousBend = drive;
      if (Math.abs(impulse) > .0001) {
        for (let i = 0; i < height.length; i++) velocity[i] += impulse * field[i];
        awake = true;
      }
      if (flowing) awake = true;
      if (!awake) return false;
      // Accumulate partial ticks so a high-refresh frame can draw the last
      // surface state and a slower frame can advance several whole ticks.
      waveTime += Math.min(dt, .075);
      const steps = Math.floor(waveTime / waveStep);
      if (!steps) return true;
      waveTime -= steps * waveStep;
      let peak = 0;
      for (let step = 0; step < steps; step++) {
        if (uptakeTime > 0) {
          // A crossing or returning bead presses on the sheet over several
          // frames. Unforced scroll waves retain their original initial state.
          const share = uptakeTime <= waveStep ? 1 : 1 - Math.exp(-waveStep / .042);
          for (let i = 0; i < height.length; i++) {
            const j = 2 * i;
            const dh = share * incomingWave[j], dv = share * incomingWave[j + 1];
            height[i] += dh;
            velocity[i] += dv;
            incomingWave[j] -= dh;
            incomingWave[j + 1] -= dv;
          }
          uptakeTime = Math.max(0, uptakeTime - waveStep);
        }
        for (let row = 0; row < rows; row++) {
          const top = Math.max(0, row - 1) * columns;
          const bottom = Math.min(rows - 1, row + 1) * columns;
          for (let col = 0; col < columns; col++) {
            const i = row * columns + col;
            const left = col > 0 ? i - 1 : i;
            const right = col + 1 < columns ? i + 1 : i;
            const laplacian = height[left] + height[right] + height[top + col]
              + height[bottom + col] - 4 * height[i];
            velocity[i] += waveStep * (cSquared * laplacian - drag * velocity[i]);
          }
        }
        peak = 0;
        for (let i = 0; i < height.length; i++) {
          height[i] += waveStep * velocity[i];
          peak = Math.max(peak, Math.abs(height[i]), .1 * Math.abs(velocity[i]));
        }
      }
      if (peak < .00025 && uptakeTime === 0 && !flowing) {
        height.fill(0);
        velocity.fill(0);
        waveTime = 0;
        awake = false;
      }
      return awake || flowing;
    },
  };
}
