import assert from 'node:assert/strict';
import test from 'node:test';
import { diffImages } from '../scripts/lib/pixel-diff.mjs';
import {
  buildViewportPlan,
  computeQaVerdict,
  evaluateLayoutMeasurements,
  resolveLayoutTolerancePx,
  LAYOUT_TOLERANCE_CAP_PX,
  QA_STATUS,
} from '../scripts/lib/qa-eval.mjs';

function baselineWith(viewports, sourceType = 'demo') {
  return {
    source: { type: sourceType },
    viewports: viewports.map((vp) => ({
      name: vp.name,
      width: vp.width,
      height: vp.height,
      sections: [{ index: 1, name: vp.name, rect: { height: 200 }, screenshot: { relativePath: 'screenshots/section.png' } }],
    })),
  };
}

function strictPixel(overrides = {}) {
  const expectedSize = overrides.expectedSize || { width: 100, height: 100 };
  return {
    expectedSize,
    actualSize: overrides.actualSize || expectedSize,
    sizeMatch: true,
    resized: false,
    threshold: 0,
    totalPixels: expectedSize.width * expectedSize.height,
    absoluteDiffPixels: 0,
    toleranceExceededPixels: 0,
    diffPixels: 0,
    matchPercent: 100,
    identical: true,
    ...overrides,
  };
}

function compareVp(overrides = {}) {
  return {
    name: 'desktop',
    role: 'compare',
    technicalStatus: 'PASS',
    technicalIssues: [],
    fidelityStatus: 'MATCH',
    fidelityIssues: [],
    fidelityBlockers: [],
    pixelPerfect: true,
    pixel: strictPixel(),
    ...overrides,
  };
}

function layoutVerified(overrides = {}) {
  const shiftX = overrides.shiftX ?? (overrides.maxDeltaPx === null ? 1 : overrides.maxDeltaPx ?? 1);
  const elements = overrides.elements || [{
    id: 'hero-title',
    label: 'Hero title',
    shiftX,
    shiftY: overrides.shiftY ?? 0,
    widthDelta: overrides.widthDelta ?? 0,
    heightDelta: overrides.heightDelta ?? 0,
    verified: true,
    status: 'PASS',
  }];
  return {
    verified: true,
    status: 'PASS',
    withinTolerance: true,
    onlyLayout: true,
    elementBased: true,
    elementsVerified: true,
    elements,
    blockers: [],
    issues: [],
    tolerancePx: LAYOUT_TOLERANCE_CAP_PX,
    capPx: LAYOUT_TOLERANCE_CAP_PX,
    maxDeltaPx: 1,
    pixelLayoutOnly: true,
    missingMeasurements: [],
    failures: [],
    sizeWithinTolerance: true,
    nonLayoutIssueCount: 0,
    ...overrides,
  };
}

function layoutElement(overrides = {}) {
  return {
    id: 'hero-title',
    label: 'Hero title',
    expectedRect: { x: 5, y: 5, width: 6, height: 4 },
    actualRect: { x: 6, y: 5, width: 6, height: 4 },
    ...overrides,
  };
}

function patternImage(width, height, rows) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const c = rows?.[y]?.[x] === '1' ? [0, 0, 0, 255] : [255, 255, 255, 255];
      const o = (y * width + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
    }
  }
  return { width, height, data };
}

function planForDesktop() {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  return buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
}

function layoutImage(width, height, rect, color = [255, 0, 0, 255]) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = rect && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      const c = inside ? color : [255, 255, 255, 255];
      const o = (y * width + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
    }
  }
  return { width, height, data };
}

test('identical baseline image and passing technical QA -> PASS with MATCH 100% for threshold=0 and threshold>0', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.viewports[0].role, 'compare');
  for (const threshold of [0, 1, 8]) {
    const verdict = computeQaVerdict({
      mode: plan.mode,
      globalBlockers: plan.globalBlockers,
      requiredCompareViewports: plan.requiredCompareViewports,
      viewports: [compareVp({ pixel: strictPixel({ threshold, toleranceExceededPixels: 0 }) })],
    });
    assert.equal(verdict.status, QA_STATUS.PASS);
    assert.equal(verdict.ok, true);
    assert.equal(verdict.verified, true);
    assert.equal(verdict.match100, true);
    assert.equal(verdict.statusLabel, 'ĐẠT (MATCH 100%)');
    assert.equal(verdict.exitCode, 0);
  }
});

