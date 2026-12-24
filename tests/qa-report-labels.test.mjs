import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildQaHtml } from '../scripts/lib/qa.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(__dirname, '..', 'scripts', 'leo.mjs');

function onePixelReport(overrides = {}) {
  const pixel = {
    width: 8,
    height: 6,
    expectedSize: { width: 8, height: 6 },
    actualSize: { width: 8, height: 6 },
    sizeMatch: true,
    resized: false,
    threshold: 1,
    totalPixels: 48,
    absoluteDiffPixels: 1,
    absoluteOverlapDiffPixels: 1,
    nonOverlapPixels: 0,
    toleranceExceededPixels: 0,
    overlapToleranceExceededPixels: 0,
    diffPixels: 1,
    overlapDiffPixels: 1,
    diffRatio: 1 / 48,
    matchPercent: 97.9167,
    identical: false,
    artifacts: null,
  };
  const issue = {
    viewport: 'desktop',
    code: 'pixel_diff',
    category: 'fidelity',
    property: 'pixelDiff',
    message: '1 of 48 pixel(s) differ by exact RGBA comparison (threshold 0; 97.9167% exact match); 0 pixel(s) above tolerance 1.',
  };
  const attributeTable = [{
    viewport: 'desktop',
    text: '(section image)',
    tag: 'pixel',
    property: 'pixelDiff',
    expected: '0 px absolute (threshold 0, 100% exact)',
    actual: '1 px absolute (97.9167% exact); 0 px above tolerance (threshold 1)',
    deviation: '1 px absolute',
    pass: false,
    code: 'pixel_diff',
    accepted: false,
  }];
  return {
    schemaVersion: 2,
    kind: 'leo-ui-kit.qa-report',
    generatedAt: '2026-12-24T00:00:00.000Z',
    mode: 'full',
    ok: false,
    verified: false,
    match100: false,
    statusLabel: 'KHÔNG ĐẠT',
    url: 'https://example.test/',
    selector: 'section.hero',
    summary: {
      status: 'FAIL',
      statusLabel: 'KHÔNG ĐẠT',
      technical: 'PASS',
      fidelity: 'FAIL',
      match100: false,
      issues: 1,
      warnings: 0,
      blockers: 0,
      acceptedExceptions: 0,
      viewports: [{ name: 'desktop', width: 8, height: 6, role: 'compare', technical: 'PASS', fidelity: 'DIFF', issues: 1, warnings: 0 }],
    },
    fidelity: {
      status: 'FAIL',
      match100: false,
      blockers: [],
      acceptedExceptions: [],
      attributeTable,
      viewports: [{ name: 'desktop', pixel, artifacts: null, issues: [issue], acceptedIssues: [], blockers: [], attributeTable, warnings: [] }],
    },
    viewports: [{
      name: 'desktop',
      width: 8,
      height: 6,
      url: 'https://example.test/',
      selector: 'section.hero',
      role: 'compare',
      screenshot: {
        full: { relativePath: 'screenshots/desktop-full.png' },
        section: { relativePath: 'screenshots/desktop-section.png' },
      },
      technical: { status: 'PASS', issues: [] },
      fidelity: {
        status: 'DIFF',
        pixel,
        pixelPerfect: false,
        artifacts: null,
        issues: [issue],
        acceptedIssues: [],
        blockers: [],
        attributeTable,
        warnings: [],
      },
      interactions: [],
      issues: [issue],
      warnings: [],
    }],
    issues: [issue],
    warnings: [],
    ...overrides,
  };
}

test('HTML report states absolute vs tolerance counts and never shows MATCH 100% YES when match100=false', () => {
  const html = buildQaHtml(onePixelReport(), '.');
  assert.match(html, /Absolute differing pixels \(exact RGBA, threshold 0, includes non-overlap\): <strong>1<\/strong> \/ 48/);
  assert.match(html, /Pixels above tolerance \(--pixel-threshold 1\): <strong>0<\/strong>/);
  assert.match(html, /MATCH 100%:[\s\S]*?>NO</);
  assert.doesNotMatch(html, /MATCH 100%:[\s\S]*?>YES</);
  assert.match(html, /same size: <strong>yes<\/strong>/);
  assert.match(html, /identical: <strong>no<\/strong>/);
});

