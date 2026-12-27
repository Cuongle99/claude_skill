import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, profileUrl, resolveViewports } from './browser.mjs';
import { workspacePaths } from './config.mjs';
import { collectQaProbeData, preparePageForCapture } from './page-scripts.mjs';
import { analyzeRegionDiff, decodePng, diffImages, encodePng } from './pixel-diff.mjs';
import {
  buildViewportPlan,
  computeQaVerdict,
  evaluateLayoutMeasurements,
  normalizeExceptions,
  QA_STATUS_LABEL,
  resolveLayoutTolerancePx,
  LAYOUT_TOLERANCE_CAP_PX,
} from './qa-eval.mjs';
import { ensureDir, nowIso, readJson, relativeTo, sleep, writeJson, writeText } from './util.mjs';

function normalize(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function normKey(text) {
  return normalize(text).toLowerCase().slice(0, 48);
}

function firstFont(value) {
  return String(value || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase();
}

function px(value) {
  const match = String(value || '').trim().match(/^(-?\d+(?:\.\d+)?)px$/i);
  return match ? Number(match[1]) : null;
}

function colorKey(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function classifyLink(href, attr, options = {}) {
  const value = String(attr ?? href ?? '').trim();
  if (!value) return { code: 'bad_link', reason: 'empty href', warningOnly: false };
  if (value === '#' || value === '#!') {
    return options.allowPlaceholderLinks
      ? { code: 'placeholder_link', reason: 'placeholder "#" (explicitly allowed via --allow-placeholder-links)', warningOnly: true }
      : { code: 'bad_link', reason: 'placeholder "#"', warningOnly: false };
  }
  if (/^javascript:/i.test(value)) return { code: 'bad_link', reason: 'javascript: URL', warningOnly: false };
  if (/figma\.com\//i.test(value)) return { code: 'bad_link', reason: 'Figma URL', warningOnly: false };
  if (/^(tmp[\\/]|file:|[A-Za-z]:[\\/])/i.test(value)) return { code: 'bad_link', reason: 'local/temporary path', warningOnly: false };
  return null;
}

function deviationFor(expected, actual) {
  const asNumber = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = String(value ?? '').trim().match(/^(-?\d+(?:\.\d+)?)(?:\s*px)?$/i);
    return match ? Number(match[1]) : null;
  };
  const e = asNumber(expected);
  const a = asNumber(actual);
  if (e !== null && a !== null) {
    const d = Math.round((a - e) * 100) / 100;
    const unit = /px/i.test(String(expected)) || /px/i.test(String(actual)) ? 'px' : '';
    return `${d > 0 ? '+' : ''}${d}${unit}`;
  }
  return String(expected) === String(actual) ? '0' : 'khác';
}

function makeCheck(property, expected, actual, pass, extra = {}) {
  return {
    property,
    expected,
    actual,
    deviation: deviationFor(expected, actual),
    pass,
    ...extra,
  };
}

function roundPx(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function parsePxTokens(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const parts = text.split(/\s+/);
  const numbers = [];
  for (const part of parts) {
    const match = part.match(/^(-?\d+(?:\.\d+)?)px$/i);
    if (!match) return null;
    numbers.push(Number(match[1]));
  }
  return numbers;
}

function expandBoxTokens(numbers) {
  if (!numbers || !numbers.length) return null;
  if (numbers.length === 1) return [numbers[0], numbers[0], numbers[0], numbers[0]];
  if (numbers.length === 2) return [numbers[0], numbers[1], numbers[0], numbers[1]];
  if (numbers.length === 3) return [numbers[0], numbers[1], numbers[2], numbers[1]];
  if (numbers.length === 4) return [...numbers];
  return null;
}

function compareSpacingValue(expected, actual) {
  const expectedText = String(expected ?? '').trim();
  const actualText = String(actual ?? '').trim();
  if (!expectedText && !actualText) return { comparable: true, deltaPx: 0 };
  if (!expectedText || !actualText) return { comparable: false, reason: 'missing' };
  const expectedNumbers = parsePxTokens(expectedText);
  const actualNumbers = parsePxTokens(actualText);
  if (expectedNumbers && actualNumbers) {
    const expectedBox = expandBoxTokens(expectedNumbers);
    const actualBox = expandBoxTokens(actualNumbers);
    if (!expectedBox || !actualBox) return { comparable: false, reason: 'incomparable' };
    const maxDelta = Math.max(...expectedBox.map((value, index) => Math.abs(value - actualBox[index])));
    return { comparable: true, deltaPx: roundPx(maxDelta) };
  }
  if (!expectedNumbers && !actualNumbers) {
    return expectedText === actualText
      ? { comparable: true, deltaPx: 0 }
      : { comparable: false, reason: 'incomparable' };
  }
  return { comparable: false, reason: 'incomparable' };
}

function loadReferenceDetails(referenceDir, vp) {
  const files = vp.detailsFiles || {};
  const read = (key, fallback) => {
    if (!files[key]) return fallback;
    const file = path.join(referenceDir, files[key]);
    if (!fs.existsSync(file)) return fallback;
    return readJson(file, fallback);
  };
  return {
    typography: read('typography', []),
    images: read('images', { images: [], backgrounds: [], videos: [] }),
    links: read('links', []),
    controls: read('controls', { controls: [] }),
    dom: read('dom', { sections: [] }),
  };
}

function resolveReferenceSection({ refDir, refVp, refSectionIndex, localProbe }) {
  const details = loadReferenceDetails(refDir, refVp);
  const refSections = Array.isArray(refVp.sections) ? refVp.sections : [];
  let refSection = null;
  if (refSectionIndex !== null && refSectionIndex !== undefined) {
    refSection = refSections.find((s) => Number(s.index) === Number(refSectionIndex)) || null;
    if (!refSection) {
      return {
        refSection: null,
        details,
        blocker: {
          code: 'reference_section_unmatched',
          message: `Reference section ${refSectionIndex} was not found in baseline viewport ${refVp.name}.`,
        },
      };
    }
  } else if (refSections.length === 1) {
    refSection = refSections[0];
  } else {
    const firstText = localProbe?.textSamples?.[0]?.text;
    if (firstText) {
      const refT = (details.typography || []).find((t) => normKey(t.text) === normKey(firstText));
      if (refT && refT.sectionIndex !== null && refT.sectionIndex !== undefined) {
        refSection = refSections.find((s) => Number(s.index) === Number(refT.sectionIndex)) || null;
      }
    }
    if (!refSection) {
      return {
        refSection: null,
        details,
        blocker: {
          code: 'reference_section_unmatched',
          message: 'No reference section index/name match; pass --ref-section <index>.',
        },
      };
    }
  }
  return { refSection, details, blocker: null };
}

export function compareWithReference({ refVp, refSection, details, localProbe, config }) {
  const tolerance = config.qa?.tolerance || {};
  const fontTol = tolerance.fontSizePx ?? 1;
  const layoutTol = resolveLayoutTolerancePx(tolerance);
  const refTypography = (details.typography || []).filter((t) => Number(t.sectionIndex) === Number(refSection.index));
  const localSamples = localProbe.textSamples || [];
  const localByKey = new Map(localSamples.map((s) => [normKey(s.text), s]));
  const eligibleTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'button']);
  const stableTextKey = (sample) => `${String(sample?.tag || '').toLowerCase()}|${normalize(sample?.text).toLowerCase()}`;
  const refCounts = new Map();
  for (const ref of refTypography) {
    if (!eligibleTags.has(ref.tag) || !normalize(ref.text)) continue;
    const key = stableTextKey(ref);
    refCounts.set(key, (refCounts.get(key) || 0) + 1);
  }
  const localCounts = new Map();
  for (const sample of localSamples) {
    const key = stableTextKey(sample);
    if (!normalize(sample?.text)) continue;
    localCounts.set(key, (localCounts.get(key) || 0) + 1);
  }
  const localByStable = new Map();
  for (const sample of localSamples) {
    const key = stableTextKey(sample);
    if (!normalize(sample?.text)) continue;
    if (localByStable.has(key)) localByStable.set(key, null);
    else localByStable.set(key, sample);
  }
  const issues = [];
  const warnings = [];
  const comparisons = [];
  const attributeRows = [];
  const layoutMeasurements = [];
  const missingMeasurements = [];
  const layoutElements = [];
  const ambiguousElements = [];
  const ambiguousRecorded = new Set();
  let matchedCount = 0;
  const recordLayout = ({
    text,
    tag,
    elementId = null,
    property,
    expected,
    actual,
    deltaPx,
    comparable = true,
    missingReason = null,
    deviation = null,
  }) => {
    const elementText = text ? String(text).slice(0, 80) : '(section)';
    const element = text ? `"${String(text).slice(0, 50)}"` : '(section)';
    if (!comparable || deltaPx === null || deltaPx === undefined || !Number.isFinite(Number(deltaPx))) {
      missingMeasurements.push({
        element,
        elementId,
        tag,
        text: text ? String(text).slice(0, 80) : null,
        property,
        expected,
        actual,
        reason: missingReason || 'measurement_missing',
      });
      return;
    }
    const delta = roundPx(deltaPx);
    const pass = delta <= layoutTol;
    const row = {
      viewport: refVp.name,
      text: elementText,
      tag,
      elementId,
      property,
      expected,
      actual,
      deviation: deviation || `${delta}px`,
      pass,
      code: pass ? null : 'reference_geometry_mismatch',
      layout: true,
      tolerancePx: layoutTol,
      deltaPx: delta,
    };
    attributeRows.push(row);
    layoutMeasurements.push({
      viewport: refVp.name,
      element,
      elementId,
      tag,
      text: elementText,
      property,
      expected,
      actual,
      deltaPx: delta,
      tolerancePx: layoutTol,
      pass,
    });
    if (!pass) {
      const label = property === 'sectionHeight'
        ? 'Section height'
        : property === 'sectionWidth'
          ? 'Section width'
          : property;
      const message = text
        ? `${element} ${property}: expected ${expected}, got ${actual} (layout diff ${delta}px > ${layoutTol}px cap).`
        : `${label}: expected ${expected}, got ${actual} (layout diff ${delta}px > ${layoutTol}px cap).`;
      issues.push({
        code: 'reference_geometry_mismatch',
        category: 'fidelity',
        message,
        text: elementText,
        tag,
        elementId,
        property,
        expected,
        actual,
        deviation: deviation || `${delta}px`,
        deltaPx: delta,
        tolerancePx: layoutTol,
        layout: true,
      });
    }
  };
  const recordNumericLayout = ({ text, tag, elementId = null, property, expected, actual, missingReason = 'measurement_missing' }) => {
    const e = Number(expected);
    const a = Number(actual);
    if (!Number.isFinite(e) || !Number.isFinite(a)) {
      recordLayout({
        text,
        tag,
        elementId,
        property,
        expected: Number.isFinite(e) ? `${roundPx(e)}px` : null,
        actual: Number.isFinite(a) ? `${roundPx(a)}px` : null,
        comparable: false,
        missingReason,
      });
      return;
    }
    const signed = roundPx(a - e);
    recordLayout({
      text,
      tag,
      elementId,
      property,
      expected: `${roundPx(e)}px`,
      actual: `${roundPx(a)}px`,
      deltaPx: Math.abs(a - e),
      deviation: `${signed > 0 ? '+' : ''}${signed}px`,
    });
  };
  for (const ref of refTypography) {
    if (!['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'button'].includes(ref.tag)) continue;
    const key = normKey(ref.text);
    if (!key) continue;
    const stableKey = stableTextKey(ref);
    const canUniqueMatch = refCounts.get(stableKey) === 1
      && localCounts.get(stableKey) === 1
      && localByStable.get(stableKey);
    const uniqueMatch = canUniqueMatch || null;
    let local = uniqueMatch;
    if (!local) {
      local = localByKey.get(key);
      if (!local) {
        local = localSamples.find((s) => {
          const lk = normKey(s.text);
          return lk && (lk.includes(key.slice(0, 24)) || key.includes(lk.slice(0, 24)));
        });
      }
    }
    if (!local) {
      warnings.push({ code: 'reference_text_missing', message: `Reference text not found in live section: "${ref.text.slice(0, 60)}" (${ref.tag})`, expected: ref.text, viewport: refVp.name });
      const label = `${ref.tag}:${normalize(ref.text).slice(0, 80)}`;
      if (!ambiguousRecorded.has(`missing:${stableKey}`)) {
        ambiguousRecorded.add(`missing:${stableKey}`);
        missingMeasurements.push({
          element: label,
          elementId: `text:${stableKey}`,
          tag: ref.tag,
          text: ref.text.slice(0, 80),
          property: 'elementMatch',
          expected: stableKey,
          actual: null,
          reason: 'element_match_missing',
        });
        ambiguousElements.push({ id: `text:${stableKey}`, label, reason: 'element_match_missing' });
      }
      continue;
    }
    matchedCount += 1;
    const expectedSize = px(ref.fontSize);
    const actualSize = px(local.fontSize);
    const checks = [];
    if (expectedSize !== null && actualSize !== null) {
      const diff = Math.abs(expectedSize - actualSize);
      checks.push(makeCheck('fontSize', ref.fontSize, local.fontSize, diff <= fontTol, { diffPx: Math.round(diff * 100) / 100, tolerancePx: fontTol }));
    }
    const checksExtra = [
      ['fontWeight', String(ref.fontWeight), String(local.fontWeight)],
      ['color', colorKey(ref.color), colorKey(local.color)],
      ['fontFamily', firstFont(ref.fontFamily), firstFont(local.fontFamily)],
      ['textTransform', ref.textTransform, local.textTransform],
    ];
    for (const [property, expected, actual] of checksExtra) {
      if (expected === '' || expected === undefined || expected === null) continue;
      checks.push(makeCheck(property, expected, actual, expected === actual));
    }
    const expH = px(ref.lineHeight);
    const actH = px(local.lineHeight);
    if (expH !== null && actH !== null) {
      checks.push(makeCheck('lineHeight', ref.lineHeight, local.lineHeight, Math.abs(expH - actH) <= fontTol, { diffPx: Math.round(Math.abs(expH - actH) * 100) / 100, tolerancePx: fontTol }));
    }
    for (const check of checks) {
      attributeRows.push({
        viewport: refVp.name,
        text: ref.text.slice(0, 80),
        tag: ref.tag,
        property: check.property,
        expected: check.expected,
        actual: check.actual,
        deviation: check.deviation,
        pass: check.pass,
        code: check.pass ? null : 'reference_style_mismatch',
      });
      if (!check.pass) {
        issues.push({
          code: 'reference_style_mismatch',
          category: 'fidelity',
          message: `"${ref.text.slice(0, 50)}" ${check.property}: expected ${check.expected}, got ${check.actual}`,
          text: ref.text.slice(0, 80),
          tag: ref.tag,
          property: check.property,
          expected: check.expected,
          actual: check.actual,
          deviation: check.deviation,
        });
      }
    }
    const elementId = `text:${stableKey}`;
    if (!uniqueMatch) {
      const label = `${ref.tag}:${normalize(ref.text).slice(0, 80)}`;
      if (!ambiguousRecorded.has(`ambiguous:${stableKey}`)) {
        ambiguousRecorded.add(`ambiguous:${stableKey}`);
        missingMeasurements.push({
          element: label,
          elementId,
          tag: ref.tag,
          text: ref.text.slice(0, 80),
          property: 'elementMatch',
          expected: stableKey,
          actual: local ? stableTextKey(local) : null,
          reason: 'element_match_ambiguous',
        });
        ambiguousElements.push({ id: elementId, label, reason: 'element_match_ambiguous' });
      }
      comparisons.push({ text: ref.text.slice(0, 80), tag: ref.tag, matched: true, checks });
      continue;
    }
    // Layout within the 2px cap: position, size and spacing (relative to root).
    const refRect = ref.rect;
    const localRect = local.rect;
    if (!refRect || !localRect) {
      recordLayout({
        text: ref.text,
        tag: ref.tag,
        elementId,
        property: 'rect',
        expected: refRect || null,
        actual: localRect || null,
        comparable: false,
        missingReason: 'rect_missing',
      });
    } else {
      const refRootX = Number(refSection.rect?.x);
      const refRootY = Number(refSection.rect?.y);
      const localRootX = Number(localProbe.root?.rect?.x);
      const localRootY = Number(localProbe.root?.rect?.y);
      recordNumericLayout({
        text: ref.text,
        tag: ref.tag,
        elementId,
        property: 'positionX',
        expected: Number.isFinite(refRootX) && Number.isFinite(Number(refRect.x)) ? Number(refRect.x) - refRootX : NaN,
        actual: Number.isFinite(localRootX) && Number.isFinite(Number(localRect.x)) ? Number(localRect.x) - localRootX : NaN,
      });
      recordNumericLayout({
        text: ref.text,
        tag: ref.tag,
        elementId,
        property: 'positionY',
        expected: Number.isFinite(refRootY) && Number.isFinite(Number(refRect.y)) ? Number(refRect.y) - refRootY : NaN,
        actual: Number.isFinite(localRootY) && Number.isFinite(Number(localRect.y)) ? Number(localRect.y) - localRootY : NaN,
      });
      recordNumericLayout({ text: ref.text, tag: ref.tag, elementId, property: 'width', expected: refRect.width, actual: localRect.width });
      recordNumericLayout({ text: ref.text, tag: ref.tag, elementId, property: 'height', expected: refRect.height, actual: localRect.height });
      const expectedRect = {
        x: Number(refRect.x) - (Number.isFinite(refRootX) ? refRootX : 0),
        y: Number(refRect.y) - (Number.isFinite(refRootY) ? refRootY : 0),
        width: Number(refRect.width),
        height: Number(refRect.height),
      };
      const actualRect = {
        x: Number(localRect.x) - (Number.isFinite(localRootX) ? localRootX : 0),
        y: Number(localRect.y) - (Number.isFinite(localRootY) ? localRootY : 0),
        width: Number(localRect.width),
        height: Number(localRect.height),
      };
      if ([expectedRect.x, expectedRect.y, expectedRect.width, expectedRect.height,
        actualRect.x, actualRect.y, actualRect.width, actualRect.height].every(Number.isFinite)) {
        layoutElements.push({
          id: elementId,
          label: `${ref.tag} "${String(ref.text || '').slice(0, 60)}"`,
          kind: 'text',
          tag: ref.tag,
          text: String(ref.text || '').slice(0, 80),
          expectedRect,
          actualRect,
          matched: true,
          unique: true,
        });
      }
    }
    for (const field of ['marginTop', 'marginBottom', 'padding', 'gap']) {
      const expectedValue = ref[field];
      if (expectedValue === undefined || expectedValue === null || String(expectedValue).trim() === '') continue;
      const actualValue = local[field];
      if (actualValue === undefined || actualValue === null || String(actualValue).trim() === '') {
        recordLayout({
          text: ref.text,
          tag: ref.tag,
          elementId,
          property: field,
          expected: expectedValue,
          actual: actualValue ?? null,
          comparable: false,
          missingReason: 'spacing_missing',
        });
        continue;
      }
      const cmp = compareSpacingValue(expectedValue, actualValue);
      if (!cmp.comparable) {
        recordLayout({
          text: ref.text,
          tag: ref.tag,
          elementId,
          property: field,
          expected: String(expectedValue),
          actual: String(actualValue),
          comparable: false,
          missingReason: cmp.reason || 'incomparable',
        });
      } else {
        recordLayout({
          text: ref.text,
          tag: ref.tag,
          elementId,
          property: field,
          expected: String(expectedValue),
          actual: String(actualValue),
          deltaPx: cmp.deltaPx,
          deviation: `${cmp.deltaPx}px`,
        });
      }
    }
    comparisons.push({ text: ref.text.slice(0, 80), tag: ref.tag, matched: true, checks });
  }
  const refWidth = Number(refSection.rect?.width);
  const localWidth = Number(localProbe.root?.rect?.width);
  const refHeight = Number(refSection.rect?.height);
  const localHeight = Number(localProbe.root?.rect?.height);
  const localViewportWidth = Number(localProbe.viewport?.clientWidth ?? localProbe.viewport?.width);
  if (Number.isFinite(refWidth) && Number.isFinite(localWidth) && Number.isFinite(localViewportWidth)) {
    const scrollbarDelta = Math.abs(localViewportWidth - refWidth);
    if (scrollbarDelta >= 12 && scrollbarDelta <= 17 && Math.abs(localWidth - localViewportWidth) <= 1) {
      warnings.push({
        code: 'baseline_scrollbar_mismatch',
        expectedWidth: roundPx(refWidth),
        actualWidth: roundPx(localWidth),
        deltaPx: roundPx(localWidth - refWidth),
        message: `Possible OS scrollbar width mismatch: baseline section width is ${roundPx(refWidth)}px while live viewport/section width is ${roundPx(localWidth)}px (delta ${roundPx(localWidth - refWidth)}px; centered elements shift by ~${roundPx((localWidth - refWidth) / 2)}px).`,
      });
    }
  }
  recordNumericLayout({ tag: 'section', property: 'sectionWidth', expected: refWidth, actual: localWidth });
  recordNumericLayout({ tag: 'section', property: 'sectionHeight', expected: refHeight, actual: localHeight });
  const sectionChecks = [];
  if (Number.isFinite(refWidth) && Number.isFinite(localWidth)) {
    const diff = Math.abs(refWidth - localWidth);
    sectionChecks.push(makeCheck('sectionWidth', `${roundPx(refWidth)}px`, `${roundPx(localWidth)}px`, diff <= layoutTol, { diffPx: roundPx(diff), tolerancePx: layoutTol, layout: true }));
  }
  if (Number.isFinite(refHeight) && Number.isFinite(localHeight)) {
    const diff = Math.abs(refHeight - localHeight);
    sectionChecks.push(makeCheck('sectionHeight', `${roundPx(refHeight)}px`, `${roundPx(localHeight)}px`, diff <= layoutTol, { diffPx: roundPx(diff), tolerancePx: layoutTol, layout: true }));
  }
  if (sectionChecks.length) comparisons.push({ text: '(section)', tag: 'section', matched: true, checks: sectionChecks });
  if (refSection.backgroundColor && refSection.backgroundColor !== 'rgba(0, 0, 0, 0)') {
    const refBg = colorKey(refSection.backgroundColor);
    const localBg = localProbe.root.backgroundColor ? colorKey(localProbe.root.backgroundColor) : null;
    if (localBg && refBg !== localBg) {
      const check = makeCheck('backgroundColor', refSection.backgroundColor, localProbe.root.backgroundColor, false);
      attributeRows.push({
        viewport: refVp.name,
        text: '(section)',
        tag: 'section',
        property: 'backgroundColor',
        expected: check.expected,
        actual: check.actual,
        deviation: check.deviation,
        pass: false,
        code: 'reference_background_mismatch',
      });
      issues.push({
        code: 'reference_background_mismatch',
        category: 'fidelity',
        message: `Section background: expected ${refSection.backgroundColor}, got ${localProbe.root.backgroundColor}.`,
        property: 'backgroundColor',
        expected: check.expected,
        actual: check.actual,
        deviation: check.deviation,
      });
    }
  }
  const layoutSummary = evaluateLayoutMeasurements(layoutMeasurements, layoutTol);
  return {
    viewport: refVp.name,
    refSectionIndex: refSection.index,
    refSectionName: refSection.name || '',
    refSectionRect: refSection.rect || null,
    matchedTypography: matchedCount,
    referenceTypographyCount: refTypography.length,
    comparisons,
    attributeRows,
    layout: {
      tolerancePx: layoutTol,
      capPx: LAYOUT_TOLERANCE_CAP_PX,
      measurements: layoutMeasurements,
      missingMeasurements,
      elements: layoutElements,
      ambiguousElements,
      measuredCount: layoutSummary.measuredCount,
      maxDeltaPx: layoutSummary.maxDeltaPx,
      failures: layoutSummary.failures,
      contentMissing: warnings.some((w) => w.code === 'reference_text_missing'),
    },
    issues,
    warnings,
  };
}

function comparePixels({
  refDir,
  refVp,
  refSection,
  liveShotFile,
  outDir,
  viewportName,
  threshold,
  layoutTolerancePx = LAYOUT_TOLERANCE_CAP_PX,
  layoutElements = [],
  missingMeasurements = [],
  exceptionRegions = [],
}) {
  const shot = refSection?.screenshot;
  if (!shot || !shot.relativePath) {
    return { blocker: { code: 'baseline_image_missing', message: 'Reference section has no baseline screenshot to compare pixels against.' }, pixel: null };
  }
  const refFile = path.resolve(refDir, shot.relativePath);
  if (!fs.existsSync(refFile)) {
    return { blocker: { code: 'baseline_image_missing', message: `Baseline section image not found: ${shot.relativePath}` }, pixel: null };
  }
  let expected;
  let actual;
  try {
    expected = decodePng(fs.readFileSync(refFile));
    actual = decodePng(fs.readFileSync(liveShotFile));
  } catch (error) {
    return { blocker: { code: 'baseline_image_unreadable', message: `Cannot compare pixels: ${error.message}` }, pixel: null };
  }
  if (Number.isFinite(Number(refVp.width)) && expected.width !== Number(refVp.width)) {
    return {
      blocker: {
        code: 'baseline_image_width_mismatch',
        message: `Baseline section image width ${expected.width}px does not match baseline viewport width ${refVp.width}px; images are not resized to force a match.`,
      },
      pixel: null,
    };
  }
  const diff = diffImages(expected, actual, {
    threshold,
    buildDiff: true,
    maxShiftPx: layoutTolerancePx,
    tolerancePx: layoutTolerancePx,
    elements: layoutElements,
    missingMeasurements,
  });
  const compareDir = path.join(outDir, 'compare');
  ensureDir(compareDir);
  const refCopy = path.join(compareDir, `${viewportName}-reference.png`);
  const liveCopy = path.join(compareDir, `${viewportName}-live.png`);
  const diffFile = path.join(compareDir, `${viewportName}-diff.png`);
  fs.copyFileSync(refFile, refCopy);
  fs.copyFileSync(liveShotFile, liveCopy);
  fs.writeFileSync(diffFile, encodePng(diff.diffImage));
  const regionAnalysis = exceptionRegions.length
    ? analyzeRegionDiff(expected, actual, exceptionRegions)
    : null;
  const { diffImage, ...metrics } = diff;
  return {
    blocker: null,
    pixel: {
      ...metrics,
      ...(regionAnalysis ? { regionAnalysis } : {}),
      artifacts: {
        reference: relativeTo(outDir, refCopy),
        live: relativeTo(outDir, liveCopy),
        diff: relativeTo(outDir, diffFile),
      },
    },
  };
}

async function runInteractionChecks(session, checks, viewportName) {
  const results = [];
  const runAction = async (action) => {
    switch (action.type) {
      case 'wait':
        await sleep(Number(action.ms || 300));
        return { ok: true };
      case 'click': {
        const clicked = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          el.click();
          return true;
        }, { args: [action.selector] });
        if (!clicked) return { ok: false, detail: `selector not found: ${action.selector}` };
        await sleep(Number(action.afterMs ?? 350));
        return { ok: true };
      }
      case 'hover': {
        const rect = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, { args: [action.selector] });
        if (!rect) return { ok: false, detail: `selector not found: ${action.selector}` };
        await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
        await sleep(Number(action.afterMs ?? 350));
        return { ok: true };
      }
      case 'press': {
        await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: action.key, code: action.code || action.key, windowsVirtualKeyCode: action.keyCode || 0 });
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: action.key, code: action.code || action.key, windowsVirtualKeyCode: action.keyCode || 0 });
        await sleep(Number(action.afterMs ?? 250));
        return { ok: true };
      }
      case 'expectVisible': {
        const visible = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
        }, { args: [action.selector] });
        return { ok: Boolean(visible), detail: visible ? 'visible' : `not visible: ${action.selector}` };
      }
      case 'expectHidden': {
        const visible = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
        }, { args: [action.selector] });
        return { ok: !visible, detail: !visible ? 'hidden' : `still visible: ${action.selector}` };
      }
      case 'expectText': {
        const text = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          return el ? (el.innerText || el.textContent || '') : null;
        }, { args: [action.selector] });
        if (text === null) return { ok: false, detail: `selector not found: ${action.selector}` };
        const ok = action.contains ? text.includes(action.contains) : (action.equals ? normalize(text) === normalize(action.equals) : text.length > 0);
        return { ok, detail: ok ? 'text matched' : `text was "${normalize(text).slice(0, 120)}"` };
      }
      case 'expectAttribute': {
        const value = await session.evaluate((selector, attr) => {
          const el = document.querySelector(selector);
          return el ? el.getAttribute(attr) : null;
        }, { args: [action.selector, action.attribute] });
        const ok = action.contains ? String(value || '').includes(action.contains) : value === action.value;
        return { ok, detail: `attribute ${action.attribute}=${JSON.stringify(value)}` };
      }
      case 'expectCount': {
        const count = await session.evaluate((selector) => document.querySelectorAll(selector).length, { args: [action.selector] });
        const ok = action.min !== undefined ? count >= action.min : action.equals !== undefined ? count === action.equals : count > 0;
        return { ok, detail: `count=${count}` };
      }
      case 'eval': {
        const value = await session.evaluate(action.expression);
        const ok = action.expect !== undefined ? value === action.expect : Boolean(value);
        return { ok, detail: `value=${JSON.stringify(value)}` };
      }
      default:
        return { ok: false, detail: `unknown action type: ${action.type}` };
    }
  };
  for (const check of checks || []) {
    const steps = [];
    let ok = true;
    for (const action of check.actions || []) {
      try {
        const result = await runAction(action);
        steps.push({ action: action.type, ...result });
        if (!result.ok) {
          ok = false;
          if (action.optional) continue;
          break;
        }
      } catch (error) {
        steps.push({ action: action.type, ok: false, detail: error.message });
        ok = false;
        break;
      }
    }
    results.push({ name: check.name || 'unnamed check', viewport: viewportName, ok, steps });
  }
  return results;
}