test('1-unit difference at 1 pixel hidden by threshold=1 -> absolute count 1, tolerance 0, never PASS or 100%', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  const hiddenByTolerance = strictPixel({
    threshold: 1,
    totalPixels: 48,
    expectedSize: { width: 8, height: 6 },
    actualSize: { width: 8, height: 6 },
    absoluteDiffPixels: 1,
    toleranceExceededPixels: 0,
    diffPixels: 1,
    matchPercent: 97.9167,
    identical: false,
    regionAnalysis: {
      width: 8,
      height: 6,
      expectedSize: { width: 8, height: 6 },
      actualSize: { width: 8, height: 6 },
      sizeMatch: true,
      differingPixels: 1,
      insideDiffPixels: 1,
      outsideDiffPixels: 0,
      nonOverlapPixels: 0,
      regions: [{ x: 0, y: 0, width: 1, height: 1, pixelCount: 1, diffPixels: 1, inBounds: true }],
    },
  });
  assert.equal(hiddenByTolerance.absoluteDiffPixels, 1);
  assert.equal(hiddenByTolerance.toleranceExceededPixels, 0);
  const pixelIssue = {
    code: 'pixel_diff',
    property: 'pixelDiff',
    message: '1 of 48 pixel(s) differ by exact RGBA comparison (threshold 0); 0 above tolerance 1',
    deviation: '1 px absolute',
  };
  const input = {
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'DIFF',
      fidelityIssues: [pixelIssue],
      pixelPerfect: false,
      pixel: hiddenByTolerance,
    })],
  };
  const failed = computeQaVerdict(input);
  assert.equal(failed.status, QA_STATUS.FAIL);
  assert.equal(failed.ok, false);
  assert.equal(failed.match100, false);
  assert.equal(failed.exitCode, 2);

  // Even if a caller wrongly claims MATCH / pixelPerfect, pixel metrics prove a difference.
  const forced = computeQaVerdict({
    ...input,
    viewports: [compareVp({ pixelPerfect: true, fidelityStatus: 'MATCH', pixel: hiddenByTolerance })],
  });
  assert.notEqual(forced.status, QA_STATUS.PASS);
  assert.equal(forced.match100, false);

  // Only an explicit user-approved, region-bounded exception may downgrade to
  // PASS_WITH_EXCEPTIONS, still not 100%. The old wildcard/incomplete format is rejected.
  assert.throws(() => computeQaVerdict({
    ...input,
    exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'Font rendering difference approved by the user' }],
  }), /Invalid QA exception/i);
  const acceptedException = {
    viewport: 'desktop',
    code: 'pixel_diff',
    reason: 'Font rendering difference approved by the user',
    approvedBy: 'user',
    userMessage: 'Duyệt ngoại lệ font này',
    region: { x: 0, y: 0, width: 1, height: 1 },
    maxDiffPixels: 1,
  };
  const accepted = computeQaVerdict({
    ...input,
    exceptions: [acceptedException],
  });
  assert.equal(accepted.status, QA_STATUS.PASS_WITH_EXCEPTIONS);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.verified, true);
  assert.equal(accepted.match100, false);
  assert.equal(accepted.exitCode, 0);
  assert.equal(accepted.acceptedExceptions.length, 1);

  assert.equal(computeQaVerdict({
    ...input,
    viewports: [compareVp({
      fidelityStatus: 'DIFF',
      fidelityIssues: [pixelIssue],
      pixelPerfect: false,
      pixel: hiddenByTolerance,
      technicalStatus: 'FAIL',
      technicalIssues: [{ code: 'bad_link', message: 'placeholder' }],
    })],
    exceptions: [acceptedException],
  }).status, QA_STATUS.FAIL);
});

