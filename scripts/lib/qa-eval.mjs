export const QA_STATUS = {
  PASS: 'PASS',
  PASS_WITH_EXCEPTIONS: 'PASS_WITH_EXCEPTIONS',
  FAIL: 'FAIL',
  NOT_VERIFIED: 'NOT_VERIFIED',
};

export const QA_STATUS_LABEL = {
  PASS: 'ĐẠT (MATCH 100%)',
  PASS_WITH_EXCEPTIONS: 'ĐẠT CÓ NGOẠI LỆ',
  FAIL: 'KHÔNG ĐẠT',
  NOT_VERIFIED: 'CHƯA XÁC MINH',
};

export const QA_EXIT_CODES = {
  PASS: 0,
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

export function normalizeExceptions(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : (Array.isArray(value.exceptions) ? value.exceptions : []);
  return list
    .filter((item) => item && item.code && item.reason)
    .map((item) => ({
      viewport: item.viewport === undefined || item.viewport === null ? '*' : item.viewport,
      code: String(item.code),
      property: item.property ? String(item.property) : null,
      text: item.text ? String(item.text) : null,
      reason: String(item.reason),
      approvedBy: item.approvedBy ? String(item.approvedBy) : null,
    }));
}

function exceptionMatches(ex, issue) {
  if (!FIDELITY_EXCEPTION_CODES.has(issue.code)) return false;
  if (ex.code !== '*' && ex.code !== issue.code) return false;
  if (ex.viewport && ex.viewport !== '*' && ex.viewport !== issue.viewport) return false;
  if (ex.property && ex.property !== issue.property) return false;
  if (ex.text) {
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
        exception: { reason: match.reason, approvedBy: match.approvedBy },
      });
    } else {
      unaccepted.push(issue);
    }
  }
  return { issues: unaccepted, accepted };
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
  return {
    known: true,
    ok: validAbsolute && absoluteDiffPixels === 0 && sizeMatch && identical && !resized,
    absoluteDiffPixels: validAbsolute ? absoluteDiffPixels : null,
    sizeMatch,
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
  const evaluated = viewports.map((vp) => {
    const technicalIssues = vp.technicalIssues || [];
    let technicalStatus = vp.technicalStatus;
    if (technicalIssues.length) technicalStatus = 'FAIL';
    if (!technicalStatus) technicalStatus = technicalIssues.length ? 'FAIL' : 'PASS';

    const split = applyExceptions(vp.fidelityIssues || [], exceptions, vp.name);
    const blockers = vp.fidelityBlockers || [];
    const pixelMetrics = pixelMetricsOf(vp);
    const strictPixelMatch = isStrictPixelMatch(vp);
    let fidelityStatus;
    if (vp.role === 'responsive-only') fidelityStatus = 'RESPONSIVE_ONLY';
    else if (vp.role === 'technical-only') fidelityStatus = 'NOT_VERIFIED';
    else if (vp.role === 'unverified' || blockers.length) fidelityStatus = 'NOT_VERIFIED';
    else if (split.issues.length) fidelityStatus = 'DIFF';
    else if (pixelMetrics && !pixelMetrics.ok) {
      // Absolute differing pixels / size mismatch stay DIFF unless a pixel_diff
      // issue was explicitly accepted by the user as an exception.
      const pixelAccepted = split.accepted.some((issue) => issue.code === 'pixel_diff');
      fidelityStatus = pixelAccepted ? 'PASS_WITH_EXCEPTIONS' : 'DIFF';
    } else if (split.accepted.length) fidelityStatus = 'PASS_WITH_EXCEPTIONS';
    else if (strictPixelMatch) fidelityStatus = 'MATCH';
    else if (pixelMetrics) fidelityStatus = pixelMetrics.ok ? 'NOT_VERIFIED' : 'DIFF';
    else fidelityStatus = vp.fidelityStatus && !['MATCH', 'PASS_WITH_EXCEPTIONS'].includes(vp.fidelityStatus)
      ? vp.fidelityStatus
      : 'NOT_VERIFIED';
    return {
      ...vp,
      technicalStatus,
      technicalIssues,
      fidelityIssues: split.issues,
      acceptedIssues: split.accepted,
      fidelityBlockers: blockers,
      fidelityStatus,
      strictPixelMatch,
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
  else if (fidelityFailures.length) fidelity = 'FAIL';
  else if (blockers.length || !nonResponsive.length || nonResponsive.every((vp) => vp.fidelityStatus === 'RESPONSIVE_ONLY')) fidelity = 'NOT_VERIFIED';
  else if (nonResponsive.some((vp) => vp.fidelityStatus === 'NOT_VERIFIED')) fidelity = 'NOT_VERIFIED';
  else if (nonResponsive.some((vp) => vp.fidelityStatus === 'PASS_WITH_EXCEPTIONS')) fidelity = 'PASS_WITH_EXCEPTIONS';
  else if (nonResponsive.every((vp) => vp.fidelityStatus === 'MATCH')) fidelity = 'PASS';
  else fidelity = 'NOT_VERIFIED';

  let status;
  if (technical === 'FAIL' || fidelity === 'FAIL') status = QA_STATUS.FAIL;
  else if (mode !== 'full' || technical === 'NOT_VERIFIED' || fidelity === 'NOT_VERIFIED') status = QA_STATUS.NOT_VERIFIED;
  else if (fidelity === 'PASS_WITH_EXCEPTIONS') status = QA_STATUS.PASS_WITH_EXCEPTIONS;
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
  const ok = status === QA_STATUS.PASS || status === QA_STATUS.PASS_WITH_EXCEPTIONS;
  return {
    status,
    statusLabel,
    exitCode: QA_EXIT_CODES[status],
    ok,
    verified: ok,
    match100,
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
