import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compareWithReference } from '../scripts/lib/qa.mjs';
import { diffImages, encodePng } from '../scripts/lib/pixel-diff.mjs';
import { detectTopWhiteStrip } from '../scripts/lib/reference.mjs';
import { computeQaVerdict, LAYOUT_TOLERANCE_CAP_PX, QA_STATUS } from '../scripts/lib/qa-eval.mjs';

function makeInput({
  height = 200,
  textY = 10,
  textX = 10,
  fontColor = 'rgb(0, 0, 0)',
  marginTop = '0px',
} = {}) {
  const refSection = {
    index: 1,
    name: 'hero',
    rect: { x: 0, y: 0, width: 100, height: 200 },
    backgroundColor: 'rgba(0, 0, 0, 0)',
  };
  const refTypography = [{
    sectionIndex: 1,
    tag: 'h2',
    text: 'Hello',
    rect: { x: 10, y: 10, width: 80, height: 30 },
    fontFamily: 'Arial, sans-serif',
    fontSize: '20px',
    fontWeight: '700',
    color: 'rgb(0, 0, 0)',
    lineHeight: '24px',
    textTransform: 'none',
    marginTop: '0px',
    marginBottom: '0px',
    padding: '0px',
    gap: 'normal',
  }];
  const localProbe = {
    root: { rect: { x: 0, y: 0, width: 100, height }, backgroundColor: null },
    textSamples: [{
      tag: 'h2',
      text: 'Hello',
      rect: { x: textX, y: textY, width: 80, height: 30 },
      fontFamily: 'Arial, sans-serif',
      fontSize: '20px',
      fontWeight: '700',
      color: fontColor,
      lineHeight: '24px',
      textTransform: 'none',
      marginTop,
      marginBottom: '0px',
      padding: '0px',
      gap: 'normal',
    }],
  };
  return {
    refVp: { name: 'desktop', width: 100, height: 100 },
    refSection,
    details: { typography: refTypography, images: { images: [], backgrounds: [], videos: [] }, links: [], controls: { controls: [] }, dom: { sections: [] } },
    localProbe,
    // Deliberately keep the old 4px config: the code must cap it at 2 CSS px.
    config: { qa: { tolerance: { geometryPx: 4, fontSizePx: 1 } } },
  };
}

test('section size/position/spacing uses the 2px CSS cap, not the old 4px / 3% threshold', () => {
  assert.equal(LAYOUT_TOLERANCE_CAP_PX, 2);

  const within2 = compareWithReference(makeInput({ height: 202 }));
  assert.equal(within2.issues.length, 0);
  assert.equal(within2.layout.tolerancePx, 2);
  assert.equal(within2.layout.maxDeltaPx, 2);
  assert.equal(within2.layout.missingMeasurements.length, 0);
  assert.equal(within2.layout.failures.length, 0);
  assert.ok(within2.layout.measurements.length >= 8);
  assert.ok(within2.attributeRows.some((r) => r.property === 'sectionHeight' && r.pass && r.deltaPx === 2));

  // Old rule would allow up to max(4, 200*3%) = 6px; the new cap must fail 3px.
  const over2 = compareWithReference(makeInput({ height: 203 }));
  assert.ok(over2.issues.some((i) => i.code === 'reference_geometry_mismatch' && i.property === 'sectionHeight'));
  assert.equal(over2.layout.maxDeltaPx, 3);
  assert.equal(over2.layout.failures.length, 1);
  assert.equal(over2.issues.some((i) => i.tolerancePx === 2 || /2px cap/.test(i.message)), true);
});

test('element position, size and spacing deltas are measured with the 2px cap', () => {
  const moved = compareWithReference(makeInput({ textY: 12, marginTop: '2px' }));
  assert.equal(moved.issues.length, 0);
  assert.equal(moved.layout.maxDeltaPx, 2);
  const positionRow = moved.attributeRows.find((r) => r.property === 'positionY');
  assert.equal(positionRow.pass, true);
  assert.equal(positionRow.deltaPx, 2);
  const spacingRow = moved.attributeRows.find((r) => r.property === 'marginTop');
  assert.equal(spacingRow.pass, true);
  assert.equal(spacingRow.deltaPx, 2);

  const tooFar = compareWithReference(makeInput({ textX: 13 }));
  assert.ok(tooFar.issues.some((i) => i.code === 'reference_geometry_mismatch' && i.property === 'positionX'));
  assert.equal(tooFar.layout.maxDeltaPx, 3);
});