test('size mismatch is never MATCH 100%, even with a high threshold', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  const mismatched = strictPixel({
    threshold: 1000,
    expectedSize: { width: 8, height: 6 },
    actualSize: { width: 10, height: 6 },
    sizeMatch: false,
    totalPixels: 60,
    absoluteDiffPixels: 12,
    toleranceExceededPixels: 12,
    diffPixels: 12,
    matchPercent: 80,
    identical: false,
  });
  const pixelIssue = {
    code: 'pixel_diff',
    property: 'pixelDiff',
    message: '12 of 60 pixel(s) differ; image sizes do not match (not resized)',
    deviation: '12 px absolute',
  };
  const failed = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'DIFF',
      fidelityIssues: [pixelIssue],
      pixelPerfect: false,
      pixel: mismatched,
    })],
  });
  assert.equal(failed.status, QA_STATUS.FAIL);
  assert.equal(failed.match100, false);
  const forced = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({ pixelPerfect: true, fidelityStatus: 'MATCH', pixel: mismatched })],
  });
  assert.notEqual(forced.status, QA_STATUS.PASS);
  assert.equal(forced.match100, false);
});

test('technical QA FAIL blocks MATCH 100% even when pixels are identical', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      technicalStatus: 'FAIL',
      technicalIssues: [{ code: 'bad_link', category: 'technical', message: 'placeholder #' }],
    })],
  });
  assert.equal(verdict.technical, 'FAIL');
  assert.equal(verdict.status, QA_STATUS.FAIL);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.exitCode, 2);
});

test('MATCH 100% requires every required compare viewport to be actually compared', () => {
  const baseline = baselineWith([
    { name: 'desktop', width: 1920, height: 1080 },
    { name: 'mobile', width: 390, height: 844 },
  ]);
  const verdict = computeQaVerdict({
    mode: 'full',
    requiredCompareViewports: ['desktop', 'mobile'],
    viewports: [compareVp()],
  });
  assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.blockers.some((b) => b.code === 'baseline_viewport_not_tested' && b.viewport === 'mobile'), true);
});

test('wrong viewport size is NOT VERIFIED (never PASS)', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1440, height: 900 }],
    baseline,
  });
  assert.equal(plan.viewports[0].role, 'unverified');
  assert.equal(plan.viewports[0].blocker.code, 'viewport_size_mismatch');
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [compareVp({
      role: 'unverified',
      fidelityStatus: 'NOT_VERIFIED',
      fidelityBlockers: [plan.viewports[0].blocker],
      pixelPerfect: false,
    })],
  });
  assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.verified, false);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.exitCode, 3);
  assert.equal(verdict.blockers[0].code, 'viewport_size_mismatch');
});

test('missing baseline -> technical-only QA cannot be a passing result', () => {
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline: null,
  });
  assert.equal(plan.mode, 'technical-only');
  assert.equal(plan.viewports[0].role, 'technical-only');
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [{ name: 'desktop', role: 'technical-only', technicalStatus: 'PASS', technicalIssues: [], fidelityStatus: 'NOT_VERIFIED', fidelityIssues: [], fidelityBlockers: [], pixelPerfect: false }],
  });
  assert.equal(verdict.technical, 'PASS');
  assert.equal(verdict.fidelity, 'NOT_VERIFIED');
  assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.verified, false);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.exitCode, 3);
  assert.equal(verdict.blockers[0].code, 'no_baseline_supplied');

  const missingPlan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline: null,
    baselineMissing: true,
  });
  assert.equal(missingPlan.globalBlockers[0].code, 'baseline_missing');
});

test('wrong section (not found / baseline section unmatched) is NOT VERIFIED', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  for (const code of ['section_not_found', 'reference_section_unmatched']) {
    const verdict = computeQaVerdict({
      mode: plan.mode,
      globalBlockers: plan.globalBlockers,
      viewports: [compareVp({
        fidelityStatus: 'NOT_VERIFIED',
        fidelityBlockers: [{ code, message: code }],
        pixelPerfect: false,
        ...(code === 'section_not_found' ? { technicalStatus: 'NOT_VERIFIED' } : {}),
      })],
    });
    assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
    assert.equal(verdict.ok, false);
    assert.equal(verdict.blockers.some((b) => b.code === code), true);
  }
});