function loadBlueprintViewportDecls(config, runId) {
  if (!runId) return {};
  try {
    const blueprint = readJson(workspacePaths(config, runId).blueprint, null);
    if (!blueprint) return {};
    const ds = blueprint.designSource || {};
    const expectations = blueprint.expectations || {};
    const fidelity = expectations.fidelity || {};
    return {
      compare: ds.compareViewports ?? fidelity.compareViewports ?? null,
      responsive: ds.responsiveOnlyViewports ?? fidelity.responsiveOnlyViewports ?? null,
    };
  } catch {
    return {};
  }
}

function markAcceptedRows(rows, acceptedIssues) {
  return (rows || []).map((row) => {
    if (row.pass) return { ...row, accepted: false };
    const hit = (acceptedIssues || []).find((a) => a.code === row.code && (!a.property || a.property === row.property) && (!a.text || a.text === row.text));
    return hit ? { ...row, accepted: true, exception: hit.exception } : { ...row, accepted: false };
  });
}

export async function runQa(config, options) {
  const outDir = path.resolve(options.outDir);
  ensureDir(outDir);
  const url = options.url || profileUrl(config, { profileId: options.profileId });
  const selector = options.selector || null;
  const referencePath = options.referencePath ? path.resolve(options.referencePath) : null;
  const refDir = referencePath ? path.dirname(referencePath) : null;
  let refBaseline = null;
  let baselineMissing = false;
  if (referencePath) {
    try {
      refBaseline = fs.existsSync(referencePath) ? readJson(referencePath) : null;
      if (!refBaseline) baselineMissing = true;
    } catch {
      refBaseline = null;
      baselineMissing = true;
    }
  }
  const technicalOnly = Boolean(options.technicalOnly) || !referencePath;
  const effectiveBaseline = technicalOnly ? null : refBaseline;
  let viewports = resolveViewports(config, { viewports: options.viewports });
  if (!options.viewports && effectiveBaseline?.viewports?.length) {
    viewports = effectiveBaseline.viewports.map((v) => ({ name: v.name, width: v.width, height: v.height }));
  }
  const refSectionIndex = options.refSection !== undefined && options.refSection !== null && options.refSection !== ''
    ? Number(options.refSection)
    : null;
  const blueprintDecls = loadBlueprintViewportDecls(config, options.runId);
  const declaredCompare = options.compareViewports ?? blueprintDecls.compare ?? null;
  const declaredResponsive = options.responsiveViewports ?? blueprintDecls.responsive ?? null;
  const plan = buildViewportPlan({
    requestedViewports: viewports,
    baseline: effectiveBaseline,
    declaredCompare,
    declaredResponsive,
    baselineMissing: Boolean(referencePath && baselineMissing),
  });
  const exceptions = normalizeExceptions(options.exceptions);
  const rawPixelThreshold = Number(options.pixelThreshold);
  const pixelThreshold = Number.isFinite(rawPixelThreshold) ? Math.max(0, rawPixelThreshold) : 0;
  const layoutTolerancePx = resolveLayoutTolerancePx(config.qa?.tolerance);
  const allowPlaceholderLinks = Boolean(options.allowPlaceholderLinks);
  const overlaySection = Boolean(options.overlay);
  const ignoreLinkSelectors = Array.isArray(config.qa?.ignoreLinkSelectors) ? config.qa.ignoreLinkSelectors : [];

  let interactionChecks = options.interactions || [];
  if (options.checksFile) {
    const checks = readJson(path.resolve(options.checksFile));
    interactionChecks = [...interactionChecks, ...(checks.interactions || checks.checks || [])];
  }
  const browser = await openBrowser(config, {
    headed: Boolean(options.headed),
    attachPort: options.attachPort,
    targetMatch: options.targetMatch,
    persistProfile: Boolean(options.persistProfile),
    forceHeaded: Boolean(options.headed),
  });
  const viewportResults = [];
  try {
    for (const vp of viewports) {
      const planVp = plan.viewports.find((v) => v.name === vp.name) || { role: 'unverified', baselineViewport: null, blocker: null };
      const refVp = effectiveBaseline?.viewports?.find((v) => v.name === vp.name) || null;
      browser.session.resetDiagnostics();
      await browser.session.setViewport(vp.width, vp.height);
      await browser.session.navigate(url, { timeout: options.timeout ?? 60000, settleMs: options.settleMs ?? 1000 });
      await browser.session.evaluate(preparePageForCapture, { args: [{ waitMs: options.waitMs ?? 500 }] });
      await browser.session.evaluate('window.scrollTo(0, 0); true;');
      await sleep(250);
      let effectiveSelector = selector;
      if (!effectiveSelector && options.sectionId) {
        effectiveSelector = `[data-id="${String(options.sectionId).replace(/"/g, '\\"')}"], .elementor-element-${String(options.sectionId).replace(/[^A-Za-z0-9_-]/g, '')}`;
      }
      let probe = await browser.session.evaluate(collectQaProbeData, { args: [{ selector: effectiveSelector, maxText: options.maxText ?? 220, ignoreLinkSelectors }] });
      if (probe.error && options.sectionId && !selector) {
        probe = await browser.session.evaluate(collectQaProbeData, { args: [{ selector: `[data-id="${String(options.sectionId).replace(/"/g, '\\"')}"]`, maxText: options.maxText ?? 220, ignoreLinkSelectors }] });
      }
      const technicalIssues = [];
      const technicalWarnings = [];
      const fidelityIssues = [];
      const fidelityWarnings = [];
      const fidelityBlockers = [];
      if (planVp.blocker) fidelityBlockers.push(planVp.blocker);
      const sectionFound = !probe.error;
      if (!sectionFound) {
        const sectionError = probe.error;
        fidelityBlockers.push({ code: 'section_not_found', message: sectionError });
        probe = { error: sectionError, url, viewport: { width: vp.width, height: vp.height }, root: null, images: [], links: [], textSamples: [], overflowEls: [], documentOverflow: false };
      } else {
        const broken = (probe.images || []).filter((img) => img.visible && (!img.complete || img.naturalWidth === 0));
        for (const img of broken.slice(0, 20)) {
          technicalIssues.push({ code: 'broken_image', category: 'technical', message: `Image failed to load or has no natural size: ${img.src}`, src: img.src });
        }
        for (const img of (probe.images || []).filter((i) => i.visible && /^data:/i.test(i.src))) {
          technicalWarnings.push({ code: 'data_uri_image', message: `Image uses a data: URI: ${img.src.slice(0, 80)}…` });
        }
        for (const link of probe.links || []) {
          const linkIssue = classifyLink(link.href, link.hrefAttribute, { allowPlaceholderLinks });
          if (!linkIssue) continue;
          const hrefDisplay = link.hrefAttribute || link.href;
          const textDisplay = normalize(link.text).slice(0, 50);
          if (link.ignoredBySelector) {
            technicalWarnings.push({
              code: 'ignored_module_link',
              selector: link.ignoredBySelector,
              message: `Link "${textDisplay}" -> ${hrefDisplay}: ignored via qa.ignoreLinkSelectors ("${link.ignoredBySelector}").`,
              href: hrefDisplay,
            });
          } else if (linkIssue.warningOnly) {
            technicalWarnings.push({
              code: linkIssue.code,
              message: `Link "${textDisplay}" -> ${hrefDisplay}: ${linkIssue.reason}`,
              href: hrefDisplay,
            });
          } else {
            technicalIssues.push({
              code: linkIssue.code,
              category: 'technical',
              message: `Link "${textDisplay}" -> ${hrefDisplay}: ${linkIssue.reason}`,
              href: hrefDisplay,
            });
          }
        }
        if (probe.documentOverflow) technicalIssues.push({ code: 'horizontal_overflow_document', category: 'technical', message: `Document scrollWidth ${probe.viewport.scrollWidth}px exceeds viewport ${vp.width}px.` });
        for (const el of (probe.overflowEls || []).slice(0, 15)) {
          const list = ['absolute', 'fixed'].includes(el.position) ? technicalWarnings : technicalIssues;
          list.push({ code: list === technicalIssues ? 'horizontal_overflow_element' : 'offcanvas_overflow_element', category: 'technical', message: `<${el.tag} class="${el.classes}"> extends outside viewport: x=${el.rect.x}, width=${el.rect.width}.`, element: el });
        }
        if (effectiveSelector) {
          const bg = await browser.session.evaluate((sel) => {
            const el = document.querySelector(sel);
            return el ? getComputedStyle(el).backgroundColor : null;
          }, { args: [effectiveSelector] });
          if (bg) probe.root.backgroundColor = bg;
        }
      }
      const fullShotFile = path.join(outDir, 'screenshots', `${vp.name}-full.png`);
      const fullShot = await browser.session.fullPageScreenshot(fullShotFile, { maxHeight: options.maxScreenshotHeight ?? 20000 });
      let sectionShot = null;
      if (sectionFound && probe.root?.rect) {
        const sectionFile = path.join(outDir, 'screenshots', `${vp.name}-section.png`);
        sectionShot = await browser.session.screenshotRect(sectionFile, {
          x: 0,
          y: Math.max(0, probe.root.rect.y),
          width: vp.width,
          height: Math.max(1, probe.root.rect.height),
        });
        sectionShot.relativePath = relativeTo(outDir, sectionFile);
      }
      const diagnostics = {
        consoleErrors: browser.session.consoleMessages.filter((m) => m.type === 'error' || m.type === 'assert').slice(-50),
        logErrors: browser.session.consoleMessages.filter((m) => m.type === 'log-error').slice(-50),
        exceptions: browser.session.exceptions.slice(-30),
        failedRequests: browser.session.failedRequests.slice(-50),
        badResponses: browser.session.responses.filter((r) => r.status >= 400 && !/favicon/i.test(r.url)).slice(-50),
      };
      if (diagnostics.exceptions.length) technicalWarnings.push({ code: 'page_exception', message: `${diagnostics.exceptions.length} uncaught exception(s) in console.` });
      if (diagnostics.badResponses.length) technicalWarnings.push({ code: 'http_error_response', message: `${diagnostics.badResponses.length} HTTP >=400 response(s).` });
      const interactionResults = interactionChecks.length ? await runInteractionChecks(browser.session, interactionChecks, vp.name) : [];
      for (const result of interactionResults) {
        if (!result.ok) {
          technicalIssues.push({
            code: 'interaction_failed',
            category: 'technical',
            message: `Interaction check "${result.name}" failed: ${result.steps.find((s) => !s.ok)?.detail || 'unknown'}`,
            check: result,
          });
        }
      }

      let referenceComparison = null;
      let pixel = null;
      let attributeRows = [];
      let fidelityStatus = 'NOT_VERIFIED';
      let pixelPerfect = false;
      let layoutVerification = null;
      if (planVp.role === 'compare' && sectionFound && effectiveBaseline && refVp) {
        const resolved = resolveReferenceSection({ refDir, refVp, refSectionIndex, localProbe: probe });
        if (resolved.blocker) {
          fidelityBlockers.push(resolved.blocker);
        } else {
          referenceComparison = compareWithReference({ refVp, refSection: resolved.refSection, details: resolved.details, localProbe: probe, config });
          fidelityIssues.push(...referenceComparison.issues);
          fidelityWarnings.push(...referenceComparison.warnings);
          attributeRows = [...(referenceComparison.attributeRows || [])];
          if (overlaySection) {
            fidelityBlockers.push({
              code: 'overlay_background_not_comparable',
              message: 'Section marked as overlay (transparent background over another section); bitmap pixel diff skipped.',
            });
            attributeRows.push({
              viewport: vp.name,
              text: '(section image)',
              tag: 'pixel',
              property: 'pixelDiff',
              expected: 'overlay section (bitmap not comparable)',
              actual: 'skipped via --overlay',
              deviation: 'n/a',
              pass: false,
              code: 'overlay_background_not_comparable',
            });
          } else if (sectionShot?.relativePath) {
            const pixelResult = comparePixels({
              refDir,
              refVp,
              refSection: resolved.refSection,
              liveShotFile: path.join(outDir, sectionShot.relativePath),
              outDir,
              viewportName: vp.name,
              threshold: pixelThreshold,
              layoutTolerancePx,
              layoutElements: referenceComparison?.layout?.elements || [],
              missingMeasurements: referenceComparison?.layout?.missingMeasurements || [],
              exceptionRegions: exceptions
                .filter((ex) => ex.code === 'pixel_diff' && ex.viewport === vp.name)
                .map((ex) => ex.region),
            });
            if (pixelResult.blocker) {
              fidelityBlockers.push(pixelResult.blocker);
            } else {
              pixel = pixelResult.pixel;
              const absoluteDiffPixels = pixel.absoluteDiffPixels ?? pixel.diffPixels ?? 0;
              const toleranceExceededPixels = pixel.toleranceExceededPixels ?? 0;
              pixelPerfect = pixel.identical === true
                && absoluteDiffPixels === 0
                && pixel.sizeMatch === true
                && pixel.resized !== true;
              if (pixelPerfect) {
                attributeRows.push({
                  viewport: vp.name,
                  text: '(section image)',
                  tag: 'pixel',
                  property: 'pixelDiff',
                  expected: '0 px absolute (threshold 0, 100% exact)',
                  actual: `${absoluteDiffPixels} px absolute (${pixel.matchPercent}% exact); ${toleranceExceededPixels} px above tolerance (threshold ${pixel.threshold})`,
                  deviation: `${absoluteDiffPixels} px absolute`,
                  pass: true,
                  code: null,
                });
              } else {
                const pixelLayout = pixel.layoutAnalysis || null;
                const refLayout = referenceComparison?.layout || null;
                const measurements = refLayout?.measurements || [];
                const missing = refLayout?.missingMeasurements || [];
                const measured = evaluateLayoutMeasurements(measurements, layoutTolerancePx);
                const geometryFailures = refLayout?.failures || [];
                const nonLayoutIssues = fidelityIssues.filter((issue) => issue.code !== 'reference_geometry_mismatch');
                const contentMissing = refLayout?.contentMissing === true;
                const nonLayoutOk = nonLayoutIssues.length === 0 && !contentMissing;
                const elementBased = pixelLayout?.elementBased === true;
                const layoutStatus = pixelLayout?.status || 'NOT_VERIFIED';
                const verifierBlockers = Array.isArray(pixelLayout?.blockers) ? pixelLayout.blockers : [];
                const verifierIssues = Array.isArray(pixelLayout?.issues) ? pixelLayout.issues : [];
                const verifierElements = Array.isArray(pixelLayout?.elements) ? pixelLayout.elements : [];
                const elementsPerAxisOk = verifierElements.length > 0 && verifierElements.every((element) => (
                  element.verified === true
                  && Number.isFinite(Number(element.shiftX))
                  && Number.isFinite(Number(element.shiftY))
                  && Math.abs(Number(element.shiftX)) <= layoutTolerancePx
                  && Math.abs(Number(element.shiftY)) <= layoutTolerancePx
                  && Number(element.widthDelta || 0) === 0
                  && Number(element.heightDelta || 0) === 0
                ));
                const measurementsComplete = measurements.length > 0
                  && missing.length === 0
                  && measured.measuredCount === measurements.length
                  && geometryFailures.length === 0;
                const verifierPass = layoutStatus === 'PASS'
                  && pixelLayout?.layoutOnly === true
                  && elementBased
                  && pixelLayout?.elementsVerified === true
                  && verifierBlockers.length === 0
                  && verifierIssues.length === 0
                  && elementsPerAxisOk
                  && Number.isFinite(Number(pixelLayout?.tolerancePx ?? layoutTolerancePx))
                  && Number(pixelLayout?.tolerancePx ?? layoutTolerancePx) <= LAYOUT_TOLERANCE_CAP_PX;
                const maxDeltaPx = Number.isFinite(Number(pixelLayout?.maxDeltaPx))
                  ? Number(pixelLayout.maxDeltaPx)
                  : measured.maxDeltaPx;
                const withinTolerance = verifierPass
                  && measurementsComplete
                  && maxDeltaPx !== null
                  && maxDeltaPx <= layoutTolerancePx
                  && nonLayoutOk;
                const sizeNote = pixel.sizeMatch ? '' : ` Reference image ${pixel.expectedSize.width}x${pixel.expectedSize.height}, live section ${pixel.actualSize.width}x${pixel.actualSize.height} (not resized).`;
                const pixelIssueBase = {
                  code: 'pixel_diff',
                  category: 'fidelity',
                  property: 'pixelDiff',
                  expected: '0 px absolute',
                  actual: `${absoluteDiffPixels} px absolute`,
                  deviation: `${absoluteDiffPixels} px absolute`,
                  pixel: {
                    absoluteDiffPixels,
                    toleranceExceededPixels,
                    toleranceDiffPixels: toleranceExceededPixels,
                    diffPixels: absoluteDiffPixels,
                    nonOverlapPixels: pixel.nonOverlapPixels,
                    totalPixels: pixel.totalPixels,
                    matchPercent: pixel.matchPercent,
                    sizeMatch: pixel.sizeMatch,
                    threshold: pixel.threshold,
                    layoutOnly: verifierPass,
                  },
                };
                if (withinTolerance) {
                  layoutVerification = {
                    verified: true,
                    status: 'PASS',
                    withinTolerance: true,
                    onlyLayout: true,
                    elementBased: true,
                    elementsVerified: true,
                    tolerancePx: layoutTolerancePx,
                    capPx: LAYOUT_TOLERANCE_CAP_PX,
                    maxDeltaPx,
                    measuredCount: measured.measuredCount,
                    elements: verifierElements,
                    missingMeasurements: [],
                    failures: [],
                    blockers: [],
                    issues: [],
                    pixelLayoutOnly: true,
                    sizeWithinTolerance: true,
                    nonLayoutIssueCount: 0,
                    reason: 'layout_shift_only',
                  };
                  attributeRows.push({
                    viewport: vp.name,
                    text: '(section image)',
                    tag: 'pixel',
                    property: 'pixelDiff',
                    expected: '0 px absolute (threshold 0, 100% exact)',
                    actual: `${absoluteDiffPixels} px absolute (${pixel.matchPercent}% exact); layout-only shift verified per element <= ${layoutTolerancePx}px per axis (max measured delta ${maxDeltaPx}px, ${verifierElements.length} element(s)); ${toleranceExceededPixels} px above --pixel-threshold ${pixel.threshold}`,
                    deviation: `${absoluteDiffPixels} px absolute (layout-only <= ${maxDeltaPx}px)`,
                    pass: true,
                    code: null,
                    withinTolerance: true,
                    layout: true,
                    elementBased: true,
                    elements: verifierElements.map((element) => ({ id: element.id, label: element.label, shiftX: element.shiftX, shiftY: element.shiftY })),
                  });
                } else {
                  const confirmedFailure = layoutStatus === 'FAIL'
                    || verifierIssues.length > 0
                    || geometryFailures.length > 0
                    || !nonLayoutOk;
                  const failingIssue = verifierIssues[0] || geometryFailures[0] || null;
                  const failingElement = failingIssue?.element || failingIssue?.elementId || failingIssue?.text || null;
                  const failingRegion = failingIssue?.region || pixelLayout?.failingRegion || null;
                  const layoutReason = layoutStatus === 'FAIL' && pixelLayout?.reason
                    ? pixelLayout.reason
                    : geometryFailures.length > 0
                      ? 'layout_delta_exceeds_tolerance'
                      : !nonLayoutOk
                        ? 'non_layout_difference'
                        : pixelLayout?.reason || verifierBlockers[0]?.reason || 'layout_measurement_missing';
                  if (confirmedFailure) {
                    const detailMessage = failingIssue?.message
                      || (contentMissing
                        ? 'Reference text/content is missing in the live section.'
                        : nonLayoutIssues[0]?.message
                          || 'Non-layout difference prevents layout tolerance.');
                    layoutVerification = {
                      verified: false,
                      status: 'FAIL',
                      withinTolerance: false,
                      onlyLayout: false,
                      elementBased,
                      elementsVerified: false,
                      tolerancePx: layoutTolerancePx,
                      capPx: LAYOUT_TOLERANCE_CAP_PX,
                      maxDeltaPx,
                      measuredCount: measured.measuredCount,
                      elements: verifierElements,
                      missingMeasurements: missing,
                      failures: geometryFailures,
                      blockers: [],
                      issues: verifierIssues.length ? verifierIssues : [{
                        code: layoutReason,
                        reason: layoutReason,
                        element: failingElement,
                        region: failingRegion,
                        message: detailMessage,
                      }],
                      pixelLayoutOnly: false,
                      sizeWithinTolerance: pixelLayout?.sizeWithinTolerance !== false,
                      nonLayoutIssueCount: nonLayoutIssues.length,
                      reason: layoutReason,
                      element: failingElement,
                      region: failingRegion,
                    };
                    attributeRows.push({
                      viewport: vp.name,
                      text: '(section image)',
                      tag: 'pixel',
                      property: 'pixelDiff',
                      expected: '0 px absolute (threshold 0, 100% exact)',
                      actual: `${absoluteDiffPixels} px absolute (${pixel.matchPercent}% exact); ${toleranceExceededPixels} px above tolerance (threshold ${pixel.threshold}); layout tolerance FAILED (${layoutReason})${failingElement ? `; element ${failingElement}` : ''}`,
                      deviation: `${absoluteDiffPixels} px absolute`,
                      pass: false,
                      code: 'pixel_diff',
                      layout: false,
                      layoutReason,
                      element: failingElement,
                      region: failingRegion,
                    });
                    fidelityIssues.push({
                      ...pixelIssueBase,
                      message: `${absoluteDiffPixels} of ${pixel.totalPixels} pixel(s) differ by exact RGBA comparison (threshold 0; ${pixel.matchPercent}% exact match); ${toleranceExceededPixels} pixel(s) above tolerance ${pixel.threshold}. Layout tolerance not granted (${layoutReason}). ${detailMessage}${sizeNote}`,
                      layoutReason,
                      element: failingElement,
                      region: failingRegion,
                      layoutIssue: failingIssue || null,
                    });
                  } else {
                    const blockerList = [];
                    if (verifierBlockers.length) blockerList.push(...verifierBlockers);
                    if (!blockerList.length && missing.length) {
                      for (const entry of missing) {
                        const code = entry.reason === 'element_match_ambiguous' ? 'element_match_ambiguous'
                          : entry.reason === 'element_match_missing' ? 'element_unmatched'
                            : 'layout_measurement_missing';
                        const label = entry.element || entry.elementId || entry.text || '(unknown)';
                        blockerList.push({
                          code,
                          layout: true,
                          reason: entry.reason || code,
                          element: entry.elementId || entry.element || label,
                          label,
                          property: entry.property || null,
                          message: code === 'element_match_ambiguous'
                            ? `Element match is ambiguous for "${label}"; cannot verify layout shift.`
                            : code === 'element_unmatched'
                              ? `Element "${label}" is missing/unmatched between baseline and live section.`
                              : `Layout measurement is missing for "${label}" (${entry.property || 'rect'}); cannot verify layout shift.`,
                        });
                      }
                    }
                    if (!blockerList.length) {
                      blockerList.push({
                        code: 'layout_measurement_missing',
                        layout: true,
                        reason: layoutReason,
                        element: pixelLayout?.failingElement || null,
                        region: pixelLayout?.failingRegion || null,
                        message: pixelLayout?.blockers?.[0]?.message
                          || (measurements.length === 0
                            ? 'No layout geometry measurements/elements are available; pixel differences cannot be attributed to a measured element shift.'
                            : `Layout tolerance is NOT VERIFIED (${layoutReason}).`),
                      });
                    }
                    fidelityBlockers.push(...blockerList);
                    const firstBlocker = blockerList[0];
                    layoutVerification = {
                      verified: false,
                      status: 'NOT_VERIFIED',
                      withinTolerance: false,
                      onlyLayout: false,
                      elementBased,
                      elementsVerified: false,
                      tolerancePx: layoutTolerancePx,
                      capPx: LAYOUT_TOLERANCE_CAP_PX,
                      maxDeltaPx,
                      measuredCount: measured.measuredCount,
                      elements: verifierElements,
                      missingMeasurements: missing,
                      failures: geometryFailures,
                      blockers: blockerList,
                      issues: verifierIssues,
                      pixelLayoutOnly: false,
                      sizeWithinTolerance: pixelLayout?.sizeWithinTolerance !== false,
                      nonLayoutIssueCount: nonLayoutIssues.length,
                      reason: firstBlocker.reason || layoutReason,
                      element: firstBlocker.element || null,
                      region: firstBlocker.region || null,
                    };
                    attributeRows.push({
                      viewport: vp.name,
                      text: '(section image)',
                      tag: 'pixel',
                      property: 'pixelDiff',
                      expected: '0 px absolute (threshold 0, 100% exact)',
                      actual: `${absoluteDiffPixels} px absolute (${pixel.matchPercent}% exact); ${toleranceExceededPixels} px above tolerance (threshold ${pixel.threshold}); layout tolerance NOT VERIFIED (${firstBlocker.reason || layoutReason})${firstBlocker.element ? `; element ${firstBlocker.element}` : ''}`,
                      deviation: `${absoluteDiffPixels} px absolute (layout not verified)`,
                      pass: false,
                      code: firstBlocker.code || null,
                      layout: true,
                      layoutReason: firstBlocker.reason || layoutReason,
                      element: firstBlocker.element || null,
                      region: firstBlocker.region || null,
                    });
                  }
                }

              }
            }
          } else {
            fidelityBlockers.push({ code: 'live_section_screenshot_missing', message: 'Live section screenshot could not be captured for pixel comparison.' });
          }
          if (!fidelityBlockers.length && pixel) {
            if (fidelityIssues.length) fidelityStatus = 'DIFF';
            else if (pixelPerfect) fidelityStatus = 'MATCH';
            else if (layoutVerification?.verified === true) fidelityStatus = 'WITHIN_TOLERANCE';
            else fidelityStatus = 'NOT_VERIFIED';
          }
        }
      }

      viewportResults.push({
        name: vp.name,
        width: vp.width,
        height: vp.height,
        url,
        selector: effectiveSelector,
        role: planVp.role,
        roleReason: planVp.roleReason || null,
        baselineViewport: planVp.baselineViewport || null,
        screenshot: {
          full: { relativePath: relativeTo(outDir, fullShot.path), ...fullShot },
          section: sectionShot ? { relativePath: sectionShot.relativePath, width: sectionShot.width, height: sectionShot.height } : null,
        },
        probe,
        reference: referenceComparison,
        interactions: interactionResults,
        diagnostics,
        technicalIssues,
        technicalWarnings,
        fidelityIssues,
        fidelityWarnings,
        fidelityBlockers,
        fidelityStatus,
        pixel,
        pixelPerfect,
        layout: layoutVerification,
        attributeRows,
        technicalStatus: sectionFound ? (technicalIssues.length ? 'FAIL' : 'PASS') : 'NOT_VERIFIED',
      });
    }
  } finally {
    browser.close();
  }

  const verdict = computeQaVerdict({
    mode: plan.mode,
    globalBlockers: plan.globalBlockers,
    globalWarnings: plan.warnings,
    exceptions,
    requiredCompareViewports: plan.requiredCompareViewports,
    viewports: viewportResults.map((vp) => ({
      name: vp.name,
      role: vp.role,
      technicalStatus: vp.technicalStatus,
      technicalIssues: vp.technicalIssues,
      fidelityStatus: vp.fidelityStatus,
      fidelityIssues: vp.fidelityIssues,
      fidelityBlockers: vp.fidelityBlockers,
      pixelPerfect: vp.pixelPerfect,
      pixel: vp.pixel,
      layout: vp.layout,
    })),
  });
  const verdictByName = new Map(verdict.viewports.map((vp) => [vp.name, vp]));

  const reportViewports = viewportResults.map((vp) => {
    const v = verdictByName.get(vp.name);
    const acceptedIssues = v?.acceptedIssues || [];
    const attributeRows = markAcceptedRows(vp.attributeRows, acceptedIssues);
    const issues = [
      ...(v?.technicalIssues || []).map((i) => ({ viewport: vp.name, ...i })),
      ...(v?.fidelityIssues || []).map((i) => ({ viewport: vp.name, ...i })),
    ];
    const warnings = [
      ...vp.technicalWarnings.map((i) => ({ viewport: vp.name, ...i })),
      ...vp.fidelityWarnings.map((i) => ({ viewport: vp.name, ...i })),
    ];
    return {
      name: vp.name,
      width: vp.width,
      height: vp.height,
      url: vp.url,
      selector: vp.selector,
      role: vp.role,
      roleReason: vp.roleReason,
      baselineViewport: vp.baselineViewport,
      screenshot: vp.screenshot,
      root: vp.probe.error ? null : {
        tag: vp.probe.root.tag,
        rect: vp.probe.root.rect,
        sectionCount: vp.probe.root.sectionCount,
        textSnippet: vp.probe.root.textSnippet,
        backgroundColor: vp.probe.root.backgroundColor || null,
      },
      counts: {
        images: vp.probe.images?.length || 0,
        links: vp.probe.links?.length || 0,
        textSamples: vp.probe.textSamples?.length || 0,
      },
      overflowEls: vp.probe.overflowEls || [],
      reference: vp.reference,
      interactions: vp.interactions,
      diagnostics: vp.diagnostics,
      technical: { status: v?.technicalStatus || 'NOT_VERIFIED', issues: v?.technicalIssues || [] },
      fidelity: {
        status: v?.fidelityStatus || 'NOT_VERIFIED',
        pixel: vp.pixel,
        pixelPerfect: vp.pixelPerfect,
        layout: vp.layout,
        withinTolerance: v?.fidelityStatus === 'WITHIN_TOLERANCE',
        artifacts: vp.pixel?.artifacts || null,
        issues: v?.fidelityIssues || [],
        acceptedIssues,
        blockers: v?.fidelityBlockers || [],
        attributeTable: attributeRows,
        warnings: vp.fidelityWarnings,
      },
      issues,
      warnings,
    };
  });

  const allIssues = reportViewports.flatMap((v) => v.issues);
  const allWarnings = [
    ...plan.warnings,
    ...reportViewports.flatMap((v) => v.warnings),
  ];
  const attributeTable = reportViewports.flatMap((v) => v.fidelity.attributeTable || []);
  const fidelityViewports = reportViewports.map((v) => ({
    name: v.name,
    role: v.role,
    roleReason: v.roleReason,
    status: v.fidelity.status,
    pixel: v.fidelity.pixel,
    layout: v.fidelity.layout,
    withinTolerance: v.fidelity.withinTolerance,
    reference: v.reference ? {
      matched: true,
      refSectionIndex: v.reference.refSectionIndex,
      refSectionName: v.reference.refSectionName,
      matchedTypography: v.reference.matchedTypography,
      referenceTypographyCount: v.reference.referenceTypographyCount,
      comparisons: v.reference.comparisons,
      refScreenshot: v.reference.refScreenshot || null,
    } : null,
    artifacts: v.fidelity.artifacts,
    issues: v.fidelity.issues,
    acceptedIssues: v.fidelity.acceptedIssues,
    blockers: v.fidelity.blockers,
    attributeTable: v.fidelity.attributeTable,
    warnings: v.fidelity.warnings,
  }));
  const report = {
    schemaVersion: 2,
    kind: 'leo-ui-kit.qa-report',
    generatedAt: nowIso(),
    mode: plan.mode,
    ok: verdict.ok,
    verified: verdict.verified,
    match100: verdict.match100,
    withinTolerance: verdict.withinTolerance,
    statusLabel: verdict.statusLabel,
    url,
    selector,
    outDir,
    reference: referencePath ? {
      path: referencePath,
      exists: Boolean(refBaseline),
      hash: refBaseline?.source?.hash || null,
      sourceType: refBaseline?.source?.type || null,
      refSectionIndex,
    } : null,
    summary: {
      status: verdict.status,
      statusLabel: verdict.statusLabel,
      technical: verdict.technical,
      fidelity: verdict.fidelity,
      match100: verdict.match100,
      withinTolerance: verdict.withinTolerance,
      layoutTolerancePx,
      layoutToleranceCapPx: LAYOUT_TOLERANCE_CAP_PX,
      issues: allIssues.length,
      warnings: allWarnings.length,
      blockers: verdict.blockers.length,
      acceptedExceptions: verdict.acceptedExceptions.length,
      viewports: reportViewports.map((v) => ({
        name: v.name,
        width: v.width,
        height: v.height,
        role: v.role,
        technical: v.technical.status,
        fidelity: v.fidelity.status,
        issues: v.issues.length,
        warnings: v.warnings.length,
      })),
    },
    technical: {
      status: verdict.technical,
      issues: verdict.technicalIssues,
    },
    fidelity: {
      status: verdict.fidelity,
      match100: verdict.match100,
      withinTolerance: verdict.withinTolerance,
      layoutTolerance: {
        tolerancePx: layoutTolerancePx,
        capPx: LAYOUT_TOLERANCE_CAP_PX,
        appliesTo: ['position', 'size', 'spacing'],
      },
      baselinePath: referencePath,
      sourceType: refBaseline?.source?.type || null,
      refSectionIndex,
      compareViewports: plan.requiredCompareViewports,
      responsiveOnlyViewports: plan.responsiveOnlyViewports,
      blockers: verdict.blockers,
      acceptedExceptions: verdict.acceptedExceptions,
      attributeTable,
      viewports: fidelityViewports,
    },
    exceptions: normalizeExceptions(exceptions),
    viewports: reportViewports,
    issues: allIssues,
    warnings: allWarnings,
  };
  writeJson(path.join(outDir, 'qa-report.json'), report);
  writeText(path.join(outDir, 'qa-report.html'), buildQaHtml(report, outDir));
  return report;
}

