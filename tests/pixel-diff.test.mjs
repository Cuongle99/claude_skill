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

test('identical PNG images diff to zero pixels (MATCH 100%)', () => {
  const image = solid(8, 6, [10, 20, 30, 255]);
  const a = encodePng(image);
  const b = encodePng(image);
  const decoded = decodePng(a);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 6);
  assert.equal(decoded.data.length, 8 * 6 * 4);
  const diff = diffPngBuffers(a, b, { buildDiff: true });
  assert.equal(diff.identical, true);
  assert.equal(diff.diffPixels, 0);
  assert.equal(diff.matchPercent, 100);
  assert.equal(diff.sizeMatch, true);
  assert.equal(diff.resized, false);
  assert.equal(diff.diffImage.width, 8);
  assert.equal(diff.diffImage.height, 6);
});

test('an image differing by exactly one pixel reports diffPixels = 1', () => {
  const expected = solid(8, 6, [10, 20, 30, 255]);
  const actual = solid(8, 6, [10, 20, 30, 255]);
  const index = (3 * 8 + 4) * 4;
  actual.data[index] = 200;
  const diff = diffImages(expected, actual, { buildDiff: true });
  assert.equal(diff.identical, false);
  assert.equal(diff.diffPixels, 1);
  assert.equal(diff.overlapDiffPixels, 1);
  assert.equal(diff.nonOverlapPixels, 0);
  assert.equal(diff.matchPercent, Math.round(((48 - 1) / 48) * 1000000) / 10000);
  const diffOffset = index;
  assert.deepEqual([...diff.diffImage.data.subarray(diffOffset, diffOffset + 4)], [255, 0, 0, 255]);
});

test('size mismatch is reported without resizing either image', () => {
  const expected = solid(8, 6, [10, 20, 30, 255]);
  const actual = solid(10, 6, [10, 20, 30, 255]);
  const diff = diffImages(expected, actual);
  assert.equal(diff.sizeMatch, false);
  assert.equal(diff.resized, false);
  assert.equal(diff.width, 10);
  assert.equal(diff.height, 6);
  assert.equal(diff.overlapDiffPixels, 0);
  assert.equal(diff.nonOverlapPixels, 12);
  assert.equal(diff.diffPixels, 12);
  assert.deepEqual(diff.expectedSize, { width: 8, height: 6 });
  assert.deepEqual(diff.actualSize, { width: 10, height: 6 });
  // Non-overlapping area is marked orange in the diff image.
  const extraOffset = (0 * 10 + 9) * 4;
  assert.deepEqual([...diff.diffImage.data.subarray(extraOffset, extraOffset + 4)], [255, 153, 0, 255]);
});

test('pixel threshold is opt-in and strict by default', () => {
  const expected = solid(4, 4, [100, 100, 100, 255]);
  const actual = solid(4, 4, [100, 100, 100, 255]);
  actual.data[0] = 103;
  assert.equal(diffImages(expected, actual).diffPixels, 1);
  assert.equal(diffImages(expected, actual, { threshold: 2 }).diffPixels, 1);
  assert.equal(diffImages(expected, actual, { threshold: 3 }).diffPixels, 0);
});
