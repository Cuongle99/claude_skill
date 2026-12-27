import path from 'node:path';
import { compactTimestamp, ensureDir, flagValue, isFlagOn, readJson, writeText } from '../lib/util.mjs';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { buildQaHtml, runQa } from '../lib/qa.mjs';
import { normalizeExceptions, QA_STATUS_LABEL } from '../lib/qa-eval.mjs';
import { toFileUrl } from '../lib/reference.mjs';
import { pathExists } from '../lib/util.mjs';

function reportExitCode(report) {
  const status = report?.summary?.status;
  if (status === 'PASS' || status === 'PASS_WITHIN_TOLERANCE' || status === 'PASS_WITH_EXCEPTIONS') return 0;
  if (status === 'FAIL') return 2;
  if (status === 'NOT_VERIFIED') return 3;
  return report?.ok ? 0 : 2;
}

function reportStatusDisplay(report) {
  const summary = report?.summary || {};
  const status = summary.status || (report?.ok ? 'PASS' : 'FAIL');
  const match100 = report?.match100 === true && status === 'PASS';
  const withinTolerance = status === 'PASS_WITHIN_TOLERANCE' && !match100;
  let label = summary.statusLabel || report?.statusLabel || QA_STATUS_LABEL[status] || '';
  // Never print a "MATCH 100%" label when the report does not confirm match100.
  if (status === 'PASS' && !match100) label = 'ĐẠT';
  return { status, label, match100, withinTolerance };
}

function formatRegion(region) {
  if (!region || typeof region !== 'object') return '';
  const x = region.x ?? region.left ?? null;
  const y = region.y ?? region.top ?? null;
  const w = region.width ?? region.w ?? null;
  const h = region.height ?? region.h ?? null;
  if (x === null && y === null && w === null && h === null) return '';
  return `x=${x ?? '?'},y=${y ?? '?'},${w ?? '?'}x${h ?? '?'}`;
}

function itemDetailText(item) {
  if (!item || typeof item !== 'object') return '';
  const parts = [];
  const reason = item.reason || item.layoutReason || null;
  if (reason) parts.push(`reason=${reason}`);
  const element = item.element ?? item.elementId ?? item.label ?? item.text ?? null;
  if (element) parts.push(`element=${element}`);
  const region = formatRegion(item.region || item.firstUnexplained || item.firstMismatch);
  if (region) parts.push(`region=${region}`);
  return parts.length ? ` [${parts.join('; ')}]` : '';
}

function layoutSummaryText(layout) {
  if (!layout) return '';
  const elements = Array.isArray(layout.elements) ? layout.elements : [];
  const verifiedCount = elements.filter((e) => e && e.verified === true).length;
  const extras = [];
  if (layout.blockers?.length) extras.push(`blockers=${layout.blockers.length}`);
  if (layout.issues?.length) extras.push(`issues=${layout.issues.length}`);
  const firstProblem = layout.blockers?.[0] || layout.issues?.[0] || null;
  const problemText = firstProblem ? itemDetailText(firstProblem) : '';
  return `verified ${layout.verified === true ? 'yes' : 'no'}, tolerance ${layout.tolerancePx ?? 2}px (cap ${layout.capPx ?? 2}px), max delta ${layout.maxDeltaPx ?? 'n/a'}px, only layout ${layout.onlyLayout === true ? 'yes' : 'no'}, pixel layout-only ${layout.pixelLayoutOnly === true ? 'yes' : 'no'}, element-based ${layout.elementBased === true ? 'yes' : 'no'}, elements verified ${verifiedCount}/${elements.length}${extras.length ? `, ${extras.join(', ')}` : ''}${layout.reason ? `, reason ${layout.reason}` : ''}${problemText}`;
}

function pixelSummaryText(pixel) {
  if (!pixel) return '';
  const absoluteDiffPixels = pixel.absoluteDiffPixels ?? pixel.diffPixels ?? 0;
  const toleranceExceededPixels = pixel.toleranceExceededPixels ?? pixel.toleranceDiffPixels;
  const toleranceText = toleranceExceededPixels === undefined || toleranceExceededPixels === null
    ? 'n/a'
    : String(toleranceExceededPixels);
  return `absolute diff ${absoluteDiffPixels}/${pixel.totalPixels} px (RGBA threshold 0), above tolerance ${toleranceText} px (threshold ${pixel.threshold}), same size: ${pixel.sizeMatch === true ? 'yes' : 'no'}, identical: ${pixel.identical === true ? 'yes' : 'no'}`;
}

