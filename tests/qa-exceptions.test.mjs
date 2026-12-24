import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  analyzeRegionDiff,
  diffImages,
} from '../scripts/lib/pixel-diff.mjs';
import {
  computeQaVerdict,
  normalizeExceptions,
  QA_STATUS,
} from '../scripts/lib/qa-eval.mjs';
import { buildQaHtml } from '../scripts/lib/qa.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(__dirname, '..', 'scripts', 'leo.mjs');

function solidImage(width, height, color = [255, 255, 255, 255]) {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    data[o] = color[0]; data[o + 1] = color[1]; data[o + 2] = color[2]; data[o + 3] = color[3];
  }
  return { width, height, data };
}

function paintRect(image, rect, color) {
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
      const o = (y * image.width + x) * 4;
      image.data[o] = color[0]; image.data[o + 1] = color[1]; image.data[o + 2] = color[2]; image.data[o + 3] = color[3];
    }
  }
  return image;
}

function baseException(overrides = {}) {
  return {
    viewport: 'desktop',
    code: 'pixel_diff',
    reason: 'Approved rendering difference',
    approvedBy: 'user',
    userMessage: 'Duyệt ngoại lệ pixel này nhé',
    ...overrides,
  };
}

function validPixelException(region, maxDiffPixels, overrides = {}) {
  return baseException({ region, maxDiffPixels, ...overrides });
}

function pixelFromImages(expected, actual, regions = []) {
  const diff = diffImages(expected, actual, { analyzeLayout: false });
  const regionAnalysis = regions.length ? analyzeRegionDiff(expected, actual, regions) : undefined;
  return { ...diff, ...(regionAnalysis ? { regionAnalysis } : {}) };
}

function pixelIssue(overrides = {}) {
  return {
    code: 'pixel_diff',
    category: 'fidelity',
    property: 'pixelDiff',
    message: 'pixel difference',
    ...overrides,
  };
}

function verdictFor({ pixel, fidelityIssues, exceptions, role = 'compare' }) {
  return computeQaVerdict({
    mode: 'full',
    requiredCompareViewports: ['desktop'],
    exceptions,
    viewports: [{
      name: 'desktop',
      role,
      technicalStatus: 'PASS',
      technicalIssues: [],
      fidelityStatus: 'DIFF',
      fidelityIssues: fidelityIssues || [],
      fidelityBlockers: [],
      pixelPerfect: false,
      pixel,
    }],
  });
}

test('normalizeExceptions rejects "*" / empty code and viewport and missing approval fields', () => {
  assert.deepEqual(normalizeExceptions(undefined), []);
  assert.deepEqual(normalizeExceptions([]), []);
  assert.deepEqual(normalizeExceptions({ exceptions: [] }), []);

  const badShapes = [
    [null, /Invalid QA exceptions/],
    [{}, /Invalid QA exceptions/],
    [{ exceptions: 'nope' }, /Invalid QA exceptions/],
    [[{ code: '*', viewport: 'desktop', reason: 'x', approvedBy: 'user', userMessage: 'ok' }], /code.*\*/i],
    [[{ code: 'pixel_diff', viewport: '*', reason: 'x', approvedBy: 'user', userMessage: 'ok' }], /viewport.*\*/i],
    [[{ code: '', viewport: 'desktop', reason: 'x', approvedBy: 'user', userMessage: 'ok' }], /code.*required/i],
    [[{ code: 'pixel_diff', viewport: '', reason: 'x', approvedBy: 'user', userMessage: 'ok' }], /viewport.*required/i],
    [[{ code: 'pixel_diff', viewport: 'desktop', approvedBy: 'user', userMessage: 'ok' }], /reason.*required/i],
    [[{ code: 'pixel_diff', viewport: 'desktop', reason: 'x', userMessage: 'ok' }], /approvedBy.*"user"/i],
    [[{ code: 'pixel_diff', viewport: 'desktop', reason: 'x', approvedBy: 'agent', userMessage: 'ok' }], /approvedBy.*"user"/i],
    [[{ code: 'pixel_diff', viewport: 'desktop', reason: 'x', approvedBy: 'user' }], /userMessage.*required/i],
    [[{ code: 'unknown_code', viewport: 'desktop', reason: 'x', approvedBy: 'user', userMessage: 'ok' }], /code.*not supported/i],
    [[validPixelException(undefined, 10)], /region.*required/i],
    [[validPixelException({ x: 0, y: 0, width: 0, height: 10 }, 10)], /region.*width/i],
    [[validPixelException({ x: 0, y: 0, width: 4, height: 4 }, undefined)], /maxDiffPixels.*required/i],
    [[validPixelException({ x: 0, y: 0, width: 4, height: 4 }, -1)], /maxDiffPixels/i],
    [[{ ...baseException({ code: 'reference_geometry_mismatch' }) }], /property.*required/i],
    [[{ ...baseException({ code: 'reference_background_mismatch' }) }], /property.*required/i],
    [[{ ...baseException({ code: 'reference_style_mismatch', property: 'color' }) }], /text.*required/i],
  ];
  for (const [input, pattern] of badShapes) {
    assert.throws(() => normalizeExceptions(input), pattern, `expected throw for ${JSON.stringify(input)}`);
  }

  const normalized = normalizeExceptions([validPixelException({ x: 1, y: 2, width: 3, height: 4 }, 5)]);
  assert.equal(normalized.length, 1);
  assert.deepEqual(normalized[0].region, { x: 1, y: 2, width: 3, height: 4 });
  assert.equal(normalized[0].maxDiffPixels, 5);
  assert.equal(normalized[0].userMessage, 'Duyệt ngoại lệ pixel này nhé');
});

