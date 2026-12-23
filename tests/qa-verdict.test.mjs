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
    ...overrides,
  };
}

test('identical baseline image and passing technical QA -> PASS with MATCH 100%', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.viewports[0].role, 'compare');
  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [compareVp()],
  });
  assert.equal(verdict.status, QA_STATUS.PASS);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.verified, true);
  assert.equal(verdict.match100, true);
  assert.equal(verdict.exitCode, 0);
});

test('one differing pixel -> FAIL (not 100%); user-approved exception -> PASS_WITH_EXCEPTIONS, never 100%', () => {
  const baseline = baselineWith([{ name: 'desktop', width: 1920, height: 1080 }]);
  const plan = buildViewportPlan({
    requestedViewports: [{ name: 'desktop', width: 1920, height: 1080 }],
    baseline,
  });
  const pixelIssue = { code: 'pixel_diff', property: 'pixelDiff', message: '1 of 2073600 pixel(s) differ', deviation: '1 px' };
  const baseInput = {
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    viewports: [compareVp({ fidelityStatus: 'DIFF', fidelityIssues: [pixelIssue], pixelPerfect: false })],
  };
  const failed = computeQaVerdict(baseInput);
  assert.equal(failed.status, QA_STATUS.FAIL);
  assert.equal(failed.ok, false);
  assert.equal(failed.match100, false);
  assert.equal(failed.exitCode, 2);

  const accepted = computeQaVerdict({
    ...baseInput,
    exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'Font rendering difference approved by the user' }],
  });
  assert.equal(accepted.status, QA_STATUS.PASS_WITH_EXCEPTIONS);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.verified, true);
  assert.equal(accepted.match100, false);
  assert.equal(accepted.exitCode, 0);
  assert.equal(accepted.acceptedExceptions.length, 1);

  assert.equal(computeQaVerdict({
    ...baseInput,
    viewports: [compareVp({ fidelityStatus: 'DIFF', fidelityIssues: [pixelIssue], pixelPerfect: false, technicalStatus: 'FAIL', technicalIssues: [{ code: 'bad_link', message: 'placeholder' }] })],
    exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'approved' }],
  }).status, QA_STATUS.FAIL);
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
