import test from "node:test";
import assert from "node:assert/strict";
import {
  screenPoint,
  normalizedPoint,
  threadPosition,
  fitScale,
  isCommentAttachment,
} from "../src/lib/sandbox-geometry.ts";

test("fit accounts for the complete device and canvas insets, including short canvases", () => {
  const padding = { horizontal: 80, vertical: 124 };
  for (const viewport of [
    { width: 393, height: 734 },
    { width: 900, height: 490 },
    { width: 320, height: 180 },
  ]) {
    for (const device of [
      { width: 402, height: 786 },
      { width: 1352, height: 848 },
    ]) {
      const scale = fitScale(viewport, device, padding);
      assert.ok(scale > 0 && scale <= 1);
      assert.ok(
        device.width * scale + padding.horizontal <= viewport.width + 0.001,
      );
      assert.ok(
        device.height * scale + padding.vertical <= viewport.height + 0.001,
      );
    }
  }
});

test("attachments accept canvas, legacy screen, and element positions but reject malformed geometry", () => {
  for (const anchor of [
    { space: "canvas" },
    { space: "prototype" },
    {
      space: "prototype",
      selector: "#target",
      offsetX: 0.5,
      offsetY: 0.2,
      documentX: 100,
      documentY: 400,
    },
  ])
    assert.ok(isCommentAttachment(anchor));
  for (const anchor of [
    null,
    { space: "other" },
    { space: "canvas", selector: "body" },
    { space: "prototype", selector: "#target" },
    { space: "prototype", documentY: -10 },
    { space: "prototype", offsetX: NaN },
  ])
    assert.equal(isCommentAttachment(anchor), false);
});

test("comment anchors retain their screen fractions across devices, drawer offsets, zoom and scroll", () => {
  const point = { x: 0.72, y: 0.64 };
  for (const screen of [
    { left: 180, top: 50, width: 195, height: 422 },
    { left: 12, top: 100, width: 800, height: 500 },
    { left: -200, top: -350, width: 1280, height: 800 },
  ]) {
    const normalized = normalizedPoint(screen, screenPoint(screen, point));
    assert.ok(Math.abs(normalized.x - point.x) < 1e-12);
    assert.ok(Math.abs(normalized.y - point.y) < 1e-12);
  }
  assert.deepEqual(
    normalizedPoint(
      { left: 20, top: 40, width: 200, height: 400 },
      { x: -40, y: 900 },
    ),
    { x: 0, y: 1 },
  );
});

test("expanded comments stay inside the canvas at every screen edge and on narrow viewports", () => {
  for (const viewport of [
    { width: 360, height: 420 },
    { width: 900, height: 640 },
  ]) {
    for (const point of [
      { x: 0, y: 0 },
      { x: viewport.width, y: viewport.height },
      { x: viewport.width / 2, y: 240 },
      { x: -100, y: 900 },
    ]) {
      const thread = { width: 280, height: 240 };
      const placed = threadPosition(point, thread, viewport);
      assert.ok(placed.x >= 12 && placed.y >= 12);
      assert.ok(placed.x + thread.width <= viewport.width - 12);
      assert.ok(placed.y + thread.height <= viewport.height - 12);
    }
  }
});
