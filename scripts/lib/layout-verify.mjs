export const DEFAULT_LAYOUT_TOLERANCE_PX = 2;

function sameRgba(dataA, indexA, dataB, indexB) {
  return dataA[indexA] === dataB[indexB]
    && dataA[indexA + 1] === dataB[indexB + 1]
    && dataA[indexA + 2] === dataB[indexB + 2]
    && dataA[indexA + 3] === dataB[indexB + 3];
}

function normalizeRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function elementRects(raw) {
  let expected = normalizeRect(raw.expectedRect || raw.expected || raw.baselineRect || raw.baseline);
  let actual = normalizeRect(raw.actualRect || raw.actual || raw.liveRect || raw.live);
  if (!expected && raw.rect) expected = normalizeRect(raw.rect);
  const explicitShiftX = Number(raw.shiftX ?? raw.dx ?? raw.shift?.x ?? raw.shift?.dx);
  const explicitShiftY = Number(raw.shiftY ?? raw.dy ?? raw.shift?.y ?? raw.shift?.dy);
  if (expected && !actual && Number.isFinite(explicitShiftX) && Number.isFinite(explicitShiftY)) {
    actual = { ...expected, x: expected.x + explicitShiftX, y: expected.y + explicitShiftY };
  }
  if (!expected && actual && Number.isFinite(explicitShiftX) && Number.isFinite(explicitShiftY)) {
    expected = { ...actual, x: actual.x - explicitShiftX, y: actual.y - explicitShiftY };
  }
  if (!expected || !actual) return null;
  return {
    expectedRect: expected,
    actualRect: actual,
    shiftX: actual.x - expected.x,
    shiftY: actual.y - expected.y,
    widthDelta: actual.width - expected.width,
    heightDelta: actual.height - expected.height,
  };
}

function rectsOverlap(a, b) {
  return Math.max(a.x, b.x) < Math.min(a.x + a.width, b.x + b.width)
    && Math.max(a.y, b.y) < Math.min(a.y + a.height, b.y + b.height);
}

function intersectionRegion(a, b) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

function isOutsideImage(rect, image) {
  const eps = 0.01;
  return rect.x < -eps || rect.y < -eps
    || rect.x + rect.width > image.width + eps
    || rect.y + rect.height > image.height + eps;
}

function touchesImageEdge(rect, image) {
  const eps = 0.01;
  return rect.x <= eps || rect.y <= eps
    || rect.x + rect.width >= image.width - eps
    || rect.y + rect.height >= image.height - eps;
}

function pixelBox(rect, image) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(image.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(image.height, Math.ceil(rect.y + rect.height));
  return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0 };
}

function pixelAt(image, x, y) {
  const o = (y * image.width + x) * 4;
  return [image.data[o], image.data[o + 1], image.data[o + 2], image.data[o + 3]];
}

/**
 * Verify layout-only image differences using matched element measurements.
 *
 * Each element must be matched uniquely (stable `id`) and provide baseline and
 * live rectangles in the same image coordinate system. The measured per-axis
 * shift (actual - expected) is applied to the whole element box; every pixel in
 * the box must match after that exact shift, removed/edge strips must be
 * consistent, and every pixel outside measured element boxes must be unchanged.
 * No neighbor-color heuristic, --pixel-threshold, resizing or whole-diff skipping
 * is used.
 */