test('Figma desktop-only: tablet/mobile are responsive-only and do not fail for missing sample images', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1440, height: 900 }], 'figma');
  const requested = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ];
  const plan = buildViewportPlan({ requestedViewports: requested, baseline });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.viewports.find((v) => v.name === 'desktop').role, 'compare');
  assert.equal(plan.viewports.find((v) => v.name === 'tablet').role, 'responsive-only');
  assert.equal(plan.viewports.find((v) => v.name === 'mobile').role, 'responsive-only');
  assert.equal(plan.globalBlockers.length, 0);
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [
      compareVp({ name: 'desktop', pixelPerfect: true }),
      { name: 'tablet', role: 'responsive-only', technicalStatus: 'PASS', technicalIssues: [], fidelityStatus: 'NOT_VERIFIED', fidelityIssues: [], fidelityBlockers: [], pixelPerfect: false },
      { name: 'mobile', role: 'responsive-only', technicalStatus: 'PASS', technicalIssues: [], fidelityStatus: 'NOT_VERIFIED', fidelityIssues: [], fidelityBlockers: [], pixelPerfect: false },
    ],
  });
  assert.equal(verdict.status, QA_STATUS.PASS);
  assert.equal(verdict.match100, true);
  assert.equal(verdict.ok, true);

  const explicit = buildViewportPlan({
    requestedViewports: requested,
    baseline,
    declaredCompare: ['desktop'],
    declaredResponsive: ['tablet', 'mobile'],
  });
  assert.equal(explicit.viewports.find((v) => v.name === 'tablet').role, 'responsive-only');

  // A demo baseline with only desktop does not silently make tablet responsive-only.
  const demoDesktopOnly = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }], 'demo');
  const demoPlan = buildViewportPlan({ requestedViewports: requested, baseline: demoDesktopOnly });
  assert.equal(demoPlan.viewports.find((v) => v.name === 'tablet').role, 'unverified');
  assert.equal(demoPlan.viewports.find((v) => v.name === 'tablet').blocker.code, 'viewport_missing_in_baseline');
});

