import { LAYOUT_TOLERANCE_CAP_PX } from './pixel-diff.mjs';

export { LAYOUT_TOLERANCE_CAP_PX };

export const QA_STATUS = {
  PASS: 'PASS',
  PASS_WITHIN_TOLERANCE: 'PASS_WITHIN_TOLERANCE',
  PASS_WITH_TOLERANCE: 'PASS_WITHIN_TOLERANCE',
  PASS_TOLERANCE: 'PASS_WITHIN_TOLERANCE',
  PASS_WITH_EXCEPTIONS: 'PASS_WITH_EXCEPTIONS',
  FAIL: 'FAIL',
  NOT_VERIFIED: 'NOT_VERIFIED',
};

export const QA_STATUS_LABEL = {
  PASS: 'ĐẠT (MATCH 100%)',
  PASS_WITHIN_TOLERANCE: 'ĐẠT TRONG DUNG SAI',
  PASS_WITH_TOLERANCE: 'ĐẠT TRONG DUNG SAI',
  PASS_TOLERANCE: 'ĐẠT TRONG DUNG SAI',
  PASS_WITH_EXCEPTIONS: 'ĐẠT CÓ NGOẠI LỆ',
  FAIL: 'KHÔNG ĐẠT',
  NOT_VERIFIED: 'CHƯA XÁC MINH',
};

export const QA_EXIT_CODES = {
  PASS: 0,
  PASS_WITHIN_TOLERANCE: 0,
  PASS_WITH_TOLERANCE: 0,
  PASS_TOLERANCE: 0,
  PASS_WITH_EXCEPTIONS: 0,
  FAIL: 2,
  NOT_VERIFIED: 3,
};

export const FIDELITY_EXCEPTION_CODES = new Set([
  'pixel_diff',
  'reference_style_mismatch',
  'reference_geometry_mismatch',
  'reference_background_mismatch',
]);

const FIGMA_IMAGE_SOURCE_TYPES = new Set(['figma', 'import-image']);

export function normalizeViewportDecl(value) {
  if (value === undefined || value === null || value === '') return [];
  if (typeof value === 'string') {
    return value.split(',').map((part) => part.trim()).filter(Boolean).map((name) => ({ name }));
  }
  if (!Array.isArray(value)) return [{ name: String(value) }];
  return value
    .map((item) => {
      if (typeof item === 'string') return { name: item.trim() };
      if (item && typeof item === 'object' && item.name) {
        return {
          name: String(item.name).trim(),
          ...(Number.isFinite(Number(item.width)) ? { width: Number(item.width) } : {}),
          ...(Number.isFinite(Number(item.height)) ? { height: Number(item.height) } : {}),
        };
      }
      return null;
    })
    .filter((item) => item && item.name);
}

/**
 * Decide which requested QA viewports must be compared against the baseline image
 * (`compare`), which are technical-only responsive checks (`responsive-only`), and
 * which cannot be verified (`unverified` + blocker).
 */
export function buildViewportPlan({
  requestedViewports,
  baseline,
  declaredCompare,
  declaredResponsive,
  baselineMissing = false,
}) {
  const requested = (requestedViewports || []).map((vp) => ({ name: vp.name, width: vp.width, height: vp.height }));
  const declaredResponsiveDecl = normalizeViewportDecl(declaredResponsive);
  const declaredCompareDecl = normalizeViewportDecl(declaredCompare);
  const responsiveNames = new Set(declaredResponsiveDecl.map((v) => v.name));
  const compareNames = new Set(declaredCompareDecl.map((v) => v.name));

  if (!baseline) {
    return {
      mode: 'technical-only',
      viewports: requested.map((vp) => ({ ...vp, role: 'technical-only', baselineViewport: null, blocker: null })),
      globalBlockers: [{
        code: baselineMissing ? 'baseline_missing' : 'no_baseline_supplied',
        message: baselineMissing
          ? 'Reference baseline file was not found; design fidelity cannot be verified.'
          : 'No reference baseline was supplied; only technical checks ran and design fidelity is NOT VERIFIED.',
      }],
      warnings: [],
      requiredCompareViewports: [],
      responsiveOnlyViewports: responsiveNames.size ? [...responsiveNames] : [],
      baselineViewports: [],
    };
  }

  const baselineViewports = Array.isArray(baseline.viewports) ? baseline.viewports : [];
  const baselineByName = new Map(baselineViewports.map((vp) => [vp.name, vp]));
  const sourceType = String(baseline.source?.type || '').toLowerCase();
  const figmaSingleDesktop = FIGMA_IMAGE_SOURCE_TYPES.has(sourceType)
    && baselineViewports.length === 1
    && baselineViewports[0].name === 'desktop';

  const viewports = requested.map((vp) => {
    const baselineVp = baselineByName.get(vp.name) || null;
    if (responsiveNames.has(vp.name)) {
      return { ...vp, role: 'responsive-only', baselineViewport: null, blocker: null, roleReason: 'declared-responsive-only' };
    }
    if (!baselineVp && figmaSingleDesktop && vp.name !== 'desktop') {
      return { ...vp, role: 'responsive-only', baselineViewport: null, blocker: null, roleReason: 'figma-desktop-only' };
    }
    if (!baselineVp) {
      if (compareNames.has(vp.name)) {
        return {
          ...vp,
          role: 'unverified',
          baselineViewport: null,
          blocker: {
            code: 'viewport_missing_in_baseline',
            message: `Viewport "${vp.name}" (${vp.width}x${vp.height}) is declared as a compare viewport but is missing from the reference baseline.`,
          },
        };
      }
      return {
        ...vp,
        role: 'unverified',
        baselineViewport: null,
        blocker: {
          code: 'viewport_missing_in_baseline',
          message: `Viewport "${vp.name}" (${vp.width}x${vp.height}) is not in the reference baseline; design fidelity for it is NOT VERIFIED (declare it responsive-only if it is not a design-image comparison target).`,
        },
      };
    }
    if (Number(baselineVp.width) !== Number(vp.width) || Number(baselineVp.height) !== Number(vp.height)) {
      return {
        ...vp,
        role: 'unverified',
        baselineViewport: { name: baselineVp.name, width: baselineVp.width, height: baselineVp.height },
        blocker: {
          code: 'viewport_size_mismatch',
          message: `Viewport "${vp.name}" requested ${vp.width}x${vp.height} but baseline "${baselineVp.name}" is ${baselineVp.width}x${baselineVp.height}; images are not resized to force a match.`,
        },
      };
    }
    return { ...vp, role: 'compare', baselineViewport: { name: baselineVp.name, width: baselineVp.width, height: baselineVp.height }, blocker: null };
  });

  const baselineCompareNames = baselineViewports
    .map((vp) => vp.name)
    .filter((name) => !responsiveNames.has(name));
  const requiredCompareNames = compareNames.size
    ? [...compareNames].filter((name) => !responsiveNames.has(name))
    : baselineCompareNames;
  const globalBlockers = [];
  const warnings = [];
  for (const name of requiredCompareNames) {
    const baselineVp = baselineByName.get(name);
    if (!baselineVp) {
      globalBlockers.push({
        code: 'viewport_missing_in_baseline',
        viewport: name,
        message: `Required compare viewport "${name}" is missing from the reference baseline.`,
      });
      continue;
    }
    if (!requested.some((vp) => vp.name === name)) {
      globalBlockers.push({
        code: 'baseline_viewport_not_tested',
        viewport: name,
        message: `Baseline compare viewport "${name}" (${baselineVp.width}x${baselineVp.height}) was not included in this QA run; design fidelity is NOT VERIFIED.`,
      });
    }
  }
  for (const name of responsiveNames) {
    if (!requested.some((vp) => vp.name === name)) {
      warnings.push({
        code: 'responsive_viewport_not_tested',
        message: `Declared responsive-only viewport "${name}" was not included in this QA run.`,
      });
    }
  }
  return {
    mode: 'full',
    viewports,
    globalBlockers,
    warnings,
    requiredCompareViewports: requiredCompareNames,
    responsiveOnlyViewports: [...responsiveNames],
    baselineViewports: baselineViewports.map((vp) => ({ name: vp.name, width: vp.width, height: vp.height })),
  };
}

