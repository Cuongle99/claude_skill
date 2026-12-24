import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePng, diffImages, diffPngBuffers, encodePng, verifyLayoutOnlyDiff } from '../scripts/lib/pixel-diff.mjs';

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

function rectImage(width, height, rect, color = [255, 0, 0, 255], background = [255, 255, 255, 255]) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = rect && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      const c = inside ? color : background;
      const o = (y * width + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
    }
  }
  return { width, height, data };
}

function patternImage(width, height, rows) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dark = rows?.[y]?.[x] === '1';
      const c = dark ? [0, 0, 0, 255] : [255, 255, 255, 255];
      const o = (y * width + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
    }
  }
  return { width, height, data };
}

function rectBox(x, y, width, height) {
  return { x, y, width, height };
}

test('layout-only verification accepts measured 1px and 2px shifts in the matching direction', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const cases = [
    { name: 'right 1px', actualRect: { x: 6, y: 5, w: 6, h: 4 }, shiftX: 1, shiftY: 0 },
    { name: 'right 2px', actualRect: { x: 7, y: 5, w: 6, h: 4 }, shiftX: 2, shiftY: 0 },
    { name: 'left 1px', actualRect: { x: 4, y: 5, w: 6, h: 4 }, shiftX: -1, shiftY: 0 },
    { name: 'down 2px', actualRect: { x: 5, y: 7, w: 6, h: 4 }, shiftX: 0, shiftY: 2 },
  ];
  for (const item of cases) {
    const moved = rectImage(20, 16, item.actualRect);
    for (const threshold of [0, 999]) {
      const elements = [{
        id: 'box',
        label: 'box',
        expectedRect: rectBox(5, 5, 6, 4),
        actualRect: rectBox(item.actualRect.x, item.actualRect.y, 6, 4),
      }];
      const diff = diffImages(base, moved, { threshold, elements });
      assert.equal(diff.identical, false);
      assert.equal(diff.sizeMatch, true);
      assert.equal(diff.resized, false);
      assert.ok(diff.absoluteDiffPixels > 0);
      assert.equal(diff.layoutOnly, true, item.name);
      assert.equal(diff.layoutAnalysis.status, 'PASS', item.name);
      assert.equal(diff.layoutAnalysis.applicable, true);
      assert.equal(diff.layoutAnalysis.verified, true);
      assert.equal(diff.layoutAnalysis.elementBased, true);
      assert.equal(diff.layoutAnalysis.elementsVerified, true);
      assert.equal(diff.layoutAnalysis.reason, 'layout_shift_only');
      assert.equal(diff.layoutAnalysis.maxShiftPx, 2);
      assert.equal(diff.layoutAnalysis.elements.length, 1);
      assert.equal(diff.layoutAnalysis.elements[0].id, 'box');
      assert.equal(diff.layoutAnalysis.elements[0].verified, true);
      assert.equal(diff.layoutAnalysis.elements[0].shiftX, item.shiftX);
      assert.equal(diff.layoutAnalysis.elements[0].shiftY, item.shiftY);
    }
  }
});

test('layout-only verification does not grant tolerance for 3px shift, direction mismatch, or missing measurements', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });

  // 3px measured and actual shift exceeds the 2px cap.
  const shift3 = rectImage(20, 16, { x: 8, y: 5, w: 6, h: 4 });
  const elementsShift3 = [{
    id: 'box',
    expectedRect: rectBox(5, 5, 6, 4),
    actualRect: rectBox(8, 5, 6, 4),
  }];
  const diff3 = diffImages(base, shift3, { elements: elementsShift3 });
  assert.equal(diff3.layoutOnly, false);
  assert.equal(diff3.layoutAnalysis.verified, false);
  assert.equal(diff3.layoutAnalysis.status, 'FAIL');
  assert.equal(diff3.layoutAnalysis.reason, 'layout_delta_exceeds_tolerance');
  assert.ok(diff3.layoutAnalysis.issues.length > 0);

  // Actual image moves left, but the supplied measurement says it moved right.
  const movedLeft = rectImage(20, 16, { x: 4, y: 5, w: 6, h: 4 });
  const wrongDirection = [{
    id: 'box',
    expectedRect: rectBox(5, 5, 6, 4),
    actualRect: rectBox(6, 5, 6, 4),
  }];
  const diffDirection = diffImages(base, movedLeft, { elements: wrongDirection });
  assert.equal(diffDirection.layoutOnly, false);
  assert.notEqual(diffDirection.layoutAnalysis.status, 'PASS');
  assert.ok(['FAIL', 'NOT_VERIFIED'].includes(diffDirection.layoutAnalysis.status));

  // No element measurements: never inferred from neighbouring colors.
  const diffNoMeasurement = diffImages(base, shift3);
  assert.equal(diffNoMeasurement.layoutOnly, false);
  assert.equal(diffNoMeasurement.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(diffNoMeasurement.layoutAnalysis.reason, 'layout_measurement_missing');
  assert.equal(diffNoMeasurement.layoutAnalysis.blockers.length > 0, true);
});