export function verifyLayoutRegionsDiff(expectedImage, actualImage, options = {}) {
  const rawCap = Number(options.tolerancePx ?? options.maxShiftPx ?? options.layoutTolerancePx ?? DEFAULT_LAYOUT_TOLERANCE_PX);
  const cap = Number.isFinite(rawCap)
    ? Math.max(0, Math.min(DEFAULT_LAYOUT_TOLERANCE_PX, rawCap))
    : DEFAULT_LAYOUT_TOLERANCE_PX;
  const widthDelta = Math.abs(expectedImage.width - actualImage.width);
  const heightDelta = Math.abs(expectedImage.height - actualImage.height);
  const sizeDeltaPx = Math.max(widthDelta, heightDelta);
  const sameSize = widthDelta === 0 && heightDelta === 0;
  const rawElements = Array.isArray(options.elements)
    ? options.elements
    : Array.isArray(options.layoutElements)
      ? options.layoutElements
      : Array.isArray(options.regions)
        ? options.regions
        : [];
  const blockers = [];
  const issues = [];
  const elements = [];
  const shiftsUsed = new Set();
  const base = (status, reason, extra = {}) => ({
    status,
    applicable: status !== 'MATCH',
    verified: status === 'PASS' || status === 'MATCH',
    layoutOnly: status === 'PASS',
    identical: status === 'MATCH',
    sameSize,
    sizeWithinTolerance: sameSize,
    sizeDeltaPx,
    widthDelta,
    heightDelta,
    maxShiftPx: cap,
    tolerancePx: cap,
    elementBased: true,
    elementsVerified: status === 'PASS',
    elements,
    blockers,
    issues,
    reason,
    shiftsUsed: [...shiftsUsed],
    explainablePixels: 0,
    differingPixels: 0,
    maxDeltaPx: null,
    firstUnexplained: null,
    ...extra,
  });
  const failResult = (reason, issue, extra = {}) => {
    issues.push({
      code: issue.code || 'pixel_diff',
      category: 'fidelity',
      layout: true,
      reason,
      ...issue,
    });
    const first = issue.firstMismatch || issue.region || null;
    return base('FAIL', reason, {
      firstUnexplained: issue.firstMismatch || null,
      failingElement: issue.element || null,
      failingRegion: issue.region || first || null,
      ...extra,
    });
  };
  const notVerifiedResult = (reason, blocker, extra = {}) => {
    blockers.push({
      code: blocker.code || 'layout_measurement_missing',
      layout: true,
      reason,
      ...blocker,
    });
    return base('NOT_VERIFIED', reason, {
      failingElement: blocker.element || null,
      failingRegion: blocker.region || null,
      ...extra,
    });
  };

  if (!sameSize) {
    return notVerifiedResult('image_size_mismatch', {
      code: 'layout_image_size_mismatch',
      message: `Image sizes differ (expected ${expectedImage.width}x${expectedImage.height}, actual ${actualImage.width}x${actualImage.height}); resize/edge layout changes cannot be verified without resizing.`,
      region: { x: 0, y: 0, width: Math.max(expectedImage.width, actualImage.width), height: Math.max(expectedImage.height, actualImage.height) },
      widthDelta,
      heightDelta,
    });
  }
  if (!expectedImage?.data || !actualImage?.data || expectedImage.data.length !== expectedImage.width * expectedImage.height * 4
    || actualImage.data.length !== actualImage.width * actualImage.height * 4) {
    return notVerifiedResult('layout_measurement_missing', {
      code: 'layout_image_unreadable',
      message: 'Decoded image data is missing or has an unexpected RGBA length.',
    });
  }

  let differingPixels = 0;
  for (let y = 0; y < expectedImage.height; y += 1) {
    for (let x = 0; x < expectedImage.width; x += 1) {
      const o = (y * expectedImage.width + x) * 4;
      if (!sameRgba(expectedImage.data, o, actualImage.data, o)) differingPixels += 1;
    }
  }
  if (differingPixels === 0) {
    return base('MATCH', 'identical', { differingPixels: 0, explainablePixels: 0 });
  }

  if (Array.isArray(options.blockers)) {
    for (const blocker of options.blockers) {
      if (blocker && typeof blocker === 'object') blockers.push({ ...blocker });
    }
  }
  if (Array.isArray(options.missingMeasurements)) {
    for (const missing of options.missingMeasurements) {
      if (!missing) continue;
      const ambiguous = missing.reason === 'element_match_ambiguous';
      const unmatched = missing.reason === 'element_match_missing';
      const label = missing.element || missing.text || missing.elementId || '(unknown)';
      blockers.push({
        code: ambiguous ? 'element_match_ambiguous' : unmatched ? 'element_unmatched' : 'layout_measurement_missing',
        layout: true,
        reason: ambiguous ? 'element_match_ambiguous' : unmatched ? 'element_match_missing' : 'layout_measurement_missing',
        element: missing.elementId || missing.element || missing.text || null,
        label,
        property: missing.property || null,
        region: missing.region || null,
        message: ambiguous
          ? `Element match is ambiguous for "${label}"; cannot verify layout shift.`
          : unmatched
            ? `Element "${label}" is missing/unmatched between baseline and live section.`
            : `Layout measurement is missing for "${label}" (${missing.property || 'rect'}).`,
      });
    }
  }
  if (!rawElements.length) {
    blockers.push({
      code: 'layout_measurement_missing',
      layout: true,
      reason: 'layout_measurement_missing',
      message: 'No matched element measurements were supplied; pixel differences cannot be attributed to a measured layout shift.',
    });
    return base('NOT_VERIFIED', 'layout_measurement_missing', { differingPixels });
  }

  const seenIds = new Set();
  for (let index = 0; index < rawElements.length; index += 1) {
    const raw = rawElements[index];
    if (!raw || typeof raw !== 'object') {
      blockers.push({
        code: 'layout_measurement_missing',
        layout: true,
        reason: 'layout_measurement_missing',
        element: `#${index}`,
        message: `Layout element measurement #${index} is not an object.`,
      });
      continue;
    }
    const id = String(raw.id ?? raw.key ?? raw.elementId ?? '').trim();
    const label = String(raw.label ?? raw.text ?? id ?? `#${index}`);
    if (!id) {
      blockers.push({
        code: 'layout_measurement_missing',
        layout: true,
        reason: 'layout_measurement_missing',
        element: label,
        message: `Layout element "${label}" has no stable id; cannot match elements uniquely.`,
      });
      continue;
    }
    if (seenIds.has(id)) {
      blockers.push({
        code: 'element_match_ambiguous',
        layout: true,
        reason: 'element_match_ambiguous',
        element: id,
        message: `Duplicate layout element id "${id}"; element match is ambiguous.`,
      });
      continue;
    }
    seenIds.add(id);
    if (raw.matched === false || raw.unique === false || raw.ambiguous === true) {
      blockers.push({
        code: raw.matched === false ? 'element_unmatched' : 'element_match_ambiguous',
        layout: true,
        reason: raw.matched === false ? 'element_match_missing' : 'element_match_ambiguous',
        element: id,
        label,
        message: raw.matched === false
          ? `Element "${label}" could not be matched between baseline and build.`
          : `Element "${label}" match is ambiguous/not unique; cannot verify layout shift.`,
      });
      continue;
    }
    if (raw.measured === false) {
      blockers.push({
        code: 'layout_measurement_missing',
        layout: true,
        reason: 'layout_measurement_missing',
        element: id,
        label,
        message: `Layout measurement is missing for element "${label}".`,
      });
      continue;
    }
    const rects = elementRects(raw);
    if (!rects) {
      blockers.push({
        code: 'layout_measurement_missing',
        layout: true,
        reason: 'layout_measurement_missing',
        element: id,
        label,
        message: `Element "${label}" is missing a complete expected/actual rectangle measurement.`,
      });
      continue;
    }
    const pdx = Math.round(rects.shiftX);
    const pdy = Math.round(rects.shiftY);
    if (isOutsideImage(rects.expectedRect, expectedImage) || isOutsideImage(rects.actualRect, actualImage)) {
      blockers.push({
        code: 'layout_edge_unverified',
        layout: true,
        reason: 'edge_unverified',
        element: id,
        label,
        region: rects.expectedRect,
        message: `Element "${label}" rectangle is outside image bounds; edge/crop layout change is NOT VERIFIED.`,
      });
      continue;
    }
    elements.push({
      id,
      label,
      kind: String(raw.kind || raw.tag || 'element'),
      expectedRect: rects.expectedRect,
      actualRect: rects.actualRect,
      shiftX: rects.shiftX,
      shiftY: rects.shiftY,
      pixelShiftX: pdx,
      pixelShiftY: pdy,
      widthDelta: rects.widthDelta,
      heightDelta: rects.heightDelta,
      verified: false,
      status: 'NOT_VERIFIED',
      edgeTouched: touchesImageEdge(rects.expectedRect, expectedImage) || touchesImageEdge(rects.actualRect, actualImage),
      reason: null,
      firstMismatch: null,
    });
  }
  if (blockers.length) {
    return base('NOT_VERIFIED', blockers[0].reason || 'layout_measurement_missing', { differingPixels });
  }

  // Per-axis shift/size cap checks. Size changes are structural: only layout
  // position/spacing shifts with unchanged element size can be proven from a
  // pixel-for-pixel comparison without resizing.
  const deltaIssues = [];
  for (const element of elements) {
    const tooFar = Math.abs(element.shiftX) > cap + 1e-9
      || Math.abs(element.shiftY) > cap + 1e-9
      || Math.abs(element.widthDelta) > cap + 1e-9
      || Math.abs(element.heightDelta) > cap + 1e-9;
    if (tooFar) {
      element.status = 'FAIL';
      element.reason = 'layout_delta_exceeds_tolerance';
      const issue = {
        code: 'layout_delta_exceeds_tolerance',
        reason: 'layout_delta_exceeds_tolerance',
        element: element.id,
        label: element.label,
        region: element.actualRect,
        shiftX: element.shiftX,
        shiftY: element.shiftY,
        widthDelta: element.widthDelta,
        heightDelta: element.heightDelta,
        tolerancePx: cap,
        message: `Element "${element.label}" layout delta exceeds ${cap}px cap per axis (dx=${element.shiftX}px, dy=${element.shiftY}px, dw=${element.widthDelta}px, dh=${element.heightDelta}px).`,
      };
      deltaIssues.push(issue);
    }
  }
  if (deltaIssues.length) {
    issues.push(...deltaIssues.map((issue) => ({ category: 'fidelity', layout: true, ...issue })));
    return base('FAIL', 'layout_delta_exceeds_tolerance', {
      differingPixels,
      firstUnexplained: null,
      failingElement: deltaIssues[0].element,
      failingRegion: deltaIssues[0].region,
    });
  }
  const sizeBlockers = [];
  for (const element of elements) {
    if (element.widthDelta !== 0 || element.heightDelta !== 0) {
      element.status = 'NOT_VERIFIED';
      element.reason = 'size_change_unverified';
      sizeBlockers.push({
        code: 'layout_size_change_unverified',
        layout: true,
        reason: 'size_change_unverified',
        element: element.id,
        label: element.label,
        region: element.actualRect,
        widthDelta: element.widthDelta,
        heightDelta: element.heightDelta,
        message: `Element "${element.label}" changed size by dw=${element.widthDelta}px, dh=${element.heightDelta}px; stretch/resize layout change is NOT VERIFIED without resizing.`,
      });
    }
  }
  if (sizeBlockers.length) {
    blockers.push(...sizeBlockers);
    return base('NOT_VERIFIED', 'size_change_unverified', { differingPixels });
  }

  // Overlapping element boxes make pixel attribution ambiguous.
  for (let i = 0; i < elements.length; i += 1) {
    for (let j = i + 1; j < elements.length; j += 1) {
      const a = elements[i];
      const b = elements[j];
      const overlapExpected = rectsOverlap(a.expectedRect, b.expectedRect);
      const overlapActual = rectsOverlap(a.actualRect, b.actualRect);
      if (overlapExpected || overlapActual) {
        const region = overlapExpected
          ? intersectionRegion(a.expectedRect, b.expectedRect)
          : intersectionRegion(a.actualRect, b.actualRect);
        blockers.push({
          code: 'element_overlap_unverified',
          layout: true,
          reason: 'element_overlap_unverified',
          element: `${a.id} <> ${b.id}`,
          elements: [a.id, b.id],
          region,
          message: `Measured element regions overlap (${a.label} / ${b.label}); layering/overlap layout change is NOT VERIFIED.`,
        });
        for (const el of [a, b]) {
          el.status = 'NOT_VERIFIED';
          el.reason = 'element_overlap_unverified';
        }
      }
    }
  }
  if (blockers.length) {
    return base('NOT_VERIFIED', 'element_overlap_unverified', { differingPixels });
  }

  // Pixel verification against each matched element's measured per-axis shift.
  const width = expectedImage.width;
  const height = expectedImage.height;
  const covered = new Uint8Array(width * height);
  for (const element of elements) {
    const expBox = pixelBox(element.expectedRect, expectedImage);
    const actBox = pixelBox(element.actualRect, actualImage);
    if (expBox.width !== actBox.width || expBox.height !== actBox.height || expBox.width < 1 || expBox.height < 1) {
      blockers.push({
        code: 'layout_pixel_bounds_mismatch',
        layout: true,
        reason: 'edge_unverified',
        element: element.id,
        label: element.label,
        region: element.expectedRect,
        message: `Element "${element.label}" pixel box (${expBox.width}x${expBox.height}) does not match the live box (${actBox.width}x${actBox.height}) exactly; subpixel/edge case is NOT VERIFIED.`,
      });
      element.status = 'NOT_VERIFIED';
      element.reason = 'edge_unverified';
      return base('NOT_VERIFIED', 'edge_unverified', { differingPixels });
    }
    for (let y = expBox.y0; y < expBox.y1; y += 1) {
      for (let x = expBox.x0; x < expBox.x1; x += 1) covered[y * width + x] = 1;
    }
    for (let y = actBox.y0; y < actBox.y1; y += 1) {
      for (let x = actBox.x0; x < actBox.x1; x += 1) covered[y * width + x] = 1;
    }
    const pdx = element.pixelShiftX;
    const pdy = element.pixelShiftY;
    let hadDiff = false;
    // Whole element box must match after exactly the measured per-axis shift.
    for (let y = expBox.y0; y < expBox.y1; y += 1) {
      for (let x = expBox.x0; x < expBox.x1; x += 1) {
        const tx = x + pdx;
        const ty = y + pdy;
        if (tx < actBox.x0 || tx >= actBox.x1 || ty < actBox.y0 || ty >= actBox.y1) {
          blockers.push({
            code: 'layout_edge_unverified',
            layout: true,
            reason: 'edge_unverified',
            element: element.id,
            label: element.label,
            region: { x, y, width: 1, height: 1 },
            message: `Element "${element.label}" measured shift (${pdx},${pdy})px moves pixels outside the measured element box; edge/crop change is NOT VERIFIED.`,
          });
          element.status = 'NOT_VERIFIED';
          element.reason = 'edge_unverified';
          return base('NOT_VERIFIED', 'edge_unverified', { differingPixels });
        }
        const eo = (y * expectedImage.width + x) * 4;
        const ao = (ty * actualImage.width + tx) * 4;
        if (sameRgba(expectedImage.data, eo, actualImage.data, ao)) continue;
        hadDiff = true;
        element.status = 'FAIL';
        element.reason = 'element_content_mismatch';
        element.firstMismatch = {
          x,
          y,
          targetX: tx,
          targetY: ty,
          expected: pixelAt(expectedImage, x, y),
          actual: pixelAt(actualImage, tx, ty),
        };
        return failResult('element_content_mismatch', {
          code: 'layout_element_content_mismatch',
          element: element.id,
          label: element.label,
          region: { x, y, width: 1, height: 1 },
          targetRegion: { x: tx, y: ty, width: 1, height: 1 },
          measuredShift: { x: element.shiftX, y: element.shiftY },
          firstMismatch: element.firstMismatch,
          message: `Element "${element.label}" pixels do not match the whole-box shift (${element.shiftX}px, ${element.shiftY}px) at (${x},${y}) -> (${tx},${ty}); image/content/color/font change or shift/direction mismatch.`,
        }, { differingPixels });
      }
    }
    // Old-location strip exposed after the move must match adjacent baseline
    // background shifted by the same measured offset (no new content/size change).
    for (let y = expBox.y0; y < expBox.y1; y += 1) {
      for (let x = expBox.x0; x < expBox.x1; x += 1) {
        const inActualBox = x >= actBox.x0 && x < actBox.x1 && y >= actBox.y0 && y < actBox.y1;
        if (inActualBox) continue;
        const sx = x - pdx;
        const sy = y - pdy;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) {
          blockers.push({
            code: 'layout_edge_unverified',
            layout: true,
            reason: 'edge_unverified',
            element: element.id,
            label: element.label,
            region: { x, y, width: 1, height: 1 },
            message: `Element "${element.label}" exposed strip reaches image edge; edge/crop change is NOT VERIFIED.`,
          });
          element.status = 'NOT_VERIFIED';
          element.reason = 'edge_unverified';
          return base('NOT_VERIFIED', 'edge_unverified', { differingPixels });
        }
        const so = (sy * expectedImage.width + sx) * 4;
        const ao = (y * actualImage.width + x) * 4;
        if (sameRgba(expectedImage.data, so, actualImage.data, ao)) continue;
        hadDiff = true;
        element.status = 'FAIL';
        element.reason = 'element_content_mismatch';
        element.firstMismatch = {
          x,
          y,
          sourceX: sx,
          sourceY: sy,
          expected: pixelAt(expectedImage, sx, sy),
          actual: pixelAt(actualImage, x, y),
        };
        return failResult('element_content_mismatch', {
          code: 'layout_element_content_mismatch',
          element: element.id,
          label: element.label,
          region: { x, y, width: 1, height: 1 },
          targetRegion: { x: sx, y: sy, width: 1, height: 1 },
          measuredShift: { x: element.shiftX, y: element.shiftY },
          firstMismatch: element.firstMismatch,
          message: `Element "${element.label}" old-location strip at (${x},${y}) does not match shifted background/content; image/content change or shift/direction mismatch.`,
        }, { differingPixels });
      }
    }
    if (element.edgeTouched && hadDiff) {
      blockers.push({
        code: 'layout_edge_unverified',
        layout: true,
        reason: 'edge_unverified',
        element: element.id,
        label: element.label,
        region: element.actualRect,
        message: `Element "${element.label}" touches the image edge and changed; edge/crop layout change is NOT VERIFIED.`,
      });
      element.status = 'NOT_VERIFIED';
      element.reason = 'edge_unverified';
      return base('NOT_VERIFIED', 'edge_unverified', { differingPixels });
    }
    element.status = 'PASS';
    element.verified = true;
    element.reason = null;
    shiftsUsed.add(`${pdx},${pdy}`);
  }

  // Everything outside the measured element regions must be pixel-identical.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (covered[y * width + x]) continue;
      const o = (y * width + x) * 4;
      if (sameRgba(expectedImage.data, o, actualImage.data, o)) continue;
      const firstUnexplained = {
        x,
        y,
        kind: 'unmeasured_region_difference',
        expected: pixelAt(expectedImage, x, y),
        actual: pixelAt(actualImage, x, y),
      };
      return notVerifiedResult('unmeasured_difference', {
        code: 'layout_unmeasured_difference',
        element: null,
        region: { x, y, width: 1, height: 1 },
        firstMismatch: firstUnexplained,
        message: `Unmeasured pixel difference outside matched element regions at (${x},${y}); cannot attribute it to a measured element layout shift.`,
      }, { differingPixels, firstUnexplained, failingRegion: { x, y, width: 1, height: 1 } });
    }
  }

  const maxDeltaPx = Math.max(0, ...elements.flatMap((element) => [Math.abs(element.shiftX), Math.abs(element.shiftY)]));
  return base('PASS', 'layout_shift_only', {
    differingPixels,
    explainablePixels: differingPixels,
    maxDeltaPx,
  });
}