export function normalizeExceptions(value, options = {}) {
  if (value === undefined || value === false) return [];
  const suffix = options.source ? ` (${options.source})` : '';
  let list;
  if (Array.isArray(value)) {
    list = value;
  } else if (value && typeof value === 'object' && Array.isArray(value.exceptions)) {
    list = value.exceptions;
  } else {
    throw new Error(`Invalid QA exceptions${suffix}: expected an array or { "exceptions": [...] }.`);
  }
  return list.map((item, index) => {
    const fail = (message) => {
      throw new Error(`Invalid QA exception${suffix} #${index + 1}: ${message}`);
    };
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      fail('each exception must be an object.');
    }
    const code = typeof item.code === 'string' ? item.code.trim() : '';
    if (!code) fail('"code" is required and must not be empty.');
    if (code === '*') fail('"code" must not be "*"; name the specific exception code.');
    if (!FIDELITY_EXCEPTION_CODES.has(code)) {
      fail(`"code" "${code}" is not supported (allowed: ${[...FIDELITY_EXCEPTION_CODES].join(', ')}).`);
    }
    const viewport = typeof item.viewport === 'string' ? item.viewport.trim() : '';
    if (!viewport) fail('"viewport" is required and must not be empty.');
    if (viewport === '*') fail('"viewport" must not be "*"; name the exact viewport.');
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    if (!reason) fail('"reason" is required.');
    if (item.approvedBy !== 'user') fail('"approvedBy" must be "user".');
    const userMessage = typeof item.userMessage === 'string' ? item.userMessage.trim() : '';
    if (!userMessage) fail('"userMessage" is required: quote the user\'s approval message verbatim.');

    let region = null;
    let maxDiffPixels = null;
    let property = typeof item.property === 'string' ? item.property.trim() : '';
    let text = typeof item.text === 'string' ? item.text.trim() : '';

    if (code === 'pixel_diff') {
      const raw = item.region;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        fail('"region" is required for pixel_diff: { "x", "y", "width", "height" }.');
      }
      const x = Number(raw.x);
      const y = Number(raw.y);
      const w = Number(raw.width ?? raw.w);
      const h = Number(raw.height ?? raw.h);
      if (![x, y, w, h].every(Number.isFinite)) {
        fail('"region" for pixel_diff requires finite numbers x, y, width, height.');
      }
      if (w <= 0) fail('"region.width" must be greater than 0.');
      if (h <= 0) fail('"region.height" must be greater than 0.');
      if (x < 0 || y < 0) fail('"region.x" and "region.y" must be >= 0.');
      region = { x, y, width: w, height: h };
      if (item.maxDiffPixels === undefined || item.maxDiffPixels === null || item.maxDiffPixels === '') {
        fail('"maxDiffPixels" is required for pixel_diff and must be a non-negative integer.');
      }
      const max = Number(item.maxDiffPixels);
      if (!Number.isInteger(max) || max < 0) {
        fail('"maxDiffPixels" must be a non-negative integer.');
      }
      maxDiffPixels = max;
      property = '';
      text = '';
    } else {
      if (!property) fail(`"property" is required for ${code}.`);
      if (code === 'reference_style_mismatch' && !text) {
        fail('"text" is required for reference_style_mismatch.');
      }
      region = null;
      maxDiffPixels = null;
    }

    return {
      viewport,
      code,
      property: property || null,
      text: text || null,
      reason,
      approvedBy: 'user',
      userMessage,
      region,
      maxDiffPixels,
    };
  });
}

