import assert from 'node:assert/strict';
import test from 'node:test';
import { compareWithReference } from '../scripts/lib/qa.mjs';
import { LAYOUT_TOLERANCE_CAP_PX } from '../scripts/lib/qa-eval.mjs';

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