function exceptionDetailText(item) {
  if (!item || typeof item !== 'object') return '';
  const ex = item.exception || {};
  const parts = [];
  const property = item.property || ex.property;
  if (property) parts.push(`property=${property}`);
  const text = item.text || ex.text;
  if (text) parts.push(`text=${text}`);
  const region = formatRegion(ex.region || item.region);
  if (region) parts.push(`region=${region}`);
  const diffPixels = ex.diffPixels ?? item.diffPixels;
  const maxDiffPixels = ex.maxDiffPixels ?? item.maxDiffPixels;
  if (diffPixels !== undefined && diffPixels !== null) {
    parts.push(`pixels=${diffPixels}${maxDiffPixels !== undefined && maxDiffPixels !== null ? `/${maxDiffPixels}` : ''}`);
  } else if (maxDiffPixels !== undefined && maxDiffPixels !== null) {
    parts.push(`maxDiffPixels=${maxDiffPixels}`);
  }
  if (ex.outsideDiffPixels !== undefined && ex.outsideDiffPixels !== null) {
    parts.push(`outside=${ex.outsideDiffPixels}`);
  }
  if (ex.reason || item.reason) parts.push(`reason=${ex.reason || item.reason}`);
  if (ex.approvedBy || item.approvedBy) parts.push(`approvedBy=${ex.approvedBy || item.approvedBy}`);
  if (ex.userMessage || item.userMessage) parts.push(`userMessage=${ex.userMessage || item.userMessage}`);
  return parts.length ? ` [${parts.join('; ')}]` : '';
}

function printAcceptedExceptions(report) {
  for (const item of report.fidelity?.acceptedExceptions || []) {
    console.log(`  [EXCEPTION][${item.viewport || '-'}] ${item.code}${exceptionDetailText(item)}`);
  }
}