function exceptionMatches(ex, issue) {
  if (!FIDELITY_EXCEPTION_CODES.has(issue.code)) return false;
  if (ex.code !== issue.code) return false;
  if (ex.viewport !== issue.viewport) return false;
  if (ex.code === 'pixel_diff') return true;
  if (!ex.property || ex.property !== issue.property) return false;
  if (ex.code === 'reference_style_mismatch') {
    if (!ex.text) return false;
    const haystack = `${issue.text || ''} ${issue.message || ''}`.toLowerCase();
    if (!haystack.includes(ex.text.toLowerCase())) return false;
  }
  return true;
}

/** Split fidelity issues into unaccepted and user-approved exceptions. */
export function applyExceptions(issues, exceptions, viewportName) {
  const normalized = normalizeExceptions(exceptions);
  const accepted = [];
  const unaccepted = [];
  for (const raw of issues || []) {
    const issue = { viewport: viewportName, ...raw };
    const match = normalized.find((ex) => exceptionMatches(ex, issue));
    if (match) {
      accepted.push({
        ...issue,
        accepted: true,
        exception: {
          reason: match.reason,
          approvedBy: match.approvedBy,
          userMessage: match.userMessage,
          region: match.region,
          maxDiffPixels: match.maxDiffPixels,
        },
      });
    } else {
      unaccepted.push(issue);
    }
  }
  return { issues: unaccepted, accepted };
}

/**
 * Verify pixel_diff exceptions against the pixel metrics and region analysis.
 * Only differing pixels inside every approved region are ignored; any pixel
 * outside all approved regions, any region exceeding maxDiffPixels, any total
 * region area above 50% of the section, or any image size mismatch fails.
 */
export function evaluatePixelExceptions(exceptions, pixel) {
  const list = Array.isArray(exceptions) ? exceptions : [];
  if (!list.length) return { ok: false, reason: 'no_pixel_exceptions', errors: [], stats: [] };
  const errors = [];
  const fail = (reason, message, extra = {}) => errors.push({ reason, message, ...extra });
  if (!pixel || typeof pixel !== 'object') {
    fail('pixel_metrics_missing', 'Pixel metrics are required to verify a pixel_diff exception.');
    return { ok: false, reason: 'pixel_metrics_missing', errors, stats: [] };
  }
  const ew = Number(pixel.expectedSize?.width);
  const eh = Number(pixel.expectedSize?.height);
  const aw = Number(pixel.actualSize?.width);
  const ah = Number(pixel.actualSize?.height);
  const sizeMismatch = pixel.sizeMatch !== true
    || pixel.resized === true
    || !Number.isFinite(ew) || !Number.isFinite(eh) || ew <= 0 || eh <= 0
    || !Number.isFinite(aw) || !Number.isFinite(ah) || ew !== aw || eh !== ah;
  if (sizeMismatch) {
    fail('size_mismatch_never_excepted', 'Image size mismatch or resizing is never accepted by a pixel_diff exception.');
    return { ok: false, reason: 'size_mismatch_never_excepted', errors, stats: [] };
  }
  const sectionArea = ew * eh;
  let totalRegionArea = 0;
  const regions = [];
  for (const ex of list) {
    const r = ex.region;
    const inBounds = r && r.x >= 0 && r.y >= 0 && r.x + r.width <= ew && r.y + r.height <= eh;
    if (!inBounds) {
      fail('region_out_of_bounds', `Approved region ${JSON.stringify(r)} is outside the ${ew}x${eh} section image.`, { region: r });
    }
    const area = r ? r.width * r.height : 0;
    if (Number.isFinite(area) && area > 0) totalRegionArea += area;
    regions.push({ x: r?.x, y: r?.y, width: r?.width, height: r?.height, area, maxDiffPixels: ex.maxDiffPixels, diffPixels: null });
  }
  if (totalRegionArea > sectionArea * 0.5 + 1e-9) {
    fail('regions_exceed_half_section', `Total approved region area ${totalRegionArea}px² exceeds 50% of section area ${sectionArea}px².`, { totalRegionArea, sectionArea });
  }
  const absoluteDiffPixels = Number(pixel.absoluteDiffPixels ?? pixel.diffPixels);
  const analysis = pixel.regionAnalysis;
  if (!analysis || typeof analysis !== 'object') {
    fail('region_analysis_missing', 'Pixel region analysis evidence is missing; cannot verify that differences stay inside the approved region.');
  } else {
    if (analysis.sizeMatch !== true) fail('size_mismatch_never_excepted', 'Region analysis reports an image size mismatch.');
    if (Number.isFinite(Number(analysis.width)) && Number(analysis.width) !== ew) {
      fail('region_analysis_mismatch', 'Region analysis width does not match the section image.');
    }
    if (Number.isFinite(Number(analysis.height)) && Number(analysis.height) !== eh) {
      fail('region_analysis_mismatch', 'Region analysis height does not match the section image.');
    }
    const differing = Number(analysis.differingPixels);
    if (!Number.isFinite(differing) || !Number.isFinite(absoluteDiffPixels) || differing !== absoluteDiffPixels) {
      fail('region_analysis_mismatch', `Region analysis differing pixel count (${analysis.differingPixels}) does not match the pixel diff count (${pixel.absoluteDiffPixels ?? pixel.diffPixels}).`);
    }
    const outside = Number(analysis.outsideDiffPixels);
    if (!Number.isFinite(outside) || outside !== 0) {
      fail('diff_outside_region', `${Number.isFinite(outside) ? outside : 'unknown'} differing pixel(s) lie outside the approved region.`, { outsideDiffPixels: analysis.outsideDiffPixels });
    }
    const inside = analysis.insideDiffPixels !== undefined && Number.isFinite(Number(analysis.insideDiffPixels))
      ? Number(analysis.insideDiffPixels)
      : (Number.isFinite(differing) && Number.isFinite(outside) ? differing - outside : NaN);
    if (!Number.isFinite(inside)) {
      fail('region_analysis_mismatch', 'Region analysis is missing insideDiffPixels.');
    }
    if (!Array.isArray(analysis.regions)) {
      fail('region_analysis_mismatch', 'Region analysis is missing per-region diff counts.');
    } else {
      if (analysis.regions.length !== list.length) {
        fail('region_analysis_mismatch', 'Region analysis does not cover each approved region.');
      }
      let sumMax = 0;
      for (let i = 0; i < list.length; i += 1) {
        const expectedRegion = regions[i];
        sumMax += list[i].maxDiffPixels;
        const found = analysis.regions.find((entry) => entry
          && Number(entry.x) === expectedRegion.x && Number(entry.y) === expectedRegion.y
          && Number(entry.width) === expectedRegion.width && Number(entry.height) === expectedRegion.height);
        if (!found) {
          fail('region_analysis_mismatch', `Region analysis is missing the approved region ${JSON.stringify(list[i].region)}.`, { index: i });
          continue;
        }
        const count = Number(found.diffPixels);
        regions[i].diffPixels = count;
        if (!Number.isFinite(count) || count < 0) {
          fail('region_analysis_mismatch', 'Region analysis diffPixels must be a non-negative number.', { index: i });
        } else if (count > list[i].maxDiffPixels) {
          fail('max_diff_pixels_exceeded', `Region ${JSON.stringify(list[i].region)} has ${count} differing pixel(s), exceeding maxDiffPixels ${list[i].maxDiffPixels}.`, { index: i, diffPixels: count, maxDiffPixels: list[i].maxDiffPixels });
        }
      }
      if (Number.isFinite(inside) && inside > sumMax) {
        fail('max_diff_pixels_exceeded', `${inside} differing pixel(s) inside approved regions exceed the combined maxDiffPixels ${sumMax}.`, { insideDiffPixels: inside, maxDiffPixels: sumMax });
      }
    }
  }
  if (errors.length) return { ok: false, reason: errors[0].reason, errors, stats: [] };
  const totalDiffPixels = absoluteDiffPixels;
  const stats = regions.map((r, i) => ({
    region: list[i].region,
    maxDiffPixels: list[i].maxDiffPixels,
    diffPixels: r.diffPixels,
    outsideDiffPixels: 0,
    totalDiffPixels,
    regionArea: r.area,
    sectionArea,
    regionAreaPercent: Math.round((r.area / sectionArea) * 10000) / 100,
  }));
  return { ok: true, reason: null, errors: [], stats, totalRegionArea, sectionArea };
}