test('color/font/content differences are reported as non-layout issues, not hidden by layout tolerance', () => {
  const recolored = compareWithReference(makeInput({ fontColor: 'rgb(255, 0, 0)' }));
  assert.ok(recolored.issues.some((i) => i.code === 'reference_style_mismatch' && i.property === 'color'));
  assert.equal(recolored.issues.some((i) => i.code === 'reference_geometry_mismatch'), false);

  const missingTextInput = makeInput();
  missingTextInput.localProbe.textSamples = [];
  const missingText = compareWithReference(missingTextInput);
  assert.equal(missingText.layout.contentMissing, true);
  assert.ok(missingText.warnings.some((w) => w.code === 'reference_text_missing'));
});

test('missing layout measurements are recorded and cannot verify layout tolerance', () => {
  const input = makeInput();
  delete input.localProbe.textSamples[0].rect;
  delete input.localProbe.textSamples[0].padding;
  const result = compareWithReference(input);
  assert.ok(result.layout.missingMeasurements.length > 0);
  assert.equal(result.layout.missingMeasurements.some((m) => m.property === 'rect' || m.property === 'padding'), true);
});

test('layout elements use stable unique identifiers and same-origin coordinates', () => {
  const input = makeInput({ textY: 12 });
  input.refSection.rect.x = 5;
  input.refSection.rect.y = 100;
  input.details.typography[0].rect = { x: 15, y: 110, width: 80, height: 30 };
  input.localProbe.root.rect.x = 5;
  input.localProbe.root.rect.y = 100;
  input.localProbe.textSamples[0].rect = { x: 15, y: 112, width: 80, height: 30 };
  const result = compareWithReference(input);
  assert.equal(result.layout.elements.length, 1);
  const element = result.layout.elements[0];
  assert.equal(element.id, 'text:h2|hello');
  assert.equal(element.unique, true);
  assert.deepEqual(element.expectedRect, { x: 10, y: 10, width: 80, height: 30 });
  assert.deepEqual(element.actualRect, { x: 10, y: 12, width: 80, height: 30 });
  assert.equal(result.layout.measuredCount, result.layout.measurements.length);
  assert.equal(result.layout.missingMeasurements.length, 0);
  // Measurements carry the same stable element identifier for per-element checks.
  assert.ok(result.layout.measurements.filter((m) => m.property === 'positionY').every((m) => m.elementId === 'text:h2|hello'));
});

test('duplicate text makes element matching ambiguous and blocks automatic layout tolerance', () => {
  const duplicateLocal = makeInput();
  duplicateLocal.localProbe.textSamples.push({
    ...duplicateLocal.localProbe.textSamples[0],
    rect: { x: 10, y: 10, width: 80, height: 30 },
  });
  const resultLocal = compareWithReference(duplicateLocal);
  assert.equal(resultLocal.layout.elements.length, 0);
  assert.ok(resultLocal.layout.ambiguousElements.some((e) => e.id === 'text:h2|hello' && e.reason === 'element_match_ambiguous'));
  assert.ok(resultLocal.layout.missingMeasurements.some((m) => m.elementId === 'text:h2|hello' && m.reason === 'element_match_ambiguous'));

  const duplicateRef = makeInput();
  duplicateRef.details.typography.push({ ...duplicateRef.details.typography[0] });
  const resultRef = compareWithReference(duplicateRef);
  assert.equal(resultRef.layout.elements.length, 0);
  assert.ok(resultRef.layout.ambiguousElements.some((e) => e.id === 'text:h2|hello' && e.reason === 'element_match_ambiguous'));
  assert.ok(resultRef.layout.missingMeasurements.some((m) => m.elementId === 'text:h2|hello' && m.reason === 'element_match_ambiguous'));
});

test('missing baseline geometry for a matched element is recorded as a missing measurement, not inferred', () => {
  const input = makeInput();
  delete input.details.typography[0].rect;
  const result = compareWithReference(input);
  assert.equal(result.layout.elements.length, 0);
  assert.ok(result.layout.missingMeasurements.some((m) => m.elementId === 'text:h2|hello' && m.property === 'rect'));
});