test('wildcard / incomplete exceptions no longer turn 900k pixel diff and size mismatch into PASS_WITH_EXCEPTIONS', () => {
  const expected = solidImage(1200, 1000);
  const actual = solidImage(1200, 900, [255, 0, 0, 255]);
  const pixel = pixelFromImages(expected, actual);
  assert.equal(pixel.sizeMatch, false);
  assert.ok(pixel.absoluteDiffPixels > 900000);

  const issues = [pixelIssue({ deviation: `${pixel.absoluteDiffPixels} px absolute` })];
  assert.throws(
    () => verdictFor({ pixel, fidelityIssues: issues, exceptions: [{ code: '*', reason: 'x' }] }),
    /Invalid QA exception|code.*\*/i,
  );
  assert.throws(
    () => verdictFor({
      pixel,
      fidelityIssues: issues,
      exceptions: [{ viewport: 'desktop', code: 'pixel_diff', reason: 'x', approvedBy: 'agent', userMessage: 'ok', region: { x: 0, y: 0, width: 10, height: 10 }, maxDiffPixels: 100 }],
    }),
    /approvedBy.*"user"/i,
  );

  // Structurally valid exception, but image sizes differ: size mismatch is never excepted.
  const sizedException = validPixelException({ x: 0, y: 0, width: 20, height: 20 }, 1000);
  const sized = verdictFor({
    pixel: { ...pixel, regionAnalysis: analyzeRegionDiff(expected, actual, [sizedException.region]) },
    fidelityIssues: issues,
    exceptions: [sizedException],
  });
  assert.equal(sized.status, QA_STATUS.FAIL);
  assert.equal(sized.ok, false);
  assert.equal(sized.match100, false);
  assert.equal(sized.acceptedExceptions.length, 0);
});