test('HTML report does not keep a MATCH 100% status label when match100 is false', () => {
  const inconsistent = onePixelReport({
    ok: true,
    verified: true,
    match100: false,
    statusLabel: 'ĐẠT (MATCH 100%)',
    summary: {
      ...onePixelReport().summary,
      status: 'PASS',
      statusLabel: 'ĐẠT (MATCH 100%)',
      fidelity: 'PASS',
      issues: 0,
    },
  });
  const html = buildQaHtml(inconsistent, '.');
  assert.doesNotMatch(html, /ĐẠT \(MATCH 100%\)/);
  assert.match(html, /MATCH 100%:[\s\S]*?>NO</);
});

test('HTML report labels accepted pixel differences as PASS_WITH_EXCEPTIONS, not 100%', () => {
  const report = onePixelReport();
  const issue = report.issues[0];
  const accepted = { ...issue, accepted: true, exception: { reason: 'approved by user', approvedBy: 'user' } };
  report.match100 = false;
  report.summary = { ...report.summary, status: 'PASS_WITH_EXCEPTIONS', statusLabel: 'ĐẠT CÓ NGOẠI LỆ', fidelity: 'PASS_WITH_EXCEPTIONS', acceptedExceptions: 1 };
  report.fidelity.acceptedExceptions = [accepted];
  report.fidelity.attributeTable = [{ ...report.fidelity.attributeTable[0], accepted: true, exception: accepted.exception }];
  report.viewports[0].fidelity.attributeTable = report.fidelity.attributeTable;
  report.viewports[0].fidelity.acceptedIssues = [accepted];
  const html = buildQaHtml(report, '.');
  assert.match(html, /PASS_WITH_EXCEPTIONS \(ngoại lệ: approved by user\)/);
  assert.match(html, /MATCH 100%:[\s\S]*?>NO</);
  assert.doesNotMatch(html, /MATCH 100%:[\s\S]*?>YES</);
});

