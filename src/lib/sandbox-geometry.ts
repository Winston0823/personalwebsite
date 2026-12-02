export type Point = { x: number; y: number };
export type CommentAttachment =
  | { space: "canvas" }
  | {
      space: "prototype";
      selector?: string;
      offsetX?: number;
      offsetY?: number;
      documentX?: number;
      documentY?: number;
    };
export function isCommentAttachment(
  value: unknown,
): value is CommentAttachment {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (item.space === "canvas")
    return Object.keys(item).every((key) => key === "space");
  if (item.space !== "prototype") return false;
  if (
    item.selector !== undefined &&
    (typeof item.selector !== "string" ||
      !item.selector ||
      item.selector.length > 500)
  )
    return false;
  for (const key of ["offsetX", "offsetY", "documentX", "documentY"]) {
    if (
      item[key] !== undefined &&
      (typeof item[key] !== "number" ||
        !Number.isFinite(item[key]) ||
        (item[key] as number) < 0 ||
        (item[key] as number) > (key.startsWith("offset") ? 1 : 10000000))
    )
      return false;
  }
  return (
    item.selector === undefined ||
    (typeof item.offsetX === "number" && typeof item.offsetY === "number")
  );
}
export type ScreenBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function fitScale(
  viewport: { width: number; height: number },
  device: { width: number; height: number },
  padding: { horizontal: number; vertical: number },
): number {
  return Math.max(
    0.01,
    Math.min(
      1,
      Math.max(0, viewport.width - padding.horizontal) / device.width,
      Math.max(0, viewport.height - padding.vertical) / device.height,
    ),
  );
}

/** Notes store fractions of the app screen, independent of device size and canvas layout. */
export function screenPoint(screen: ScreenBounds, point: Point): Point {
  return {
    x: screen.left + point.x * screen.width,
    y: screen.top + point.y * screen.height,
  };
}
export function normalizedPoint(screen: ScreenBounds, point: Point): Point {
  return {
    x: clamp((point.x - screen.left) / Math.max(1, screen.width), 0, 1),
    y: clamp((point.y - screen.top) / Math.max(1, screen.height), 0, 1),
  };
}
export function threadPosition(
  point: Point,
  thread: { width: number; height: number },
  viewport: { width: number; height: number },
): Point {
  const gap = 24,
    margin = 12;
  const right = point.x + gap,
    left = point.x - gap - thread.width;
  const preferred =
    right + thread.width <= viewport.width - margin
      ? right
      : left >= margin
        ? left
        : point.x - thread.width / 2;
  return {
    x: clamp(
      preferred,
      margin,
      Math.max(margin, viewport.width - thread.width - margin),
    ),
    y: clamp(
      point.y - 24,
      margin,
      Math.max(margin, viewport.height - thread.height - margin),
    ),
  };
}