test('a baseline viewport omitted from the QA run leaves fidelity NOT VERIFIED', () => {
  const baseline = baselineWith([
    { name: 'desktop', width: 1920, height: 1080 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  assert.equal(plan.globalBlockers.some((b) => b.code === 'baseline_viewport_not_tested'), true);
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [compareVp()],
  });
  assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(verdict.ok, false);
});

test('1px and 2px element shifts in the measured direction -> PASS_WITHIN_TOLERANCE (ĐẠT TRONG DUNG SAI), never MATCH 100%', () => {
  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  for (const shift of [1, 2]) {
    const moved = layoutImage(20, 16, { x: 5 + shift, y: 5, w: 6, h: 4 });
    const elements = [layoutElement({
      expectedRect: { x: 5, y: 5, width: 6, height: 4 },
      actualRect: { x: 5 + shift, y: 5, width: 6, height: 4 },
    })];
    const pixel = diffImages(base, moved, { elements });
    assert.equal(pixel.identical, false);
    assert.equal(pixel.layoutAnalysis.layoutOnly, true);
    assert.equal(pixel.layoutAnalysis.elementBased, true);
    assert.equal(pixel.layoutAnalysis.elementsVerified, true);
    const verdict = computeQaVerdict({
      mode: plan.mode,
      globalBlockers: plan.globalBlockers,
      requiredCompareViewports: plan.requiredCompareViewports,
      viewports: [compareVp({
        fidelityStatus: 'WITHIN_TOLERANCE',
        pixelPerfect: false,
        pixel,
        layout: layoutVerified({ maxDeltaPx: shift, tolerancePx: 2 }),
      })],
    });
    assert.equal(verdict.status, QA_STATUS.PASS_WITHIN_TOLERANCE);
    assert.equal(verdict.status, QA_STATUS.PASS_WITH_TOLERANCE);
    assert.equal(verdict.statusLabel, 'ĐẠT TRONG DUNG SAI');
    assert.equal(verdict.ok, true);
    assert.equal(verdict.verified, true);
    assert.equal(verdict.match100, false);
    assert.equal(verdict.withinTolerance, true);
    assert.equal(verdict.fidelity, 'WITHIN_TOLERANCE');
    assert.equal(verdict.exitCode, 0);
    assert.equal(verdict.viewports[0].fidelityStatus, 'WITHIN_TOLERANCE');

    // Without an explicit layout object, element-based pixel layoutAnalysis is
    // still enough measurement to grant the <=2px layout tolerance.
    const inferred = computeQaVerdict({
      mode: plan.mode,
      globalBlockers: plan.globalBlockers,
      requiredCompareViewports: plan.requiredCompareViewports,
      viewports: [compareVp({
        fidelityStatus: 'WITHIN_TOLERANCE',
        pixelPerfect: false,
        pixel,
      })],
    });
    assert.equal(inferred.status, QA_STATUS.PASS_WITHIN_TOLERANCE);
    assert.equal(inferred.statusLabel, 'ĐẠT TRONG DUNG SAI');
    assert.equal(inferred.match100, false);
  }
});

test('layout tolerance above 2px or mismatched shift direction is rejected', () => {
  assert.equal(LAYOUT_TOLERANCE_CAP_PX, 2);
  assert.equal(resolveLayoutTolerancePx({ geometryPx: 4 }), 2);
  assert.equal(resolveLayoutTolerancePx({ layoutPx: 2 }), 2);
  const measurements = [
    { elementId: 'hero-title', property: 'positionY', deltaPx: 1.5 },
    { elementId: 'hero-title', property: 'height', deltaPx: 2 },
  ];
  const ok = evaluateLayoutMeasurements(measurements, 2);
  assert.equal(ok.verified, true);
  assert.equal(ok.maxDeltaPx, 2);
  const exceeded = evaluateLayoutMeasurements([{ elementId: 'hero-title', property: 'height', deltaPx: 3 }], 2);
  assert.equal(exceeded.verified, false);
  assert.equal(exceeded.failures.length, 1);

  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });

  // 3px shift: verifier reports FAIL and tolerance is not granted.
  const moved3 = layoutImage(20, 16, { x: 8, y: 5, w: 6, h: 4 });
  const elements3 = [layoutElement({ actualRect: { x: 8, y: 5, width: 6, height: 4 } })];
  const pixel3 = diffImages(base, moved3, { elements: elements3 });
  assert.equal(pixel3.layoutAnalysis.status, 'FAIL');
  const tooFar = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel: pixel3,
      layout: layoutVerified({ maxDeltaPx: 3 }),
    })],
  });
  assert.equal(tooFar.status, QA_STATUS.FAIL);
  assert.equal(tooFar.match100, false);
  assert.equal(tooFar.withinTolerance, false);
  assert.equal(tooFar.ok, false);

  // Direction mismatch: image moved left, measurement says it moved right.
  const movedLeft = layoutImage(20, 16, { x: 4, y: 5, w: 6, h: 4 });
  const pixelDirection = diffImages(base, movedLeft, { elements: [layoutElement()] });
  assert.notEqual(pixelDirection.layoutAnalysis.status, 'PASS');
  const direction = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel: pixelDirection,
      layout: layoutVerified({ maxDeltaPx: 1 }),
    })],
  });
  assert.equal(direction.ok, false);
  assert.equal(direction.withinTolerance, false);
  assert.equal(direction.match100, false);

  // Tolerance configured above the 2px cap is rejected.
  const moved1 = layoutImage(20, 16, { x: 6, y: 5, w: 6, h: 4 });
  const pixel1 = diffImages(base, moved1, { elements: [layoutElement()] });
  const capBypass = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel: pixel1,
      layout: layoutVerified({ tolerancePx: 4, maxDeltaPx: 2 }),
    })],
  });
  assert.equal(capBypass.ok, false);
  assert.equal(capBypass.withinTolerance, false);
  assert.equal(capBypass.match100, false);
});

