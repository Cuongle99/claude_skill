import assert from 'node:assert/strict';
import test from 'node:test';
import { buildViewportPlan, computeQaVerdict, QA_STATUS } from '../scripts/lib/qa-eval.mjs';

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

  // Only an explicit user-approved exception may downgrade to PASS_WITH_EXCEPTIONS, still not 100%.
  const accepted = computeQaVerdict({
    ...input,
    exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'Font rendering difference approved by the user' }],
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
    exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'approved' }],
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