/** Resolve a layout tolerance config value, capped at 2 CSS px. */
export function resolveLayoutTolerancePx(tolerance = {}) {
  const raw = typeof tolerance === 'number' || typeof tolerance === 'string'
    ? tolerance
    : (tolerance?.layoutPx ?? tolerance?.geometryPx ?? LAYOUT_TOLERANCE_CAP_PX);
  const value = Number(raw);
  if (!Number.isFinite(value)) return LAYOUT_TOLERANCE_CAP_PX;
  return Math.max(0, Math.min(LAYOUT_TOLERANCE_CAP_PX, value));
}

/**
 * Evaluate numeric layout measurements (position, size, spacing) against the
 * 2px CSS cap. Missing/unparseable measurements are not auto-passed.
 */
export function evaluateLayoutMeasurements(measurements = [], tolerancePx = LAYOUT_TOLERANCE_CAP_PX) {
  const cap = resolveLayoutTolerancePx(tolerancePx);
  const rows = [];
  const failures = [];
  let maxDeltaPx = null;
  for (const raw of measurements || []) {
    if (!raw || typeof raw !== 'object') continue;
    let delta = raw.deltaPx;
    if (delta === undefined || delta === null) {
      const e = Number(raw.expected);
      const a = Number(raw.actual);
      delta = Number.isFinite(e) && Number.isFinite(a) ? Math.abs(a - e) : null;
    }
    const n = delta === null || delta === undefined ? NaN : Number(delta);
    if (!Number.isFinite(n)) continue;
    const deltaPx = Math.round(n * 100) / 100;
    maxDeltaPx = maxDeltaPx === null ? deltaPx : Math.max(maxDeltaPx, deltaPx);
    const pass = deltaPx <= cap;
    const row = { ...raw, deltaPx, tolerancePx: cap, pass };
    rows.push(row);
    if (!pass) failures.push(row);
  }
  return {
    tolerancePx: cap,
    capPx: LAYOUT_TOLERANCE_CAP_PX,
    measuredCount: rows.length,
    rows,
    failures,
    maxDeltaPx,
    verified: rows.length > 0 && failures.length === 0 && maxDeltaPx !== null && maxDeltaPx <= cap,
  };
}

/**
 * Validate element-based layout evidence. A section-level max delta or a
 * neighbour-colour pixel match is never sufficient: every verified element must
 * have a stable unique id and finite per-axis shift within the 2px cap, with
 * unchanged width/height.
 */