test('repro 10001 -> 10011 through QA verdict synthesis: no tolerance, stationary content change is FAIL', () => {
  const plan = planForDesktop();
  const baseline = patternImage(7, 5, ['0000000', '0000000', '0100010', '0000000', '0000000']);
  const build = patternImage(7, 5, ['0000000', '0000000', '0100110', '0000000', '0000000']);

  // No element measurements: cannot be attributed to a layout shift -> NOT VERIFIED.
  const pixelNoMeasurement = diffImages(baseline, build);
  assert.equal(pixelNoMeasurement.layoutAnalysis.status, 'NOT_VERIFIED');
  const unverified = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'NOT_VERIFIED',
      pixelPerfect: false,
      pixel: pixelNoMeasurement,
    })],
  });
  assert.equal(unverified.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(unverified.ok, false);
  assert.equal(unverified.match100, false);
  assert.equal(unverified.withinTolerance, false);

  // Stationary element measurement: the added pixel is an image/content change -> FAIL.
  const stationary = [{
    id: 'row-label',
    label: 'row label',
    expectedRect: { x: 1, y: 2, width: 5, height: 1 },
    actualRect: { x: 1, y: 2, width: 5, height: 1 },
  }];
  const pixelStationary = diffImages(baseline, build, { elements: stationary });
  assert.equal(pixelStationary.layoutAnalysis.status, 'FAIL');
  assert.equal(pixelStationary.layoutAnalysis.reason, 'element_content_mismatch');
  const failed = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel: pixelStationary,
      layout: layoutVerified({
        maxDeltaPx: 0,
        elements: [{
          id: 'row-label',
          label: 'row label',
          shiftX: 0,
          shiftY: 0,
          widthDelta: 0,
          heightDelta: 0,
          verified: true,
          status: 'PASS',
        }],
      }),
    })],
  });
  assert.equal(failed.status, QA_STATUS.FAIL);
  assert.equal(failed.ok, false);
  assert.equal(failed.match100, false);
  assert.equal(failed.withinTolerance, false);
});

test('1px valid shift of one element does not explain another element changing shape/color -> FAIL', () => {
  const plan = planForDesktop();
  const make = (aX, bColor) => {
    const data = Buffer.alloc(20 * 16 * 4);
    for (let i = 0; i < 20 * 16; i += 1) {
      data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; data[i * 4 + 3] = 255;
    }
    const paint = (x0, y0, w, h, c) => {
      for (let y = y0; y < y0 + h; y += 1) {
        for (let x = x0; x < x0 + w; x += 1) {
          const o = (y * 20 + x) * 4;
          data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
        }
      }
    };
    paint(aX, 5, 3, 3, [255, 0, 0, 255]);
    paint(12, 5, 3, 3, bColor);
    return { width: 20, height: 16, data };
  };
  const base = make(5, [0, 0, 255, 255]);
  const actual = make(6, [0, 200, 0, 255]);
  const elements = [
    { id: 'A', label: 'A', expectedRect: { x: 5, y: 5, width: 3, height: 3 }, actualRect: { x: 6, y: 5, width: 3, height: 3 } },
    { id: 'B', label: 'B', expectedRect: { x: 12, y: 5, width: 3, height: 3 }, actualRect: { x: 12, y: 5, width: 3, height: 3 } },
  ];
  const pixel = diffImages(base, actual, { elements });
  assert.equal(pixel.layoutAnalysis.status, 'FAIL');
  assert.ok(pixel.layoutAnalysis.issues.some((issue) => issue.element === 'B'));
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel,
      layout: layoutVerified({
        maxDeltaPx: 1,
        elements: [
          { id: 'A', label: 'A', shiftX: 1, shiftY: 0, widthDelta: 0, heightDelta: 0, verified: true, status: 'PASS' },
          { id: 'B', label: 'B', shiftX: 0, shiftY: 0, widthDelta: 0, heightDelta: 0, verified: true, status: 'PASS' },
        ],
      }),
    })],
  });
  assert.equal(verdict.status, QA_STATUS.FAIL);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.withinTolerance, false);
  assert.equal(verdict.viewports[0].layoutVerified, false);
});