test('pixel_diff exception only ignores differing pixels inside its region and within maxDiffPixels', () => {
  // 20x20 section: differences only inside a 4x4 region (x=2,y=2), 4 pixels differ.
  const expected = solidImage(20, 20);
  const actual = solidImage(20, 20);
  paintRect(actual, { x: 2, y: 2, width: 2, height: 2 }, [255, 0, 0, 255]);
  const region = { x: 0, y: 0, width: 6, height: 6 };
  const pixel = pixelFromImages(expected, actual, [region]);
  assert.equal(pixel.absoluteDiffPixels, 4);
  assert.equal(pixel.regionAnalysis.outsideDiffPixels, 0);
  assert.equal(pixel.regionAnalysis.regions[0].diffPixels, 4);

  const okException = validPixelException(region, 4);
  const okVerdict = verdictFor({
    pixel,
    fidelityIssues: [pixelIssue({ deviation: '4 px absolute' })],
    exceptions: [okException],
  });
  assert.equal(okVerdict.status, QA_STATUS.PASS_WITH_EXCEPTIONS);
  assert.equal(okVerdict.ok, true);
  assert.equal(okVerdict.match100, false);
  assert.equal(okVerdict.acceptedExceptions.length, 1);
  const accepted = okVerdict.acceptedExceptions[0];
  assert.equal(accepted.exception.userMessage, 'Duyệt ngoại lệ pixel này nhé');
  assert.deepEqual(accepted.exception.region, region);
  assert.equal(accepted.exception.diffPixels, 4);
  assert.equal(accepted.exception.maxDiffPixels, 4);
  assert.equal(accepted.exception.outsideDiffPixels, 0);

  // Exceeds maxDiffPixels -> FAIL.
  const tooMany = verdictFor({
    pixel,
    fidelityIssues: [pixelIssue()],
    exceptions: [validPixelException(region, 3)],
  });
  assert.equal(tooMany.status, QA_STATUS.FAIL);
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.acceptedExceptions.length, 0);

  // Differences outside the approved region -> FAIL.
  const outsideRegion = { x: 0, y: 0, width: 1, height: 1 };
  const pixelOutside = pixelFromImages(expected, actual, [outsideRegion]);
  assert.ok(pixelOutside.regionAnalysis.outsideDiffPixels > 0);
  const outside = verdictFor({
    pixel: pixelOutside,
    fidelityIssues: [pixelIssue()],
    exceptions: [validPixelException(outsideRegion, 100)],
  });
  assert.equal(outside.status, QA_STATUS.FAIL);
  assert.equal(outside.ok, false);
  assert.equal(outside.acceptedExceptions.length, 0);

  // Total region area > 50% of section area -> FAIL even when all pixels are inside.
  const wideRegion = { x: 0, y: 0, width: 20, height: 11 }; // 220 / 400 = 55%
  const pixelWide = pixelFromImages(expected, actual, [wideRegion]);
  const tooLarge = verdictFor({
    pixel: pixelWide,
    fidelityIssues: [pixelIssue()],
    exceptions: [validPixelException(wideRegion, 100)],
  });
  assert.equal(tooLarge.status, QA_STATUS.FAIL);
  assert.equal(tooLarge.ok, false);

  // Missing region analysis evidence cannot be used to accept the exception.
  const noEvidence = { ...pixel };
  delete noEvidence.regionAnalysis;
  const unevidenced = verdictFor({
    pixel: noEvidence,
    fidelityIssues: [pixelIssue()],
    exceptions: [okException],
  });
  assert.equal(unevidenced.status, QA_STATUS.FAIL);
  assert.equal(unevidenced.ok, false);
});

test('reference_* exceptions require property; style mismatch also requires matching text', () => {
  const pixel = pixelFromImages(solidImage(20, 20), solidImage(20, 20));
  const styleIssue = {
    code: 'reference_style_mismatch',
    category: 'fidelity',
    property: 'color',
    text: 'Hero title',
    message: '"Hero title" color: expected rgb(0,0,0), got rgb(1,1,1)',
  };
  const styleException = baseException({
    code: 'reference_style_mismatch',
    property: 'color',
    text: 'Hero title',
    reason: 'Font rendering color difference approved',
  });
  const accepted = verdictFor({ pixel, fidelityIssues: [styleIssue], exceptions: [styleException] });
  assert.equal(accepted.status, QA_STATUS.PASS_WITH_EXCEPTIONS);
  assert.equal(accepted.match100, false);
  assert.equal(accepted.acceptedExceptions[0].exception.userMessage, 'Duyệt ngoại lệ pixel này nhé');

  // Wrong property does not match.
  const wrongProperty = verdictFor({
    pixel,
    fidelityIssues: [styleIssue],
    exceptions: [{ ...styleException, property: 'fontSize' }],
  });
  assert.equal(wrongProperty.status, QA_STATUS.FAIL);

  // Wrong text does not match.
  const wrongText = verdictFor({
    pixel,
    fidelityIssues: [styleIssue],
    exceptions: [{ ...styleException, text: 'Another element' }],
  });
  assert.equal(wrongText.status, QA_STATUS.FAIL);

  const geometryIssue = {
    code: 'reference_geometry_mismatch',
    category: 'fidelity',
    property: 'positionX',
    text: 'Hero title',
    message: 'positionX mismatch',
  };
  const geometry = verdictFor({
    pixel,
    fidelityIssues: [geometryIssue],
    exceptions: [baseException({ code: 'reference_geometry_mismatch', property: 'positionX' })],
  });
  assert.equal(geometry.status, QA_STATUS.PASS_WITH_EXCEPTIONS);
  assert.equal(geometry.match100, false);
});

