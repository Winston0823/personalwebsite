type WheelSample = Pick<WheelEvent, "deltaMode" | "deltaY" | "timeStamp"> & { wheelDeltaY?: number };

const swipeThreshold = 18;
const gestureGap = 150;

function mouseNotches(sample: WheelSample) {
  const ticks = Math.abs(sample.wheelDeltaY ?? 0) / 120;
  const wholeTicks = ticks > 0 && Number.isInteger(ticks);
  if (sample.deltaMode !== 0) return wholeTicks ? ticks : 1;
  const pixelsPerTick = Math.abs(sample.deltaY) / ticks;
  return sample.deltaMode === 0 && wholeTicks && (pixelsPerTick === 100 || pixelsPerTick === 120) ? ticks : 0;
}

export function makeGalleryWheel() {
  let direction = 0, distance = 0, reverseDistance = 0;
  let lastAt = -Infinity, quietSince = Infinity;
  let stepped = false;

  // null lets the page scroll, zero consumes this input without advancing,
  // and a signed integer advances the gallery by that many stops.
  return function read(sample: WheelSample, canStep: boolean): number | null {
    const { deltaY, timeStamp } = sample;
    const magnitude = Math.abs(deltaY);
    const sign = Math.sign(deltaY);
    const gap = timeStamp - lastAt;
    const fresh = gap >= gestureGap;
    const notches = mouseNotches(sample);
    if (notches && (sample.deltaMode !== 0 || fresh || !direction)) {
      direction = 0;
      return canStep ? sign * notches : null;
    }

    const restarted = stepped && timeStamp - quietSince >= 48 && magnitude >= 24;
    if (fresh || restarted || !direction) {
      direction = sign;
      distance = reverseDistance = 0;
      stepped = false;
      quietSince = Infinity;
    }
    lastAt = timeStamp;
    if (magnitude <= 5) quietSince = Math.min(quietSince, timeStamp);
    else quietSince = Infinity;

    if (sign !== direction) {
      reverseDistance += magnitude;
      // Ignore small reversals in the tail of a swipe. A deliberate reverse
      // flick can retarget the liquid transition while it is still moving.
      if (stepped && reverseDistance < swipeThreshold) return 0;
      direction = sign;
      distance = reverseDistance - magnitude;
      stepped = false;
      quietSince = Infinity;
    }
    reverseDistance = 0;
    if (stepped) return 0;
    if (!canStep) {
      direction = 0;
      return null;
    }
    distance += magnitude;
    if (distance < swipeThreshold) return 0;
    stepped = true;
    return direction;
  };
}