test('CLI qa report prints absolute vs tolerance pixel counts and MATCH 100%: NO', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-report-'));
  try {
    fs.writeFileSync(path.join(dir, '.leo-ui-kit.json'), JSON.stringify({ schemaVersion: 1, theme: 'demo_theme' }));
    const reportPath = path.join(dir, 'qa-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(onePixelReport(), null, 2));
    const result = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', reportPath, '--config', path.join(dir, '.leo-ui-kit.json')], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 2, result.stderr || result.stdout);
    assert.match(result.stdout, /QA FAIL/);
    assert.match(result.stdout, /MATCH 100%: NO/);
    assert.doesNotMatch(result.stdout, /MATCH 100%: YES/);
    assert.match(result.stdout, /pixels\[desktop\]: absolute diff 1\/48 px \(RGBA threshold 0\), above tolerance 0 px \(threshold 1\)/);

    const inconsistent = onePixelReport({
      ok: true,
      verified: true,
      match100: false,
      statusLabel: 'ĐẠT (MATCH 100%)',
      summary: {
        ...onePixelReport().summary,
        status: 'PASS',
        statusLabel: 'ĐẠT (MATCH 100%)',
        fidelity: 'PASS',
        issues: 0,
      },
    });
    const inconsistentPath = path.join(dir, 'qa-report-inconsistent.json');
    fs.writeFileSync(inconsistentPath, JSON.stringify(inconsistent, null, 2));
    const result2 = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', inconsistentPath, '--config', path.join(dir, '.leo-ui-kit.json')], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result2.status, 0, result2.stderr || result2.stdout);
    assert.match(result2.stdout, /QA PASS \(ĐẠT\)/);
    assert.doesNotMatch(result2.stdout, /ĐẠT \(MATCH 100%\)/);
    assert.match(result2.stdout, /MATCH 100%: NO/);
    assert.doesNotMatch(result2.stdout, /MATCH 100%: YES/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function withinToleranceReport() {
  const pixel = {
    width: 20,
    height: 16,
    expectedSize: { width: 20, height: 16 },
    actualSize: { width: 20, height: 16 },
    sizeMatch: true,
    resized: false,
    threshold: 0,
    totalPixels: 320,
    absoluteDiffPixels: 8,
    absoluteOverlapDiffPixels: 8,
    nonOverlapPixels: 0,
    toleranceExceededPixels: 8,
    overlapToleranceExceededPixels: 8,
    diffPixels: 8,
    overlapDiffPixels: 8,
    diffRatio: 8 / 320,
    matchPercent: 97.5,
    identical: false,
    layoutOnly: true,
    layoutAnalysis: {
      status: 'PASS',
      applicable: true,
      verified: true,
      layoutOnly: true,
      elementBased: true,
      elementsVerified: true,
      elements: [{ id: 'hero-title', label: 'Hero title', shiftX: 1, shiftY: 0, widthDelta: 0, heightDelta: 0, verified: true, status: 'PASS' }],
      blockers: [],
      issues: [],
      identical: false,
      sameSize: true,
      sizeWithinTolerance: true,
      sizeDeltaPx: 0,
      widthDelta: 0,
      heightDelta: 0,
      maxShiftPx: 2,
      reason: 'layout_shift_only',
      shiftsUsed: ['1,0'],
      explainablePixels: 8,
      differingPixels: 8,
      firstUnexplained: null,
    },
    artifacts: null,
  };
  const layout = {
    verified: true,
    status: 'PASS',
    withinTolerance: true,
    onlyLayout: true,
    elementBased: true,
    elementsVerified: true,
    elements: [{ id: 'hero-title', label: 'Hero title', shiftX: 1, shiftY: 0, widthDelta: 0, heightDelta: 0, verified: true, status: 'PASS' }],
    blockers: [],
    issues: [],
    reason: 'layout_shift_only',
    tolerancePx: 2,
    capPx: 2,
    maxDeltaPx: 1.5,
    measuredCount: 4,
    missingMeasurements: [],
    failures: [],
    pixelLayoutOnly: true,
    sizeWithinTolerance: true,
    nonLayoutIssueCount: 0,
  };
  const attributeTable = [{
    viewport: 'desktop',
    text: '(section image)',
    tag: 'pixel',
    property: 'pixelDiff',
    expected: '0 px absolute (threshold 0, 100% exact)',
    actual: '8 px absolute (97.5% exact); layout-only shift verified <= 2px (max measured delta 1.5px)',
    deviation: '8 px absolute (layout-only <= 1.5px)',
    pass: true,
    code: null,
    withinTolerance: true,
    layout: true,
  }];
  return {
    schemaVersion: 2,
    kind: 'leo-ui-kit.qa-report',
    generatedAt: '2026-12-24T00:00:00.000Z',
    mode: 'full',
    ok: true,
    verified: true,
    match100: false,
    withinTolerance: true,
    statusLabel: 'ĐẠT TRONG DUNG SAI',
    url: 'https://example.test/',
    selector: 'section.hero',
    summary: {
      status: 'PASS_WITHIN_TOLERANCE',
      statusLabel: 'ĐẠT TRONG DUNG SAI',
      technical: 'PASS',
      fidelity: 'WITHIN_TOLERANCE',
      match100: false,
      withinTolerance: true,
      layoutTolerancePx: 2,
      layoutToleranceCapPx: 2,
      issues: 0,
      warnings: 0,
      blockers: 0,
      acceptedExceptions: 0,
      viewports: [{ name: 'desktop', width: 100, height: 100, role: 'compare', technical: 'PASS', fidelity: 'WITHIN_TOLERANCE', issues: 0, warnings: 0 }],
    },
    fidelity: {
      status: 'WITHIN_TOLERANCE',
      match100: false,
      withinTolerance: true,
      layoutTolerance: { tolerancePx: 2, capPx: 2, appliesTo: ['position', 'size', 'spacing'] },
      blockers: [],
      acceptedExceptions: [],
      attributeTable,
      viewports: [{ name: 'desktop', pixel, layout, withinTolerance: true, artifacts: null, issues: [], acceptedIssues: [], blockers: [], attributeTable, warnings: [] }],
    },
    viewports: [{
      name: 'desktop',
      width: 100,
      height: 100,
      url: 'https://example.test/',
      selector: 'section.hero',
      role: 'compare',
      screenshot: {
        full: { relativePath: 'screenshots/desktop-full.png' },
        section: { relativePath: 'screenshots/desktop-section.png' },
      },
      technical: { status: 'PASS', issues: [] },
      fidelity: {
        status: 'WITHIN_TOLERANCE',
        pixel,
        pixelPerfect: false,
        layout,
        withinTolerance: true,
        artifacts: null,
        issues: [],
        acceptedIssues: [],
        blockers: [],
        attributeTable,
        warnings: [],
      },
      interactions: [],
      issues: [],
      warnings: [],
    }],
    issues: [],
    warnings: [],
  };
}

test('HTML report shows ĐẠT TRONG DUNG SAI for verified 1-2px layout-only differences, not MATCH 100%', () => {
  const html = buildQaHtml(withinToleranceReport(), '.');
  assert.match(html, /PASS_WITHIN_TOLERANCE/);
  assert.match(html, /ĐẠT TRONG DUNG SAI/);
  assert.match(html, /MATCH 100%:[\s\S]*?>NO</);
  assert.doesNotMatch(html, /MATCH 100%:[\s\S]*?>YES</);
  assert.match(html, /Within tolerance \(2px layout\):[\s\S]*?>YES \(ĐẠT TRONG DUNG SAI\)</);
  assert.match(html, /Layout tolerance: tolerance <strong>2px<\/strong> \(cap 2px\), max measured delta <strong>1\.5px<\/strong>.*verified: <strong>yes<\/strong>/);
  assert.match(html, /PASS_WITHIN_TOLERANCE \(ĐẠT TRONG DUNG SAI\)/);
  assert.match(html, /element-based: <strong>yes<\/strong>, elements verified: <strong>1\/1<\/strong>/);
});

test('CLI qa report shows ĐẠT TRONG DUNG SAI and MATCH 100%: NO for layout-only tolerance', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-tolerance-'));
  try {
    fs.writeFileSync(path.join(dir, '.leo-ui-kit.json'), JSON.stringify({ schemaVersion: 1, theme: 'demo_theme' }));
    const reportPath = path.join(dir, 'qa-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(withinToleranceReport(), null, 2));
    const result = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', reportPath, '--config', path.join(dir, '.leo-ui-kit.json')], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /QA PASS_WITHIN_TOLERANCE \(ĐẠT TRONG DUNG SAI\)/);
    assert.match(result.stdout, /MATCH 100%: NO, within tolerance: YES/);
    assert.match(result.stdout, /layout\[desktop\]: verified yes, tolerance 2px \(cap 2px\), max delta 1\.5px, only layout yes, pixel layout-only yes, element-based yes, elements verified 1\/1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function notVerifiedLayoutBlockerReport() {
  const blocker = {
    viewport: 'desktop',
    code: 'element_match_ambiguous',
    reason: 'element_match_ambiguous',
    element: 'text:h2|same heading',
    region: { x: 10, y: 20, width: 80, height: 30 },
    message: 'Element match is ambiguous for "same heading"; cannot verify layout shift.',
  };
  const base = onePixelReport({
    ok: false,
    verified: false,
    match100: false,
    statusLabel: 'CHƯA XÁC MINH',
    summary: {
      ...onePixelReport().summary,
      status: 'NOT_VERIFIED',
      statusLabel: 'CHƯA XÁC MINH',
      fidelity: 'NOT_VERIFIED',
      issues: 0,
      blockers: 1,
    },
    issues: [],
  });
  base.fidelity = {
    ...base.fidelity,
    status: 'NOT_VERIFIED',
    blockers: [blocker],
    attributeTable: [],
  };
  base.viewports[0] = {
    ...base.viewports[0],
    issues: [],
    fidelity: {
      ...base.viewports[0].fidelity,
      status: 'NOT_VERIFIED',
      issues: [],
      blockers: [blocker],
      attributeTable: [],
    },
  };
  return base;
}

test('HTML report shows blocker reason with element and region when available', () => {
  const html = buildQaHtml(notVerifiedLayoutBlockerReport(), '.');
  assert.match(html, /Verification blockers \(NOT VERIFIED\)/);
  assert.match(html, /<th>Reason<\/th><th>Element<\/th><th>Region<\/th>/);
  assert.match(html, /element_match_ambiguous/);
  assert.match(html, /text:h2\|same heading/);
  assert.match(html, /x=10, y=20, 80x30/);
  assert.match(html, /Element match is ambiguous for &quot;same heading&quot;/);
});

test('CLI qa report prints blocker reason with element and region and exits NOT VERIFIED', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-blocker-'));
  try {
    fs.writeFileSync(path.join(dir, '.leo-ui-kit.json'), JSON.stringify({ schemaVersion: 1, theme: 'demo_theme' }));
    const reportPath = path.join(dir, 'qa-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(notVerifiedLayoutBlockerReport(), null, 2));
    const result = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', reportPath, '--config', path.join(dir, '.leo-ui-kit.json')], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 3, result.stderr || result.stdout);
    assert.match(result.stdout, /QA NOT_VERIFIED \(CHƯA XÁC MINH\)/);
    assert.match(result.stdout, /\[BLOCKER\]\[desktop\] element_match_ambiguous/);
    assert.match(result.stdout, /reason=element_match_ambiguous; element=text:h2\|same heading; region=x=10,y=20,80x30/);
    assert.match(result.stdout, /Element match is ambiguous for "same heading"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