export async function qaCommand(positionals, flags, context) {
  const action = positionals[0] || 'run';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });

  if (action === 'run') {
    let outDir = flagValue(flags, 'out') ? path.resolve(process.cwd(), flagValue(flags, 'out')) : null;
    const runId = flagValue(flags, 'run') || null;
    if (!outDir) {
      if (runId) outDir = workspacePaths(config, runId).qa;
      else outDir = path.join(workspacePaths(config).runs, `${compactTimestamp()}-qa`, 'qa');
    }
    ensureDir(outDir);
    const interactions = flagValue(flags, 'interactions') ? readJson(path.resolve(process.cwd(), flagValue(flags, 'interactions'))) : [];
    let exceptions = [];
    const exceptionsPath = flagValue(flags, 'exceptions');
    if (exceptionsPath) {
      const resolved = path.resolve(process.cwd(), exceptionsPath);
      if (!pathExists(resolved)) throw new Error(`Exceptions file not found: ${resolved}`);
      try {
        exceptions = readJson(resolved);
      } catch (error) {
        throw new Error(`Invalid exceptions file "${resolved}": ${error.message}`);
      }
      try {
        normalizeExceptions(exceptions, { source: resolved });
      } catch (error) {
        throw new Error(`Invalid exceptions file "${resolved}": ${error.message}`);
      }
    }
    let url = flagValue(flags, 'url') || null;
    if (!url && flagValue(flags, 'html')) {
      const htmlFile = path.resolve(process.cwd(), flagValue(flags, 'html'));
      if (!pathExists(htmlFile)) throw new Error(`HTML file not found: ${htmlFile}`);
      url = toFileUrl(htmlFile);
    }
    const report = await runQa(config, {
      url,
      runId,
      profileId: flagValue(flags, 'profile') ? Number(flagValue(flags, 'profile')) : null,
      selector: flagValue(flags, 'selector') || null,
      sectionId: flagValue(flags, 'section-id') || null,
      referencePath: flagValue(flags, 'reference') || null,
      refSection: flagValue(flags, 'ref-section', null),
      viewports: flagValue(flags, 'viewports') || null,
      compareViewports: flagValue(flags, 'compare-viewports') || null,
      responsiveViewports: flagValue(flags, 'responsive-viewports') || null,
      pixelThreshold: flagValue(flags, 'pixel-threshold'),
      technicalOnly: isFlagOn(flags, 'technical-only'),
      allowPlaceholderLinks: isFlagOn(flags, 'allow-placeholder-links'),
      overlay: isFlagOn(flags, 'overlay'),
      exceptions,
      outDir,
      checksFile: flagValue(flags, 'checks') || null,
      interactions: Array.isArray(interactions) ? interactions : (interactions.interactions || interactions.checks || []),
      headed: isFlagOn(flags, 'headed'),
      attachPort: flagValue(flags, 'attach-port'),
      targetMatch: flagValue(flags, 'target-match'),
      persistProfile: isFlagOn(flags, 'persist-profile'),
      timeout: flagValue(flags, 'timeout') ? Number(flagValue(flags, 'timeout')) : undefined,
      waitMs: flagValue(flags, 'wait-ms') ? Number(flagValue(flags, 'wait-ms')) : undefined,
    });
    if (context.json) {
      console.log(JSON.stringify({ action: 'qa.run', report }, null, 2));
    } else {
      const s = report.summary;
      const display = reportStatusDisplay(report);
      console.log(`QA ${display.status} (${display.label}) — technical ${s.technical}, fidelity ${s.fidelity}, MATCH 100%: ${display.match100 ? 'YES' : 'NO'}, within tolerance: ${display.withinTolerance ? 'YES' : 'NO'}`);
      console.log(`Mode: ${report.mode}; issues: ${s.issues}, blockers: ${s.blockers}, warnings: ${s.warnings}, accepted exceptions: ${s.acceptedExceptions}`);
      console.log(`URL: ${report.url}`);
      console.log(`Report: ${path.join(outDir, 'qa-report.html')}`);
      console.log(`JSON:   ${path.join(outDir, 'qa-report.json')}`);
      const fidelityByViewport = new Map((report.fidelity?.viewports || []).map((v) => [v.name, v]));
      for (const vp of s.viewports) {
        console.log(`  ${vp.name} ${vp.width}x${vp.height} [${vp.role}]: technical ${vp.technical}, fidelity ${vp.fidelity}, ${vp.issues} issue(s), ${vp.warnings} warning(s)`);
        const entry = fidelityByViewport.get(vp.name);
        if (entry?.pixel) console.log(`    pixels: ${pixelSummaryText(entry.pixel)}`);
        if (entry?.layout) console.log(`    layout: ${layoutSummaryText(entry.layout)}`);
      }
      for (const blocker of report.fidelity.blockers.slice(0, 20)) {
        console.log(`  [BLOCKER][${blocker.viewport || 'global'}] ${blocker.code}: ${blocker.message}${itemDetailText(blocker)}`);
      }
      for (const issue of report.issues.slice(0, 40)) {
        console.log(`  [ERROR][${issue.viewport || '-'}] [${issue.category || ''}] ${issue.code}: ${issue.message}${itemDetailText(issue)}`);
      }
      for (const warning of report.warnings.slice(0, 20)) {
        console.log(`  [WARN][${warning.viewport || '-'}] ${warning.code}: ${warning.message}`);
      }
      printAcceptedExceptions(report);
      if (report.issues.length > 40) console.log(`  ... ${report.issues.length - 40} more issue(s) in the JSON report.`);
    }
    return reportExitCode(report);
  }

  if (action === 'report') {
    const reportPath = flagValue(flags, 'report') || positionals[1];
    if (!reportPath) throw new Error('qa report requires --report <qa-report.json>.');
    const absolute = path.resolve(process.cwd(), reportPath);
    const report = readJson(absolute);
    if (flagValue(flags, 'html')) {
      writeText(path.resolve(process.cwd(), flagValue(flags, 'html')), buildQaHtml(report, path.dirname(absolute)));
    }
    const section = String(flagValue(flags, 'section', '') || '').trim().toLowerCase();
    if (section) {
      const slices = {
        summary: { summary: report.summary, verified: report.verified, mode: report.mode, match100: report.match100, withinTolerance: report.withinTolerance },
        issues: report.issues || [],
        blockers: report.fidelity?.blockers || [],
        warnings: report.warnings || [],
        exceptions: report.fidelity?.acceptedExceptions || [],
      };
      if (!(section in slices)) {
        throw new Error(`Invalid --section "${section}". Use: summary | issues | blockers | warnings | exceptions.`);
      }
      if (context.json) console.log(JSON.stringify(slices[section], null, 2));
      else {
        const value = slices[section];
        if (Array.isArray(value)) {
          console.log(`${section}: ${value.length} item(s)`);
          for (const item of value) console.log(`  [${item.viewport || '-'}] ${item.code || ''}: ${item.message || JSON.stringify(item)}${itemDetailText(item)}`);
        } else {
          console.log(JSON.stringify(value, null, 2));
        }
      }
      return reportExitCode(report);
    }
    if (context.json) console.log(JSON.stringify(report, null, 2));
    else {
      const summary = report.summary || {};
      const issues = report.issues || [];
      const warnings = report.warnings || [];
      const display = reportStatusDisplay(report);
      console.log(`QA ${display.status} (${display.label}) — technical ${summary.technical || 'n/a'}, fidelity ${summary.fidelity || 'n/a'}, MATCH 100%: ${display.match100 ? 'YES' : 'NO'}, within tolerance: ${display.withinTolerance ? 'YES' : 'NO'}`);
      console.log(`  ${summary.issues ?? issues.length} issue(s), ${summary.warnings ?? warnings.length} warning(s), ${summary.blockers ?? (report.fidelity?.blockers || []).length} blocker(s)`);
      for (const vp of report.fidelity?.viewports || []) {
        if (vp.pixel) console.log(`  pixels[${vp.name}]: ${pixelSummaryText(vp.pixel)}`);
        if (vp.layout) console.log(`  layout[${vp.name}]: ${layoutSummaryText(vp.layout)}`);
      }
      for (const blocker of (report.fidelity?.blockers || []).slice(0, 40)) {
        console.log(`  [BLOCKER][${blocker.viewport || 'global'}] ${blocker.code}: ${blocker.message}${itemDetailText(blocker)}`);
      }
      for (const issue of issues) console.log(`  [ERROR][${issue.viewport || '-'}] ${issue.code}: ${issue.message}${itemDetailText(issue)}`);
      for (const warning of warnings) console.log(`  [WARN][${warning.viewport || '-'}] ${warning.code}: ${warning.message}${itemDetailText(warning)}`);
      printAcceptedExceptions(report);
    }
    return reportExitCode(report);
  }

  throw new Error(`Unknown qa action "${action}". Use: qa run | qa report.`);
}