export function buildQaHtml(report, baseDir) {
  const summary = report.summary || {};
  const status = summary.status || (report.ok ? 'PASS' : 'FAIL');
  const match100 = report.match100 === true && status === 'PASS';
  const withinTolerance = status === 'PASS_WITHIN_TOLERANCE' && match100 !== true;
  const rawStatusLabel = report.statusLabel || summary.statusLabel || QA_STATUS_LABEL[status] || '';
  const statusLabel = status === 'PASS' && !match100 ? 'ĐẠT' : rawStatusLabel;
  const badgeClass = (value) => {
    if (value === 'PASS' || value === 'MATCH') return 'PASS';
    if (value === 'PASS_WITHIN_TOLERANCE' || value === 'WITHIN_TOLERANCE') return 'PASS_WITHIN_TOLERANCE';
    if (value === 'PASS_WITH_EXCEPTIONS') return 'PASS_WITH_EXCEPTIONS';
    if (value === 'FAIL' || value === 'DIFF') return 'FAIL';
    return 'NOT_VERIFIED';
  };
  const img = (rel, label) => {
    if (!rel) return '<div class="missing">No image</div>';
    return `<figure><figcaption>${escapeHtml(label)}</figcaption><img src="${escapeHtml(rel)}" alt="${escapeHtml(label)}"></figure>`;
  };
  const issueRows = (items, withCategory = false) => items.length
    ? items.map((i) => `<tr><td>${escapeHtml(i.viewport || '')}</td>${withCategory ? `<td>${escapeHtml(i.category || '')}</td>` : ''}<td>${escapeHtml(i.code || '')}</td><td>${escapeHtml(i.message || '')}</td></tr>`).join('')
    : `<tr><td colspan="${withCategory ? 4 : 3}">None</td></tr>`;
  const attributeRows = (rows) => rows.length
    ? rows.map((r) => {
      const result = r.pass
        ? (r.withinTolerance ? 'PASS_WITHIN_TOLERANCE (ĐẠT TRONG DUNG SAI)' : 'PASS')
        : (r.accepted ? `PASS_WITH_EXCEPTIONS (ngoại lệ: ${escapeHtml(r.exception?.reason || '')})` : 'FAIL');
      return `<tr><td>${escapeHtml(r.viewport || '')}</td><td>${escapeHtml([r.tag, r.text].filter(Boolean).join(' '))}</td><td>${escapeHtml(r.property || '')}</td><td>${escapeHtml(r.expected ?? '')}</td><td>${escapeHtml(r.actual ?? '')}</td><td>${escapeHtml(r.deviation ?? '')}</td><td>${result}</td></tr>`;
    }).join('')
    : '<tr><td colspan="7">No attribute comparisons</td></tr>';
  const regionText = (region) => {
    if (!region || typeof region !== 'object') return '';
    const x = region.x ?? region.left ?? null;
    const y = region.y ?? region.top ?? null;
    const w = region.width ?? region.w ?? null;
    const h = region.height ?? region.h ?? null;
    if (x === null && y === null && w === null && h === null) return '';
    return `x=${x ?? '?'}, y=${y ?? '?'}, ${w ?? '?'}x${h ?? '?'}`;
  };
  const elementText = (item) => item?.element ?? item?.elementId ?? item?.label ?? item?.text ?? '';
  const blockerTable = (items) => {
    const list = items || [];
    if (!list.length) return '<tr><td colspan="6">None</td></tr>';
    return list.map((b) => {
      const reason = b.reason || b.code || '';
      return `<tr><td>${escapeHtml(b.viewport || '')}</td><td>${escapeHtml(b.code || '')}</td><td>${escapeHtml(reason)}</td><td>${escapeHtml(elementText(b))}</td><td>${escapeHtml(regionText(b.region || b.firstUnexplained || b.firstMismatch))}</td><td>${escapeHtml(b.message || '')}</td></tr>`;
    }).join('');
  };
  const blockerRows = (items) => issueRows(items || []);
  const accepted = report.fidelity?.acceptedExceptions || [];
  const exceptionRegion = (item) => regionText(item?.exception?.region || item?.region);
  const exceptionPixels = (item) => {
    const ex = item?.exception || {};
    if (ex.diffPixels !== undefined && ex.diffPixels !== null) {
      return ex.maxDiffPixels !== undefined && ex.maxDiffPixels !== null
        ? `${ex.diffPixels} / ${ex.maxDiffPixels} max`
        : String(ex.diffPixels);
    }
    return '';
  };
  const exceptionMax = (item) => {
    const value = item?.exception?.maxDiffPixels ?? item?.maxDiffPixels;
    return value === undefined || value === null ? '' : String(value);
  };
  const exceptionUserMessage = (item) => item?.exception?.userMessage || item?.userMessage || '';
  const acceptedTable = accepted.length
    ? `<h2>Accepted exceptions (user-approved; NOT 100%)</h2><table><thead><tr><th>Viewport</th><th>Code</th><th>Property</th><th>Region</th><th>Pixels</th><th>Max diff pixels</th><th>Reason</th><th>Approved by</th><th>User message</th></tr></thead><tbody>${accepted.map((a) => `<tr><td>${escapeHtml(a.viewport || '')}</td><td>${escapeHtml(a.code || '')}</td><td>${escapeHtml(a.property || '')}</td><td>${escapeHtml(exceptionRegion(a))}</td><td>${escapeHtml(exceptionPixels(a))}</td><td>${escapeHtml(exceptionMax(a))}</td><td>${escapeHtml(a.exception?.reason || '')}</td><td>${escapeHtml(a.exception?.approvedBy || '')}</td><td>${escapeHtml(exceptionUserMessage(a))}</td></tr>`).join('')}</tbody></table>`
    : '';
  const configured = Array.isArray(report.exceptions) ? report.exceptions : [];
  const configuredTable = configured.length
    ? `<h2>Configured exceptions</h2><table><thead><tr><th>Viewport</th><th>Code</th><th>Property</th><th>Region</th><th>Max diff pixels</th><th>Reason</th><th>Approved by</th><th>User message</th></tr></thead><tbody>${configured.map((a) => `<tr><td>${escapeHtml(a.viewport || '')}</td><td>${escapeHtml(a.code || '')}</td><td>${escapeHtml(a.property || '')}</td><td>${escapeHtml(exceptionRegion(a))}</td><td>${escapeHtml(exceptionMax(a))}</td><td>${escapeHtml(a.reason || '')}</td><td>${escapeHtml(a.approvedBy || '')}</td><td>${escapeHtml(a.userMessage || '')}</td></tr>`).join('')}</tbody></table>`
    : '';
  const globalAttributeTable = report.fidelity?.attributeTable || [];
  const vpSections = (report.viewports || []).map((vp) => {
    const artifacts = vp.fidelity?.artifacts || {};
    const refShot = artifacts.reference
      || (vp.reference?.refScreenshot && report.reference?.path
        ? path.relative(baseDir, path.join(path.dirname(report.reference.path), vp.reference.refScreenshot))
        : null);
    const liveShot = artifacts.live || vp.screenshot?.section?.relativePath || vp.screenshot?.full?.relativePath;
    const diffShot = artifacts.diff || null;
    const pixel = vp.fidelity?.pixel || null;
    const interactions = vp.interactions?.length
      ? `<h4>Interactions</h4><ul>${vp.interactions.map((c) => `<li>${c.ok ? 'PASS' : 'FAIL'} — ${escapeHtml(c.name)}</li>`).join('')}</ul>`
      : '';
    const refBlock = vp.reference?.matched
      ? `<h4>Reference comparison</h4><p>Matched reference section #${vp.reference.refSectionIndex} "${escapeHtml(vp.reference.refSectionName || '')}"; matched typography samples: ${vp.reference.matchedTypography}/${vp.reference.referenceTypographyCount}.</p>`
      : vp.fidelity?.blockers?.length
        ? `<p>${escapeHtml(vp.fidelity.blockers.map((b) => {
          const extras = [];
          if (b.reason || b.code) extras.push(b.reason || b.code);
          if (elementText(b)) extras.push(elementText(b));
          const region = regionText(b.region || b.firstUnexplained || b.firstMismatch);
          if (region) extras.push(region);
          return `${b.message} [${extras.filter(Boolean).join('; ')}]`;
        }).join(' '))}</p>`
        : '<p>No reference comparison for this viewport (technical/responsive-only check).</p>';
    const pixelBlock = pixel
      ? (() => {
        const absoluteDiffPixels = pixel.absoluteDiffPixels ?? pixel.diffPixels ?? 0;
        const toleranceExceededPixels = pixel.toleranceExceededPixels ?? pixel.toleranceDiffPixels;
        const sameSize = pixel.sizeMatch === false ? 'no' : 'yes';
        const toleranceText = toleranceExceededPixels === undefined || toleranceExceededPixels === null
          ? 'n/a'
          : String(toleranceExceededPixels);
        return `<h4>Pixel comparison</h4><p>Absolute differing pixels (exact RGBA, threshold 0, includes non-overlap): <strong>${absoluteDiffPixels}</strong> / ${pixel.totalPixels} (${pixel.matchPercent}% exact match). Pixels above tolerance (--pixel-threshold ${pixel.threshold}): <strong>${toleranceText}</strong>. Reference ${pixel.expectedSize.width}x${pixel.expectedSize.height}, live ${pixel.actualSize.width}x${pixel.actualSize.height}; same size: <strong>${sameSize}</strong>; resized: <strong>no</strong>; identical: <strong>${pixel.identical ? 'yes' : 'no'}</strong>.</p>`;
      })()
      : '';
    const layout = vp.fidelity?.layout || null;
    const layoutIssueRows = layout
      ? [...(layout.blockers || []), ...(layout.issues || [])].map((item) => {
        const parts = [];
        if (item.reason || item.code) parts.push(`reason=${item.reason || item.code}`);
        if (elementText(item)) parts.push(`element=${elementText(item)}`);
        const region = regionText(item.region || item.firstUnexplained || item.firstMismatch);
        if (region) parts.push(`region=${region}`);
        return `<li>${escapeHtml(parts.join('; '))}${item.message ? ` — ${escapeHtml(item.message)}` : ''}</li>`;
      }).join('')
      : '';
    const layoutBlock = layout
      ? `<p>Layout tolerance: tolerance <strong>${escapeHtml(layout.tolerancePx ?? LAYOUT_TOLERANCE_CAP_PX)}px</strong> (cap ${LAYOUT_TOLERANCE_CAP_PX}px), max measured delta <strong>${escapeHtml(layout.maxDeltaPx ?? 'n/a')}px</strong>, only layout: <strong>${layout.onlyLayout === true ? 'yes' : 'no'}</strong>, pixel layout-only: <strong>${layout.pixelLayoutOnly === true ? 'yes' : 'no'}</strong>, element-based: <strong>${layout.elementBased === true ? 'yes' : 'no'}</strong>, elements verified: <strong>${Array.isArray(layout.elements) ? layout.elements.filter((e) => e.verified === true).length : 0}/${Array.isArray(layout.elements) ? layout.elements.length : 0}</strong>, verified: <strong>${layout.verified === true ? 'yes' : 'no'}</strong>${layout.reason ? ` (${escapeHtml(layout.reason)})` : ''}. ${layout.verified === true ? 'Result: ĐẠT TRONG DUNG SAI (not MATCH 100%).' : 'Layout tolerance not granted.'}</p>${layoutIssueRows ? `<ul class="layout-details">${layoutIssueRows}</ul>` : ''}`
      : '';
    const rows = vp.fidelity?.attributeTable || [];
    return `<section class="vp">
      <h2>${escapeHtml(vp.name)} — ${vp.width}x${vp.height} <span class="badge ${badgeClass(vp.role === 'compare' ? 'PASS' : 'NOT_VERIFIED')}">${escapeHtml(vp.role)}</span></h2>
      <p><a href="${escapeHtml(vp.url)}">${escapeHtml(vp.url)}</a>${vp.selector ? ` — selector <code>${escapeHtml(vp.selector)}</code>` : ''}</p>
      <p>Technical: <span class="badge ${badgeClass(vp.technical?.status)}">${escapeHtml(vp.technical?.status || '')}</span> · Fidelity: <span class="badge ${badgeClass(vp.fidelity?.status)}">${escapeHtml(vp.fidelity?.status || '')}</span></p>
      <div class="shots">
        ${refShot ? img(refShot, 'Reference baseline section') : ''}
        ${img(liveShot, 'Live section')}
        ${diffShot ? img(diffShot, 'Diff image (red = differing pixel, orange = size mismatch area)') : ''}
      </div>
      ${pixelBlock}
      ${layoutBlock}
      ${refBlock}
      ${interactions}
      <h4>Attribute comparison (expected – actual – deviation)</h4>
      <table><thead><tr><th>Viewport</th><th>Element</th><th>Property</th><th>Expected</th><th>Actual</th><th>Deviation</th><th>Result</th></tr></thead><tbody>${attributeRows(rows)}</tbody></table>
      <h4>Issues (${(vp.issues || []).length})</h4><table><thead><tr><th>Viewport</th><th>Category</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(vp.issues || [], true)}</tbody></table>
      <h4>Warnings (${(vp.warnings || []).length})</h4><table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(vp.warnings || [])}</tbody></table>
    </section>`;
  }).join('\n');
  const blockers = report.fidelity?.blockers || [];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Leo UI Kit QA Report</title>
<style>
 body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:24px;line-height:1.45;color:#1f2328;background:#fff}
 h1{font-size:22px} h2{font-size:18px;margin-top:28px;border-top:1px solid #ddd;padding-top:16px}
 .status,.badge{font-weight:700;padding:3px 8px;border-radius:6px;color:#fff;display:inline-block;font-size:12px}
 .status{font-size:14px;padding:4px 10px}
 .PASS{background:#1a7f37}.PASS_WITHIN_TOLERANCE{background:#8250df}.PASS_WITH_EXCEPTIONS{background:#0969da}.FAIL{background:#cf222e}.NOT_VERIFIED{background:#bf8700}
 table{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:13px} th,td{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top} th{background:#f6f8fa}
 .shots{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap} figure{margin:0;max-width:31%;min-width:240px} figure img{max-width:100%;border:1px solid #d0d7de}
 figcaption{font-size:12px;color:#57606a;margin-bottom:4px}
 code{background:#f6f8fa;padding:1px 4px;border-radius:4px}
 .missing{padding:24px;border:1px dashed #aaa;color:#666}
 .summary{margin:12px 0}.summary span{margin-right:10px}
</style></head><body>
<h1>Leo UI Kit — QA report <span class="status ${badgeClass(status)}">${escapeHtml(status)}</span> <span class="status ${badgeClass(status)}">${escapeHtml(statusLabel)}</span></h1>
<p>Generated ${escapeHtml(report.generatedAt)} · Mode: <strong>${escapeHtml(report.mode || 'technical-only')}</strong> · URL <a href="${escapeHtml(report.url)}">${escapeHtml(report.url)}</a></p>
<p class="summary">
 Technical QA: <span class="badge ${badgeClass(summary.technical)}">${escapeHtml(summary.technical || '')}</span>
 Design fidelity: <span class="badge ${badgeClass(summary.fidelity)}">${escapeHtml(summary.fidelity || '')}</span>
 MATCH 100%: <span class="badge ${match100 ? 'PASS' : 'NOT_VERIFIED'}">${match100 ? 'YES' : 'NO'}</span>
 Within tolerance (2px layout): <span class="badge ${withinTolerance ? 'PASS_WITHIN_TOLERANCE' : 'NOT_VERIFIED'}">${withinTolerance ? 'YES (ĐẠT TRONG DUNG SAI)' : 'NO'}</span>
 Issues: ${summary.issues ?? (report.issues || []).length} · Warnings: ${summary.warnings ?? (report.warnings || []).length} · Blockers: ${summary.blockers ?? blockers.length} · Accepted exceptions: ${summary.acceptedExceptions ?? accepted.length}
</p>
<p>MATCH 100% is reported only when technical QA passes, every required compare viewport was verified against a same-size baseline image, and the <strong>absolute</strong> differing pixel count (exact RGBA comparison at threshold 0, including non-overlapping area) is 0. <strong>ĐẠT TRONG DUNG SAI / PASS_WITHIN_TOLERANCE</strong> (never 100%) is reported only when technical QA passes and every difference is verified to be a layout-only position/size/spacing offset within the <strong>2 CSS px cap</strong> (pixel shifts verified without resizing; no color, font, image or content change; measurements complete). --pixel-threshold and the “above tolerance” count are diagnostic only and never grant layout tolerance. Approved differences are reported as PASS_WITH_EXCEPTIONS, never 100%. Missing baseline, wrong viewport/image size, missing measurements or a missing section is NOT VERIFIED.</p>
${blockers.length ? `<h2>Verification blockers (NOT VERIFIED)</h2><table><thead><tr><th>Viewport</th><th>Code</th><th>Reason</th><th>Element</th><th>Region</th><th>Message</th></tr></thead><tbody>${blockerTable(blockers)}</tbody></table>` : ''}
${configuredTable}
${acceptedTable}
<h2>Attribute table (expected – actual – deviation)</h2>
<table><thead><tr><th>Viewport</th><th>Element</th><th>Property</th><th>Expected</th><th>Actual</th><th>Deviation</th><th>Result</th></tr></thead><tbody>${attributeRows(globalAttributeTable)}</tbody></table>
<h2>All issues</h2>
<table><thead><tr><th>Viewport</th><th>Category</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(report.issues || [], true)}</tbody></table>
<h2>All warnings</h2>
<table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(report.warnings || [])}</tbody></table>
${vpSections}
</body></html>
`;
}
