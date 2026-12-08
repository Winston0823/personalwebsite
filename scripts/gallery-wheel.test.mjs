import test from "node:test";
import assert from "node:assert/strict";
import { makeGalleryWheel } from "../src/components/studio/gallery-wheel.ts";

const sample = (timeStamp, deltaY, wheelDeltaY, deltaMode = 0) => ({ timeStamp, deltaY, wheelDeltaY, deltaMode });

test("mouse notches step individually and coalesced notches keep their count", () => {
  const read = makeGalleryWheel();
  assert.equal(read(sample(0, 100, -120), true), 1);
  assert.equal(read(sample(20, 200, -240), true), 2);
  assert.equal(read(sample(40, -120, 120), true), -1);
  assert.equal(read(sample(60, 3, undefined, 1), true), 1);
});

test("a trackpad swipe commits once and keeps its momentum off the next project", () => {
  const read = makeGalleryWheel();
  assert.deepEqual([
    sample(0, 4), sample(12, 6.5), sample(23, 11), sample(35, 32),
    sample(50, 100, -120), sample(74, 12), sample(100, 3), sample(122, 1),
  ].map(event => read(event, true)), [0, 0, 1, 0, 0, 0, 0, 0]);
  assert.equal(read(sample(298, 26), true), 1);
});

test("a quick reswipe after deceleration and a deliberate reversal can both retarget", () => {
  const read = makeGalleryWheel();
  assert.equal(read(sample(0, 22), true), 1);
  assert.equal(read(sample(110, 5), true), 0);
  assert.equal(read(sample(135, 2), true), 0);
  assert.equal(read(sample(166, 30), true), 1);
  assert.equal(read(sample(183, -2), true), 0);
  assert.equal(read(sample(195, -20), true), -1);
});

test("the swipe that reaches the last project stays there, and the next swipe can reach the footer", () => {
  const read = makeGalleryWheel();
  assert.equal(read(sample(0, 30), true), 1);
  assert.equal(read(sample(40, 25), false), 0);
  assert.equal(read(sample(80, 4), false), 0);
  assert.equal(read(sample(300, 26), false), null);
  assert.equal(read(sample(320, 100, -120), false), null);
});