function validateElementLayoutEvidence(source, tolerancePx = LAYOUT_TOLERANCE_CAP_PX) {
  if (!source || typeof source !== 'object') {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  const blockers = Array.isArray(source.blockers) ? source.blockers : [];
  if (blockers.length) {
    return { valid: false, reason: blockers[0]?.reason || blockers[0]?.code || 'layout_blocker', blocker: blockers[0] };
  }
  const issues = Array.isArray(source.issues) ? source.issues : [];
  if (issues.length) {
    return { valid: false, reason: issues[0]?.reason || issues[0]?.code || 'layout_issue', issue: issues[0] };
  }
  if (source.elementBased !== true) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  if (source.elementsVerified !== true) {
    return { valid: false, reason: source.reason || 'layout_not_verified' };
  }
  const missing = source.missingMeasurements;
  if ((Array.isArray(missing) && missing.length)
    || (typeof missing === 'number' && missing > 0)
    || source.measurementsMissing === true) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  if (source.firstUnexplained) {
    return { valid: false, reason: 'layout_cause_unknown' };
  }
  const elements = Array.isArray(source.elements) ? source.elements : [];
  if (!elements.length) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  const seen = new Set();
  let maxDeltaPx = 0;
  for (const element of elements) {
    if (!element || typeof element !== 'object') {
      return { valid: false, reason: 'layout_measurement_missing' };
    }
    const id = element.id === undefined || element.id === null ? '' : String(element.id).trim();
    if (!id) return { valid: false, reason: 'element_match_ambiguous' };
    if (seen.has(id)) return { valid: false, reason: 'element_match_ambiguous' };
    seen.add(id);
    if (element.verified !== true) {
      return { valid: false, reason: element.reason || 'layout_not_verified' };
    }
    if (element.contentMismatch === true || element.mismatch === true) {
      return { valid: false, reason: 'element_content_mismatch' };
    }
    const shiftX = Number(element.shiftX);
    const shiftY = Number(element.shiftY);
    if (!Number.isFinite(shiftX) || !Number.isFinite(shiftY)) {
      return { valid: false, reason: 'layout_measurement_missing' };
    }
    if (Math.abs(shiftX) > LAYOUT_TOLERANCE_CAP_PX + 1e-9
      || Math.abs(shiftY) > LAYOUT_TOLERANCE_CAP_PX + 1e-9
      || Math.abs(shiftX) > tolerancePx + 1e-9
      || Math.abs(shiftY) > tolerancePx + 1e-9) {
      return { valid: false, reason: 'layout_delta_exceeds_tolerance' };
    }
    const widthDelta = Number(element.widthDelta ?? 0);
    const heightDelta = Number(element.heightDelta ?? 0);
    if (!Number.isFinite(widthDelta) || !Number.isFinite(heightDelta)) {
      return { valid: false, reason: 'layout_measurement_missing' };
    }
    if (widthDelta !== 0 || heightDelta !== 0) {
      return { valid: false, reason: 'size_change_unverified' };
    }
    maxDeltaPx = Math.max(maxDeltaPx, Math.abs(shiftX), Math.abs(shiftY));
  }
  return { valid: true, tolerancePx, maxDeltaPx, elementBased: true, elementCount: seen.size };
}

function layoutToleranceFromPixel(vp) {
  const pixel = vp?.pixel;
  if (!pixel || typeof pixel !== 'object') {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  const analysis = pixel.layoutAnalysis && typeof pixel.layoutAnalysis === 'object'
    ? pixel.layoutAnalysis
    : null;
  if (!analysis) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  if (analysis.status !== 'PASS') {
    return { valid: false, reason: analysis.reason || 'layout_not_verified', blocker: Array.isArray(analysis.blockers) ? analysis.blockers[0] : undefined, issue: Array.isArray(analysis.issues) ? analysis.issues[0] : undefined };
  }
  if (analysis.applicable !== true || analysis.verified !== true || analysis.layoutOnly !== true) {
    return { valid: false, reason: analysis.reason || 'layout_not_verified' };
  }
  if (pixel.layoutOnly === false) {
    return { valid: false, reason: 'pixel_diff_not_layout_only' };
  }
  if (analysis.sizeWithinTolerance === false || analysis.sameSize === false) {
    return { valid: false, reason: 'size_mismatch' };
  }
  if (Number.isFinite(Number(analysis.differingPixels))
    && Number.isFinite(Number(analysis.explainablePixels))
    && Number(analysis.explainablePixels) !== Number(analysis.differingPixels)) {
    return { valid: false, reason: 'layout_cause_unknown' };
  }
  const rawTolerance = analysis.tolerancePx ?? analysis.maxShiftPx ?? LAYOUT_TOLERANCE_CAP_PX;
  const tolerancePx = Number(rawTolerance);
  if (!Number.isFinite(tolerancePx) || tolerancePx < 0 || tolerancePx > LAYOUT_TOLERANCE_CAP_PX) {
    return { valid: false, reason: 'layout_tolerance_exceeds_cap' };
  }
  const evidence = validateElementLayoutEvidence(analysis, tolerancePx);
  if (!evidence.valid) return evidence;
  const declaredMax = analysis.maxDeltaPx;
  if (declaredMax !== undefined && declaredMax !== null) {
    const n = Number(declaredMax);
    if (!Number.isFinite(n) || n < 0 || n > LAYOUT_TOLERANCE_CAP_PX || n > tolerancePx) {
      return { valid: false, reason: 'layout_delta_exceeds_tolerance' };
    }
  }
  return evidence;
}

function layoutToleranceOf(vp) {
  const layout = vp?.layout || vp?.layoutTolerance || vp?.layoutVerification || null;
  if (!layout || typeof layout !== 'object') {
    return layoutToleranceFromPixel(vp);
  }
  if (layout.causeUnknown === true) return { valid: false, reason: 'layout_cause_unknown' };
  if (layout.status && layout.status !== 'PASS') {
    return { valid: false, reason: layout.reason || 'layout_not_verified' };
  }
  if (layout.verified !== true && layout.status !== 'PASS' && layout.withinTolerance !== true) {
    return { valid: false, reason: 'layout_not_verified' };
  }
  const onlyLayout = layout.onlyLayout ?? layout.layoutOnly;
  if (onlyLayout === false || layout.nonLayoutChanges === true) {
    return { valid: false, reason: 'non_layout_difference' };
  }
  const missingMeasurements = layout.missingMeasurements;
  if ((Array.isArray(missingMeasurements) && missingMeasurements.length)
    || (typeof missingMeasurements === 'number' && missingMeasurements > 0)
    || layout.measurementsMissing === true) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  if (Array.isArray(layout.issues) && layout.issues.length) {
    return { valid: false, reason: layout.issues[0]?.reason || 'layout_issue' };
  }
  if (Array.isArray(layout.blockers) && layout.blockers.length) {
    return { valid: false, reason: layout.blockers[0]?.reason || 'layout_blocker' };
  }
  if (Number(layout.nonLayoutIssueCount || 0) > 0) {
    return { valid: false, reason: 'non_layout_difference' };
  }
  if (layout.sizeWithinTolerance === false) {
    return { valid: false, reason: 'size_mismatch' };
  }
  const pixelLayoutOnly = layout.pixelLayoutOnly ?? layout.pixelVerified;
  if (pixelLayoutOnly === false) {
    return { valid: false, reason: 'pixel_diff_not_layout_only' };
  }
  const rawTolerance = layout.tolerancePx ?? layout.capPx ?? layout.layoutTolerancePx ?? LAYOUT_TOLERANCE_CAP_PX;
  const tolerancePx = Number(rawTolerance);
  if (!Number.isFinite(tolerancePx) || tolerancePx < 0 || tolerancePx > LAYOUT_TOLERANCE_CAP_PX) {
    return { valid: false, reason: 'layout_tolerance_exceeds_cap' };
  }
  const rawMaxDelta = layout.maxDeltaPx ?? layout.maxOffsetPx ?? layout.maxDeviationPx ?? layout.deltaPx;
  if (rawMaxDelta !== undefined && rawMaxDelta !== null) {
    const maxDeltaPx = Number(rawMaxDelta);
    if (!Number.isFinite(maxDeltaPx) || maxDeltaPx < 0
      || maxDeltaPx > LAYOUT_TOLERANCE_CAP_PX || maxDeltaPx > tolerancePx) {
      return { valid: false, reason: 'layout_delta_exceeds_tolerance' };
    }
  }
  const evidence = validateElementLayoutEvidence(layout, tolerancePx);
  if (!evidence.valid) return evidence;
  if (rawMaxDelta === undefined || rawMaxDelta === null) {
    return { valid: false, reason: 'layout_measurement_missing' };
  }
  return evidence;
}

function pixelMetricsOf(vp) {
  const pixel = vp?.pixel;
  if (!pixel || typeof pixel !== 'object') return null;
  const rawAbsolute = pixel.absoluteDiffPixels ?? pixel.diffPixels;
  const absoluteDiffPixels = Number(rawAbsolute);
  const validAbsolute = Number.isFinite(absoluteDiffPixels) && absoluteDiffPixels >= 0;
  const sizeMatch = pixel.sizeMatch === true;
  const identical = pixel.identical === true;
  const resized = pixel.resized === true;
  let sizeDeltaPx = null;
  const ew = Number(pixel.expectedSize?.width);
  const eh = Number(pixel.expectedSize?.height);
  const aw = Number(pixel.actualSize?.width);
  const ah = Number(pixel.actualSize?.height);
  if (Number.isFinite(ew) && Number.isFinite(eh) && Number.isFinite(aw) && Number.isFinite(ah)) {
    sizeDeltaPx = Math.max(Math.abs(ew - aw), Math.abs(eh - ah));
  }
  return {
    known: true,
    ok: validAbsolute && absoluteDiffPixels === 0 && sizeMatch && identical && !resized,
    absoluteDiffPixels: validAbsolute ? absoluteDiffPixels : null,
    sizeMatch,
    sizeDeltaPx,
    identical,
    resized,
  };
}

/**
 * Strict pixel-perfect check. When pixel metrics are supplied they must show a
 * same-size, non-resized comparison with zero absolute differing pixels and
 * `identical === true`. `--pixel-threshold` / `toleranceExceededPixels` are never
 * consulted here. Legacy callers that only set `pixelPerfect` remain compatible.
 */
function isStrictPixelMatch(vp) {
  if (vp?.pixelPerfect !== true) return false;
  if (vp?.sizeMatch === false || vp?.resized === true) return false;
  if (vp?.absoluteDiffPixels !== undefined && Number(vp.absoluteDiffPixels) !== 0) return false;
  const metrics = pixelMetricsOf(vp);
  if (metrics) return metrics.ok;
  return true;
}

/**
 * Combine per-viewport technical and fidelity results into separate verdicts and
 * an overall status. A missing baseline / wrong viewport / missing section can
 * never produce PASS, and MATCH 100% requires technical PASS plus every required
 * compare viewport to have same-size images with zero absolute differing pixels.
 */
export function computeQaVerdict({
  mode,
  viewports = [],
  globalBlockers = [],
  globalWarnings = [],
  exceptions = [],
  requiredCompareViewports = [],
}) {
  const normalizedExceptions = normalizeExceptions(exceptions);
  const evaluated = viewports.map((vp) => {
    const technicalIssues = vp.technicalIssues || [];
    let technicalStatus = vp.technicalStatus;
    if (technicalIssues.length) technicalStatus = 'FAIL';
    if (!technicalStatus) technicalStatus = technicalIssues.length ? 'FAIL' : 'PASS';

    const split = applyExceptions(vp.fidelityIssues || [], normalizedExceptions, vp.name);
    let unacceptedIssues = [...split.issues];
    let acceptedIssues = [...split.accepted];
    const pixelExceptions = normalizedExceptions.filter((ex) => ex.code === 'pixel_diff' && ex.viewport === vp.name);
    let pixelExceptionEval = null;
    if (pixelExceptions.length) {
      pixelExceptionEval = evaluatePixelExceptions(pixelExceptions, vp.pixel);
      const acceptedPixelIssues = acceptedIssues.filter((issue) => issue.code === 'pixel_diff');
      if (!pixelExceptionEval.ok) {
        if (acceptedPixelIssues.length) {
          acceptedIssues = acceptedIssues.filter((issue) => issue.code !== 'pixel_diff');
          unacceptedIssues = [
            ...unacceptedIssues,
            ...acceptedPixelIssues.map((issue) => {
              const { accepted, exception, ...rest } = issue;
              return {
                ...rest,
                exceptionRejected: pixelExceptionEval.reason,
                exceptionErrors: pixelExceptionEval.errors,
              };
            }),
          ];
        }
      } else {
        acceptedIssues = acceptedIssues.map((issue) => {
          if (issue.code !== 'pixel_diff') return issue;
          const exRegion = issue.exception?.region;
          const stat = pixelExceptionEval.stats.find((entry) => exRegion
            && entry.region.x === exRegion.x && entry.region.y === exRegion.y
            && entry.region.width === exRegion.width && entry.region.height === exRegion.height)
            || pixelExceptionEval.stats[0];
          return stat ? { ...issue, exception: { ...issue.exception, ...stat } } : issue;
        });
      }
    }
    const blockers = vp.fidelityBlockers || [];
    const pixelMetrics = pixelMetricsOf(vp);
    const strictPixelMatch = isStrictPixelMatch(vp);
    const layoutEval = layoutToleranceOf(vp);
    let layoutValid = Boolean(layoutEval.valid && layoutEval.elementBased === true && pixelMetrics);
    if (layoutValid && (!pixelMetrics.sizeMatch || pixelMetrics.resized)) {
      // Size-stretched/mismatched images are never resized or accepted through
      // the layout tolerance; they stay NOT VERIFIED unless proven a failure.
      layoutValid = false;
    }
    if (layoutValid && vp.pixel && !pixelMetrics.ok) {
      const analysis = vp.pixel.layoutAnalysis;
      const layoutOnly = vp.pixel.layoutOnly ?? analysis?.layoutOnly;
      if (layoutOnly === false) layoutValid = false;
      if (!analysis || analysis.elementBased !== true || analysis.status !== 'PASS') layoutValid = false;
    }
    let fidelityStatus;
    if (vp.role === 'responsive-only') fidelityStatus = 'RESPONSIVE_ONLY';
    else if (vp.role === 'technical-only') fidelityStatus = 'NOT_VERIFIED';
    else if (vp.role === 'unverified') fidelityStatus = 'NOT_VERIFIED';
    else if (unacceptedIssues.length) fidelityStatus = 'DIFF';
    else if (blockers.length) fidelityStatus = 'NOT_VERIFIED';
    else if (pixelMetrics && !pixelMetrics.ok) {
      // Absolute differing pixels / size mismatch stay DIFF unless the user
      // approved a strictly region-bounded pixel_diff exception (verified by
      // evaluatePixelExceptions) or element-based layout verification proves
      // every difference is a <=2px layout shift with all non-layout checks
      // intact. Missing/ambiguous measurements, stretch, overlap, edge and
      // unexplained residues stay NOT VERIFIED.
      const pixelAccepted = pixelExceptions.length > 0 && pixelExceptionEval?.ok === true;
      const sizeMismatch = !pixelMetrics.sizeMatch || pixelMetrics.resized === true;
      const analysisStatus = vp.pixel?.layoutAnalysis?.status;
      const reason = layoutEval.reason || vp.pixel?.layoutAnalysis?.reason || '';
      const confirmedLayoutFailure = analysisStatus === 'FAIL'
        || reason === 'layout_delta_exceeds_tolerance'
        || reason === 'element_content_mismatch'
        || reason === 'non_layout_difference'
        || reason === 'layout_tolerance_exceeds_cap';
      const unverifiedLayout = analysisStatus === 'NOT_VERIFIED'
        || reason === 'layout_measurement_missing'
        || reason === 'element_match_ambiguous'
        || reason === 'element_unmatched'
        || reason === 'size_mismatch'
        || reason === 'size_change_unverified'
        || reason === 'element_overlap_unverified'
        || reason === 'edge_unverified'
        || reason === 'layout_cause_unknown'
        || reason === 'layout_not_verified'
        || reason === 'unmeasured_difference'
        || reason === 'layout_unmeasured_difference';
      if (sizeMismatch) fidelityStatus = 'DIFF';
      else if (pixelAccepted) fidelityStatus = 'PASS_WITH_EXCEPTIONS';
      else if (pixelExceptions.length) fidelityStatus = 'DIFF';
      else if (layoutValid) fidelityStatus = 'WITHIN_TOLERANCE';
      else if (confirmedLayoutFailure) fidelityStatus = 'DIFF';
      else if (unverifiedLayout) fidelityStatus = 'NOT_VERIFIED';
      else fidelityStatus = 'DIFF';
    } else if (acceptedIssues.length) fidelityStatus = 'PASS_WITH_EXCEPTIONS';
    else if (strictPixelMatch) fidelityStatus = 'MATCH';
    else if (pixelMetrics) fidelityStatus = pixelMetrics.ok ? 'NOT_VERIFIED' : 'DIFF';
    else fidelityStatus = vp.fidelityStatus && !['MATCH', 'PASS_WITH_EXCEPTIONS', 'WITHIN_TOLERANCE'].includes(vp.fidelityStatus)
      ? vp.fidelityStatus
      : 'NOT_VERIFIED';
    return {
      ...vp,
      technicalStatus,
      technicalIssues,
      fidelityIssues: unacceptedIssues,
      acceptedIssues,
      fidelityBlockers: blockers,
      fidelityStatus,
      strictPixelMatch,
      layoutVerified: layoutValid,
    };
  });

  const technicalIssues = evaluated.flatMap((vp) => vp.technicalIssues.map((issue) => ({ viewport: vp.name, ...issue })));
  let technical = 'PASS';
  if (technicalIssues.length) technical = 'FAIL';
  else if (evaluated.some((vp) => vp.technicalStatus === 'NOT_VERIFIED')) technical = 'NOT_VERIFIED';

  const nonResponsive = evaluated.filter((vp) => vp.role !== 'responsive-only');
  const fidelityFailures = nonResponsive.flatMap((vp) => vp.fidelityIssues.map((issue) => ({ viewport: vp.name, ...issue })));
  const blockers = [
    ...globalBlockers,
    ...nonResponsive.flatMap((vp) => vp.fidelityBlockers.map((b) => ({ ...b, viewport: vp.name }))),
    ...nonResponsive.filter((vp) => vp.role === 'unverified' && !vp.fidelityBlockers.length)
      .map((vp) => ({ code: 'viewport_unverified', message: `Viewport "${vp.name}" could not be verified.`, viewport: vp.name })),
  ];
  const requiredNames = (Array.isArray(requiredCompareViewports) ? requiredCompareViewports : [])
    .filter((name) => typeof name === 'string' && name);
  for (const name of requiredNames) {
    const compared = nonResponsive.some((vp) => vp.role === 'compare' && vp.name === name);
    if (!compared && !blockers.some((b) => b.code === 'baseline_viewport_not_tested' && b.viewport === name)) {
      blockers.push({
        code: 'baseline_viewport_not_tested',
        viewport: name,
        message: `Required compare viewport "${name}" was not compared in this QA run; design fidelity is NOT VERIFIED.`,
      });
    }
  }
  const acceptedExceptions = evaluated.flatMap((vp) => vp.acceptedIssues.map((issue) => ({ viewport: vp.name, ...issue })));

  let fidelity;
  if (mode !== 'full') fidelity = 'NOT_VERIFIED';
  else if (fidelityFailures.length || nonResponsive.some((vp) => vp.fidelityStatus === 'DIFF')) fidelity = 'FAIL';
  else if (blockers.length || !nonResponsive.length || nonResponsive.every((vp) => vp.fidelityStatus === 'RESPONSIVE_ONLY')) fidelity = 'NOT_VERIFIED';
  else if (nonResponsive.some((vp) => vp.fidelityStatus === 'NOT_VERIFIED')) fidelity = 'NOT_VERIFIED';
  else if (nonResponsive.some((vp) => vp.fidelityStatus === 'PASS_WITH_EXCEPTIONS')) fidelity = 'PASS_WITH_EXCEPTIONS';
  else if (nonResponsive.every((vp) => vp.fidelityStatus === 'MATCH')) fidelity = 'PASS';
  else if (nonResponsive.every((vp) => vp.fidelityStatus === 'MATCH' || vp.fidelityStatus === 'WITHIN_TOLERANCE')) fidelity = 'WITHIN_TOLERANCE';
  else fidelity = 'NOT_VERIFIED';

  let status;
  if (technical === 'FAIL' || fidelity === 'FAIL') status = QA_STATUS.FAIL;
  else if (mode !== 'full' || technical === 'NOT_VERIFIED' || fidelity === 'NOT_VERIFIED') status = QA_STATUS.NOT_VERIFIED;
  else if (fidelity === 'PASS_WITH_EXCEPTIONS') status = QA_STATUS.PASS_WITH_EXCEPTIONS;
  else if (fidelity === 'WITHIN_TOLERANCE') status = QA_STATUS.PASS_WITHIN_TOLERANCE;
  else status = QA_STATUS.PASS;

  const compareViewports = nonResponsive.filter((vp) => vp.role === 'compare');
  const comparedNames = new Set(compareViewports.map((vp) => vp.name));
  const allRequiredCompared = requiredNames.length
    ? requiredNames.every((name) => comparedNames.has(name))
    : compareViewports.length > 0;
  const pixelPerfect = allRequiredCompared
    && compareViewports.length > 0
    && compareViewports.every((vp) => vp.strictPixelMatch === true);
  const match100 = status === QA_STATUS.PASS
    && technical === 'PASS'
    && fidelity === 'PASS'
    && blockers.length === 0
    && fidelityFailures.length === 0
    && acceptedExceptions.length === 0
    && pixelPerfect;
  const statusLabel = status === QA_STATUS.PASS && !match100 ? 'ĐẠT' : QA_STATUS_LABEL[status];
  const withinTolerance = status === QA_STATUS.PASS_WITHIN_TOLERANCE;
  const ok = status === QA_STATUS.PASS || status === QA_STATUS.PASS_WITH_EXCEPTIONS || status === QA_STATUS.PASS_WITHIN_TOLERANCE;
  return {
    status,
    statusLabel,
    exitCode: QA_EXIT_CODES[status],
    ok,
    verified: ok,
    match100,
    withinTolerance,
    technical,
    fidelity,
    technicalIssues,
    fidelityIssues: fidelityFailures,
    blockers,
    acceptedExceptions,
    warnings: globalWarnings,
    viewports: evaluated,
  };
}