test('repro 10001 -> 10011 on a stationary element is not accepted as layout shift', () => {
  const baseline = patternImage(7, 5, ['0000000', '0000000', '0100010', '0000000', '0000000']);
  const build = patternImage(7, 5, ['0000000', '0000000', '0100110', '0000000', '0000000']);

  // Before the fix verifyLayoutOnlyDiff() returned layoutOnly=true via the
  // neighbour-color heuristic. Without element measurements it must now stay
  // NOT VERIFIED, and with a stationary element box it must FAIL as content.
  const noMeasurements = verifyLayoutOnlyDiff(baseline, build);
  assert.equal(noMeasurements.layoutOnly, false);
  assert.equal(noMeasurements.status, 'NOT_VERIFIED');
  assert.equal(noMeasurements.reason, 'layout_measurement_missing');
  assert.equal(noMeasurements.elementBased, true);
  assert.ok(noMeasurements.blockers.length > 0);

  const stationary = [{
    id: 'row-label',
    label: 'row label',
    expectedRect: rectBox(1, 2, 5, 1),
    actualRect: rectBox(1, 2, 5, 1),
  }];
  const withMeasurement = verifyLayoutOnlyDiff(baseline, build, { elements: stationary });
  assert.equal(withMeasurement.layoutOnly, false);
  assert.equal(withMeasurement.status, 'FAIL');
  assert.equal(withMeasurement.reason, 'element_content_mismatch');
  assert.equal(withMeasurement.issues[0].element, 'row-label');
  assert.equal(withMeasurement.issues[0].code, 'layout_element_content_mismatch');
  assert.deepEqual(withMeasurement.issues[0].region, { x: 4, y: 2, width: 1, height: 1 });
});

test('one element shifting validly does not explain another element changing shape or color', () => {
  // Base: red box A at (5,5) 3x3 and blue box B at (12,5) 3x3.
  const make = (aX, bColor) => {
    const data = Buffer.alloc(20 * 16 * 4);
    const paint = (x0, y0, w, h, c) => {
      for (let y = y0; y < y0 + h; y += 1) {
        for (let x = x0; x < x0 + w; x += 1) {
          const o = (y * 20 + x) * 4;
          data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
        }
      }
    };
    for (let i = 0; i < 20 * 16; i += 1) {
      data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; data[i * 4 + 3] = 255;
    }
    paint(aX, 5, 3, 3, [255, 0, 0, 255]);
    paint(12, 5, 3, 3, bColor);
    return { width: 20, height: 16, data };
  };
  const base = make(5, [0, 0, 255, 255]);
  const actual = make(6, [0, 200, 0, 255]); // A shifts 1px right; B stays but changes color.
  const elements = [
    { id: 'A', expectedRect: rectBox(5, 5, 3, 3), actualRect: rectBox(6, 5, 3, 3) },
    { id: 'B', expectedRect: rectBox(12, 5, 3, 3), actualRect: rectBox(12, 5, 3, 3) },
  ];
  const diff = diffImages(base, actual, { elements });
  assert.equal(diff.layoutOnly, false);
  assert.equal(diff.layoutAnalysis.status, 'FAIL');
  assert.equal(diff.layoutAnalysis.reason, 'element_content_mismatch');
  assert.ok(diff.layoutAnalysis.issues.some((issue) => issue.element === 'B'));
  assert.equal(diff.layoutAnalysis.elements.find((el) => el.id === 'A').verified, true);
  assert.equal(diff.layoutAnalysis.elements.find((el) => el.id === 'B').verified, false);
});

