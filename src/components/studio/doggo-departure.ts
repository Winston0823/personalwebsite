// Shared only during client navigation, in the same viewport coordinate space.
let departure: DOMRect | null = null;

export function rememberDoggoDeparture(box: DOMRect) {
  departure = box;
}

export function takeDoggoDeparture() {
  const box = departure;
  departure = null;
  return box;
}