test('1px layout offset with color change or non-layout issue is not accepted', () => {
  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const recolored = layoutImage(20, 16, { x: 6, y: 5, w: 6, h: 4 }, [0, 0, 255, 255]);
  const pixel = diffImages(base, recolored, { elements: [layoutElement()] });
  assert.equal(pixel.layoutAnalysis.layoutOnly, false);
  assert.equal(pixel.layoutAnalysis.status, 'FAIL');
  assert.equal(pixel.layoutAnalysis.reason, 'element_content_mismatch');

  // Even if a caller claims layout verification, pixel analysis proving a non-layout change blocks it.
  const forced = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel,
      layout: layoutVerified({ maxDeltaPx: 1 }),
    })],
  });
  assert.equal(forced.status, QA_STATUS.FAIL);
  assert.equal(forced.ok, false);
  assert.equal(forced.match100, false);
  assert.equal(forced.withinTolerance, false);

  const pixelOnly = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel,
    })],
  });
  assert.equal(pixelOnly.status, QA_STATUS.FAIL);
  assert.equal(pixelOnly.ok, false);
  assert.equal(pixelOnly.match100, false);
  assert.equal(pixelOnly.withinTolerance, false);

  const styleIssue = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'DIFF',
      fidelityIssues: [{ code: 'reference_style_mismatch', property: 'color', message: 'color changed', deviation: 'rgb(0,0,255)' }],
      pixelPerfect: false,
      pixel: diffImages(base, layoutImage(20, 16, { x: 6, y: 5, w: 6, h: 4 }), { elements: [layoutElement()] }),
      layout: layoutVerified({ maxDeltaPx: 1 }),
    })],
  });
  assert.equal(styleIssue.status, QA_STATUS.FAIL);
  assert.equal(styleIssue.match100, false);
  assert.equal(styleIssue.withinTolerance, false);
});