test('content/color changes inside a stationary measured element are FAIL, not tolerance', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 }, [255, 0, 0, 255]);
  const recolored = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 }, [0, 0, 255, 255]);
  const elements = [{
    id: 'box',
    expectedRect: rectBox(5, 5, 6, 4),
    actualRect: rectBox(5, 5, 6, 4),
  }];
  const diff = diffImages(base, recolored, { elements });
  assert.equal(diff.layoutOnly, false);
  assert.equal(diff.layoutAnalysis.status, 'FAIL');
  assert.equal(diff.layoutAnalysis.reason, 'element_content_mismatch');
  assert.equal(diff.layoutAnalysis.issues[0].element, 'box');

  // A small 2x2 dot changed into a plus shape (same colors) inside the box.
  const maskImage = (isDark) => {
    const data = Buffer.alloc(20 * 20 * 4);
    for (let y = 0; y < 20; y += 1) {
      for (let x = 0; x < 20; x += 1) {
        const c = isDark(x, y) ? [0, 0, 0, 255] : [255, 255, 255, 255];
        const o = (y * 20 + x) * 4;
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
      }
    }
    return { width: 20, height: 20, data };
  };
  const dot = maskImage((x, y) => x >= 9 && x < 11 && y >= 9 && y < 11);
  const plus = maskImage((x, y) => (x >= 8 && x < 12 && y >= 9 && y < 11) || (x >= 9 && x < 11 && y >= 8 && y < 12));
  const shapeElements = [{
    id: 'glyph',
    expectedRect: rectBox(8, 8, 4, 4),
    actualRect: rectBox(8, 8, 4, 4),
  }];
  const diffShape = diffImages(dot, plus, { elements: shapeElements });
  assert.equal(diffShape.layoutOnly, false);
  assert.equal(diffShape.layoutAnalysis.status, 'FAIL');
  assert.equal(diffShape.layoutAnalysis.reason, 'element_content_mismatch');
});

test('unmeasured residue outside matched element boxes is NOT VERIFIED, not auto-passed', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const actual = rectImage(20, 16, { x: 6, y: 5, w: 6, h: 4 });
  // Extra unexplained change far away from the measured element.
  for (let x = 15; x < 17; x += 1) {
    const o = (12 * 20 + x) * 4;
    actual.data[o] = 0; actual.data[o + 1] = 0; actual.data[o + 2] = 0;
  }
  const elements = [{
    id: 'box',
    expectedRect: rectBox(5, 5, 6, 4),
    actualRect: rectBox(6, 5, 6, 4),
  }];
  const diff = diffImages(base, actual, { elements });
  assert.equal(diff.layoutOnly, false);
  assert.equal(diff.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(diff.layoutAnalysis.reason, 'unmeasured_difference');
  assert.equal(diff.layoutAnalysis.firstUnexplained.x, 15);
  assert.equal(diff.layoutAnalysis.firstUnexplained.y, 12);
});

test('stretch/size changes and edge-touching layout shifts stay NOT VERIFIED', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const wider = rectImage(20, 16, { x: 5, y: 5, w: 7, h: 4 });
  const sizeWithin = diffImages(base, wider, {
    elements: [{
      id: 'box',
      expectedRect: rectBox(5, 5, 6, 4),
      actualRect: rectBox(5, 5, 7, 4),
    }],
  });
  assert.equal(sizeWithin.sizeMatch, true);
  assert.equal(sizeWithin.layoutOnly, false);
  assert.equal(sizeWithin.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(sizeWithin.layoutAnalysis.reason, 'size_change_unverified');
  assert.ok(sizeWithin.layoutAnalysis.blockers.some((b) => b.reason === 'size_change_unverified' && b.element === 'box'));

  // Image dimensions differ: never resize to force a match.
  const sizeMismatch = diffImages(base, rectImage(21, 16, { x: 5, y: 5, w: 6, h: 4 }), {
    elements: [{
      id: 'box',
      expectedRect: rectBox(5, 5, 6, 4),
      actualRect: rectBox(5, 5, 6, 4),
    }],
  });
  assert.equal(sizeMismatch.sizeMatch, false);
  assert.equal(sizeMismatch.layoutOnly, false);
  assert.equal(sizeMismatch.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(sizeMismatch.layoutAnalysis.reason, 'image_size_mismatch');

  // Element touching the image edge that changed: edge/crop is unverified.
  const edgeBase = rectImage(20, 16, { x: 0, y: 5, w: 6, h: 4 });
  const edgeMoved = rectImage(20, 16, { x: 1, y: 5, w: 6, h: 4 });
  const edgeDiff = diffImages(edgeBase, edgeMoved, {
    elements: [{
      id: 'edge-box',
      expectedRect: rectBox(0, 5, 6, 4),
      actualRect: rectBox(1, 5, 6, 4),
    }],
  });
  assert.equal(edgeDiff.layoutOnly, false);
  assert.equal(edgeDiff.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(edgeDiff.layoutAnalysis.reason, 'edge_unverified');
});

test('identical images are not classified as a layout-tolerance exception', () => {
  const base = rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const diff = diffImages(base, rectImage(20, 16, { x: 5, y: 5, w: 6, h: 4 }));
  assert.equal(diff.identical, true);
  assert.equal(diff.absoluteDiffPixels, 0);
  assert.equal(diff.layoutOnly, false);
  assert.equal(diff.layoutAnalysis.applicable, false);
  assert.equal(diff.layoutAnalysis.status, 'MATCH');
  assert.equal(diff.layoutAnalysis.reason, 'identical');
});