function acceptedReport() {
  const region = { x: 10, y: 20, width: 30, height: 40 };
  const issue = {
    viewport: 'desktop',
    code: 'pixel_diff',
    category: 'fidelity',
    property: 'pixelDiff',
    message: '1 of 48 pixel(s) differ',
  };
  const accepted = {
    ...issue,
    accepted: true,
    exception: {
      reason: 'Approved rendering difference',
      approvedBy: 'user',
      userMessage: 'Duyệt ngoại lệ pixel này nhé',
      region,
      maxDiffPixels: 10,
      diffPixels: 7,
      outsideDiffPixels: 0,
    },
  };
  const attributeTable = [{
    viewport: 'desktop',
    text: '(section image)',
    tag: 'pixel',
    property: 'pixelDiff',
    expected: '0 px absolute',
    actual: '7 px absolute',
    deviation: '7 px absolute',
    pass: false,
    code: 'pixel_diff',
    accepted: true,
    exception: accepted.exception,
  }];
  return {
    schemaVersion: 2,
    kind: 'leo-ui-kit.qa-report',
    generatedAt: '2026-12-24T00:00:00.000Z',
    mode: 'full',
    ok: true,
    verified: true,
    match100: false,
    statusLabel: 'ĐẠT CÓ NGOẠI LỆ',
    url: 'https://example.test/',
    selector: 'section.hero',
    summary: {
      status: 'PASS_WITH_EXCEPTIONS',
      statusLabel: 'ĐẠT CÓ NGOẠI LỆ',
      technical: 'PASS',
      fidelity: 'PASS_WITH_EXCEPTIONS',
      match100: false,
      issues: 0,
      warnings: 0,
      blockers: 0,
      acceptedExceptions: 1,
      viewports: [{ name: 'desktop', width: 100, height: 100, role: 'compare', technical: 'PASS', fidelity: 'PASS_WITH_EXCEPTIONS', issues: 0, warnings: 0 }],
    },
    exceptions: [{
      viewport: 'desktop',
      code: 'pixel_diff',
      property: null,
      text: null,
      reason: 'Approved rendering difference',
      approvedBy: 'user',
      userMessage: 'Duyệt ngoại lệ pixel này nhé',
      region,
      maxDiffPixels: 10,
    }],
    fidelity: {
      status: 'PASS_WITH_EXCEPTIONS',
      match100: false,
      blockers: [],
      acceptedExceptions: [accepted],
      attributeTable,
      viewports: [{ name: 'desktop', pixel: null, artifacts: null, issues: [], acceptedIssues: [accepted], blockers: [], attributeTable, warnings: [] }],
    },
    viewports: [{
      name: 'desktop',
      width: 100,
      height: 100,
      url: 'https://example.test/',
      selector: 'section.hero',
      role: 'compare',
      technical: { status: 'PASS', issues: [] },
      fidelity: {
        status: 'PASS_WITH_EXCEPTIONS',
        pixel: null,
        pixelPerfect: false,
        artifacts: null,
        issues: [],
        acceptedIssues: [accepted],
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

test('HTML report prints each exception with region, pixel count and userMessage', () => {
  const html = buildQaHtml(acceptedReport(), '.');
  assert.match(html, /x=10, y=20, 30x40/);
  assert.match(html, /7/);
  assert.match(html, /10/);
  assert.match(html, /Duyệt ngoại lệ pixel này nhé/);
  assert.match(html, /Approved rendering difference/);
  assert.match(html, /user/i);
});

test('CLI qa report prints each exception with region, pixel count and userMessage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-exceptions-'));
  try {
    const configPath = path.join(dir, '.leo-ui-kit.json');
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 1, theme: 'demo_theme' }));
    const reportPath = path.join(dir, 'qa-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(acceptedReport(), null, 2));
    const result = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', reportPath, '--config', configPath], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /\[EXCEPTION\]\[desktop\] pixel_diff/);
    assert.match(result.stdout, /region=x=10,y=20,30x40/);
    assert.match(result.stdout, /7\/10/);
    assert.match(result.stdout, /userMessage=Duyệt ngoại lệ pixel này nhé/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed exceptions file stops qa run with a clear error before launching a browser', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-bad-exceptions-'));
  try {
    const configPath = path.join(dir, '.leo-ui-kit.json');
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 1, theme: 'demo_theme', workspaceDir: 'tmp/leo-ui-kit' }));
    const badCode = path.join(dir, 'bad-code.json');
    fs.writeFileSync(badCode, JSON.stringify({ exceptions: [{ code: '*', reason: 'x' }] }));
    const result = spawnSync(process.execPath, [cli, 'qa', 'run', '--run', 'run-1', '--exceptions', badCode, '--config', configPath], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid exceptions file/i);
    assert.match(result.stderr, /\*/);

    const badJson = path.join(dir, 'bad.json');
    fs.writeFileSync(badJson, '{ not json');
    const result2 = spawnSync(process.execPath, [cli, 'qa', 'run', '--run', 'run-1', '--exceptions', badJson, '--config', configPath], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(result2.status, 1);
    assert.match(result2.stderr, /Invalid exceptions file/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
