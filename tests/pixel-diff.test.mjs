import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePng, diffImages, diffPngBuffers, encodePng } from '../scripts/lib/pixel-diff.mjs';

function solid(width, height, rgba) {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data };
}

test('identical PNG images diff to zero pixels (MATCH 100%) with threshold=0 and threshold>0', () => {
  const image = solid(8, 6, [10, 20, 30, 255]);
  const a = encodePng(image);
  const b = encodePng(image);
  const decoded = decodePng(a);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 6);
  assert.equal(decoded.data.length, 8 * 6 * 4);
  for (const threshold of [0, 1, 12]) {
    const diff = diffPngBuffers(a, b, { buildDiff: true, threshold });
    assert.equal(diff.identical, true);
    assert.equal(diff.absoluteDiffPixels, 0);
    assert.equal(diff.toleranceExceededPixels, 0);
    assert.equal(diff.diffPixels, 0);
    assert.equal(diff.matchPercent, 100);
    assert.equal(diff.sizeMatch, true);
    assert.equal(diff.resized, false);
    assert.equal(diff.diffImage.width, 8);
    assert.equal(diff.diffImage.height, 6);
  }
});

test('an image differing by exactly one pixel reports absolute diffPixels = 1', () => {
  const expected = solid(8, 6, [10, 20, 30, 255]);
  const actual = solid(8, 6, [10, 20, 30, 255]);
  const index = (3 * 8 + 4) * 4;
  actual.data[index] = 200;
  const diff = diffImages(expected, actual, { buildDiff: true });
  assert.equal(diff.identical, false);
  assert.equal(diff.absoluteDiffPixels, 1);
  assert.equal(diff.diffPixels, 1);
  assert.equal(diff.toleranceExceededPixels, 1);
  assert.equal(diff.absoluteOverlapDiffPixels, 1);
  assert.equal(diff.overlapDiffPixels, 1);
  assert.equal(diff.nonOverlapPixels, 0);
  assert.equal(diff.matchPercent, Math.round(((48 - 1) / 48) * 1000000) / 10000);
  const diffOffset = index;
  assert.deepEqual([...diff.diffImage.data.subarray(diffOffset, diffOffset + 4)], [255, 0, 0, 255]);
});

test('a 1-unit channel difference at one pixel stays absolute 1 even when threshold=1 reports 0 above tolerance', () => {
  const expected = solid(8, 6, [10, 20, 30, 255]);
  const actual = solid(8, 6, [10, 20, 30, 255]);
  const index = (3 * 8 + 4) * 4 + 1;
  actual.data[index] = 21;
  const strict = diffImages(expected, actual, { threshold: 0 });
  assert.equal(strict.absoluteDiffPixels, 1);
  assert.equal(strict.toleranceExceededPixels, 1);
  assert.equal(strict.identical, false);

  const tolerant = diffImages(expected, actual, { threshold: 1, buildDiff: true });
  assert.equal(tolerant.absoluteDiffPixels, 1);
  assert.equal(tolerant.diffPixels, 1);
  assert.equal(tolerant.toleranceExceededPixels, 0);
  assert.equal(tolerant.overlapToleranceExceededPixels, 0);
  assert.equal(tolerant.identical, false);
  assert.equal(tolerant.sizeMatch, true);
  assert.ok(tolerant.matchPercent < 100);
  // Diff image still marks the absolute differing pixel red (threshold never hides it).
  const pixelOffset = (3 * 8 + 4) * 4;
  assert.deepEqual([...tolerant.diffImage.data.subarray(pixelOffset, pixelOffset + 4)], [255, 0, 0, 255]);
});

test('matchPercent never rounds up to 100 while any absolute pixel differs', () => {
  // 2000x1001 = 2,002,000 pixels: 1 differing pixel is 0.00005%, which 4-decimal rounding would show as 100.
  const expected = solid(2000, 1001, [0, 0, 0, 255]);
  const actual = solid(2000, 1001, [0, 0, 0, 255]);
  actual.data[0] = 1;
  const diff = diffImages(expected, actual, { buildDiff: false });
  assert.equal(diff.absoluteDiffPixels, 1);
  assert.equal(diff.identical, false);
  assert.equal(diff.matchPercent, 99.9999);
  assert.ok(diff.matchPercent < 100);
});

test('size mismatch is reported without resizing either image, even with a high threshold', () => {
  const expected = solid(8, 6, [10, 20, 30, 255]);
  const actual = solid(10, 6, [10, 20, 30, 255]);
  for (const threshold of [0, 255, 1000]) {
    const diff = diffImages(expected, actual, { threshold });
    assert.equal(diff.sizeMatch, false);
    assert.equal(diff.resized, false);
    assert.equal(diff.identical, false);
    assert.equal(diff.width, 10);
    assert.equal(diff.height, 6);
    assert.equal(diff.absoluteOverlapDiffPixels, 0);
    assert.equal(diff.nonOverlapPixels, 12);
    assert.equal(diff.absoluteDiffPixels, 12);
    assert.equal(diff.diffPixels, 12);
    assert.equal(diff.toleranceExceededPixels, 12);
    assert.ok(diff.matchPercent < 100);
    assert.deepEqual(diff.expectedSize, { width: 8, height: 6 });
    assert.deepEqual(diff.actualSize, { width: 10, height: 6 });
  }
  const diff = diffImages(expected, actual);
  // Non-overlapping area is marked orange in the diff image.
  const extraOffset = (0 * 10 + 9) * 4;
  assert.deepEqual([...diff.diffImage.data.subarray(extraOffset, extraOffset + 4)], [255, 153, 0, 255]);
});

test('pixel threshold is diagnostic only and never hides absolute differences', () => {
  const expected = solid(4, 4, [100, 100, 100, 255]);
  const actual = solid(4, 4, [100, 100, 100, 255]);
  actual.data[0] = 103;
  const strict = diffImages(expected, actual);
  assert.equal(strict.absoluteDiffPixels, 1);
  assert.equal(strict.toleranceExceededPixels, 1);
  assert.equal(strict.identical, false);
  const below = diffImages(expected, actual, { threshold: 2 });
  assert.equal(below.absoluteDiffPixels, 1);
  assert.equal(below.toleranceExceededPixels, 1);
  assert.equal(below.identical, false);
  const hidden = diffImages(expected, actual, { threshold: 3 });
  assert.equal(hidden.absoluteDiffPixels, 1);
  assert.equal(hidden.diffPixels, 1);
  assert.equal(hidden.toleranceExceededPixels, 0);
  assert.equal(hidden.identical, false);
});