test('missing geometry baseline, ambiguous match, or missing measurement for the region -> NOT VERIFIED, never tolerance', () => {
  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const moved = layoutImage(20, 16, { x: 6, y: 5, w: 6, h: 4 });
  const pixelNoElements = diffImages(base, moved);
  assert.equal(pixelNoElements.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(pixelNoElements.layoutAnalysis.reason, 'layout_measurement_missing');

  const noMeasurement = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'NOT_VERIFIED',
      pixelPerfect: false,
      pixel: pixelNoElements,
    })],
  });
  assert.equal(noMeasurement.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(noMeasurement.ok, false);
  assert.equal(noMeasurement.match100, false);
  assert.equal(noMeasurement.withinTolerance, false);
  assert.equal(noMeasurement.exitCode, 3);

  // Plain pixel without layoutAnalysis is not enough either.
  const plainPixel = { ...diffImages(base, moved, { elements: [layoutElement()] }) };
  delete plainPixel.layoutAnalysis;
  delete plainPixel.layoutOnly;
  const noLayout = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({ fidelityStatus: 'DIFF', pixelPerfect: false, pixel: plainPixel })],
  });
  assert.equal(noLayout.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(noLayout.ok, false);
  assert.equal(noLayout.match100, false);
  assert.equal(noLayout.withinTolerance, false);

  // Geometry measurement missing max delta / position in layout object.
  const pixelValid = diffImages(base, moved, { elements: [layoutElement()] });
  const missingDelta = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel: pixelValid,
      layout: layoutVerified({ maxDeltaPx: null }),
    })],
  });
  assert.equal(missingDelta.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(missingDelta.ok, false);
  assert.equal(missingDelta.match100, false);
  assert.equal(missingDelta.withinTolerance, false);

  // Ambiguous element match blocker with element/region details passes through.
  const ambiguous = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'NOT_VERIFIED',
      fidelityBlockers: [{
        code: 'element_match_ambiguous',
        reason: 'element_match_ambiguous',
        element: 'text:h2|same heading',
        region: { x: 10, y: 20, width: 80, height: 30 },
        message: 'Element match is ambiguous for "same heading".',
      }],
      pixelPerfect: false,
      pixel: pixelNoElements,
      layout: layoutVerified({
        verified: false,
        status: 'NOT_VERIFIED',
        withinTolerance: false,
        maxDeltaPx: null,
        missingMeasurements: [{ elementId: 'text:h2|same heading', reason: 'element_match_ambiguous', property: 'elementMatch' }],
      }),
    })],
  });
  assert.equal(ambiguous.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.match100, false);
  assert.equal(ambiguous.withinTolerance, false);
  assert.equal(ambiguous.blockers[0].code, 'element_match_ambiguous');
  assert.equal(ambiguous.blockers[0].element, 'text:h2|same heading');
  assert.deepEqual(ambiguous.blockers[0].region, { x: 10, y: 20, width: 80, height: 30 });

  // Missing measurement for the correct region (element exists elsewhere).
  const pixelResidue = diffImages(base, moved, {
    elements: [{
      id: 'other-element',
      label: 'Other element',
      expectedRect: { x: 14, y: 10, width: 3, height: 3 },
      actualRect: { x: 14, y: 10, width: 3, height: 3 },
    }],
  });
  assert.equal(pixelResidue.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(pixelResidue.layoutAnalysis.reason, 'unmeasured_difference');
  assert.equal(pixelResidue.layoutAnalysis.firstUnexplained.x, 5);
  assert.equal(pixelResidue.layoutAnalysis.firstUnexplained.y, 5);
  const residue = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'NOT_VERIFIED',
      pixelPerfect: false,
      pixel: pixelResidue,
    })],
  });
  assert.equal(residue.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(residue.ok, false);
  assert.equal(residue.match100, false);
});

test('size/stretch change stays NOT VERIFIED in QA verdict synthesis', () => {
  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const wider = layoutImage(20, 16, { x: 5, y: 5, w: 7, h: 4 });
  const pixel = diffImages(base, wider, {
    elements: [layoutElement({
      expectedRect: { x: 5, y: 5, width: 6, height: 4 },
      actualRect: { x: 5, y: 5, width: 7, height: 4 },
    })],
  });
  assert.equal(pixel.layoutAnalysis.status, 'NOT_VERIFIED');
  assert.equal(pixel.layoutAnalysis.reason, 'size_change_unverified');
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      fidelityStatus: 'NOT_VERIFIED',
      fidelityBlockers: pixel.layoutAnalysis.blockers,
      pixelPerfect: false,
      pixel,
      layout: layoutVerified({ verified: false, status: 'NOT_VERIFIED', withinTolerance: false, maxDeltaPx: 0 }),
    })],
  });
  assert.equal(verdict.status, QA_STATUS.NOT_VERIFIED);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.match100, false);
  assert.equal(verdict.withinTolerance, false);
});

test('technical QA FAIL blocks tolerance and MATCH 100%', () => {
  const plan = planForDesktop();
  const base = layoutImage(20, 16, { x: 5, y: 5, w: 6, h: 4 });
  const moved = layoutImage(20, 16, { x: 6, y: 5, w: 6, h: 4 });
  const pixel = diffImages(base, moved, { elements: [layoutElement()] });
  const technicalFail = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: [compareVp({
      technicalStatus: 'FAIL',
      technicalIssues: [{ code: 'bad_link', category: 'technical', message: 'placeholder' }],
      fidelityStatus: 'WITHIN_TOLERANCE',
      pixelPerfect: false,
      pixel,
      layout: layoutVerified({ maxDeltaPx: 1 }),
    })],
  });
  assert.equal(technicalFail.status, QA_STATUS.FAIL);
  assert.equal(technicalFail.match100, false);
  assert.equal(technicalFail.withinTolerance, false);
});