function redBoxImage(top) {
  const width = 100;
  const height = 100;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = x >= 10 && x < 90 && y >= top && y < top + 30;
      const c = inside ? [255, 0, 0, 255] : [255, 255, 255, 255];
      const o = (y * width + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3];
    }
  }
  return { width, height, data };
}

test('compareWithReference matched elements drive the pixel verifier and QA verdict for 1px/2px shifts', () => {
  for (const shift of [1, 2]) {
    const ref = compareWithReference(makeInput({ textY: 10 + shift }));
    assert.equal(ref.issues.length, 0);
    assert.equal(ref.layout.elements.length, 1);
    assert.equal(ref.layout.elements[0].id, 'text:h2|hello');
    const pixel = diffImages(redBoxImage(10), redBoxImage(10 + shift), { elements: ref.layout.elements });
    assert.equal(pixel.layoutAnalysis.status, 'PASS');
    assert.equal(pixel.layoutAnalysis.elementBased, true);
    assert.equal(pixel.layoutAnalysis.elementsVerified, true);
    assert.equal(pixel.layoutAnalysis.elements[0].id, 'text:h2|hello');
    assert.equal(pixel.layoutAnalysis.elements[0].shiftY, shift);
    const layout = {
      verified: true,
      status: 'PASS',
      withinTolerance: true,
      onlyLayout: true,
      elementBased: true,
      elementsVerified: true,
      elements: pixel.layoutAnalysis.elements,
      tolerancePx: 2,
      capPx: 2,
      maxDeltaPx: pixel.layoutAnalysis.maxDeltaPx,
      measuredCount: ref.layout.measuredCount,
      missingMeasurements: [],
      failures: [],
      blockers: [],
      issues: [],
      pixelLayoutOnly: true,
      sizeWithinTolerance: true,
      nonLayoutIssueCount: 0,
      reason: 'layout_shift_only',
    };
    const verdict = computeQaVerdict({
      mode: 'full',
      requiredCompareViewports: ['desktop'],
      viewports: [{
        name: 'desktop',
        role: 'compare',
        technicalStatus: 'PASS',
        technicalIssues: [],
        fidelityIssues: ref.issues,
        fidelityBlockers: [],
        fidelityStatus: 'WITHIN_TOLERANCE',
        pixelPerfect: false,
        pixel,
        layout,
      }],
    });
    assert.equal(verdict.status, QA_STATUS.PASS_WITHIN_TOLERANCE);
    assert.equal(verdict.statusLabel, 'ĐẠT TRONG DUNG SAI');
    assert.equal(verdict.match100, false);
    assert.equal(verdict.withinTolerance, true);
  }
});

test('compareWithReference warns on 15px OS scrollbar width mismatch between baseline and live viewport', () => {
  const input = makeInput();
  input.refSection.rect.width = 1905;
  input.localProbe.root.rect.width = 1920;
  input.localProbe.viewport = { width: 1920, clientWidth: 1920, height: 1080 };
  const result = compareWithReference(input);
  const warn = result.warnings.find((w) => w.code === 'baseline_scrollbar_mismatch');
  assert.ok(warn, 'expected baseline_scrollbar_mismatch warning');
  assert.equal(warn.expectedWidth, 1905);
  assert.equal(warn.actualWidth, 1920);
  assert.equal(warn.deltaPx, 15);
});

test('detectTopWhiteStrip flags a 16px top white strip (possible DevTools ruler) and ignores normal images', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-ruler-'));
  try {
    const width = 20;
    const height = 50;
    const withStrip = Buffer.alloc(width * height * 4, 255);
    for (let y = 16; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        withStrip[i] = 30;
        withStrip[i + 1] = 40;
        withStrip[i + 2] = 50;
        withStrip[i + 3] = 255;
      }
    }
    const stripFile = path.join(dir, 'ruler.png');
    fs.writeFileSync(stripFile, encodePng({ width, height, data: withStrip }));
    assert.deepEqual(detectTopWhiteStrip(stripFile), { height: 16, width });

    const normal = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height * 4; i += 4) {
      normal[i] = 30;
      normal[i + 1] = 40;
      normal[i + 2] = 50;
      normal[i + 3] = 255;
    }
    const normalFile = path.join(dir, 'normal.png');
    fs.writeFileSync(normalFile, encodePng({ width, height, data: normal }));
    assert.equal(detectTopWhiteStrip(normalFile), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
