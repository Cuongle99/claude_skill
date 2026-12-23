import path from 'node:path';
import { compactTimestamp, ensureDir, flagValue, isFlagOn, readJson, writeText } from '../lib/util.mjs';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { buildQaHtml, runQa } from '../lib/qa.mjs';
import { QA_STATUS_LABEL } from '../lib/qa-eval.mjs';
import { toFileUrl } from '../lib/reference.mjs';
import { pathExists } from '../lib/util.mjs';

function reportExitCode(report) {
  const status = report?.summary?.status;
  if (status === 'PASS' || status === 'PASS_WITH_EXCEPTIONS') return 0;
  if (status === 'FAIL') return 2;
  if (status === 'NOT_VERIFIED') return 3;
  return report?.ok ? 0 : 2;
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
      exceptions = readJson(resolved);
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
      console.log(`QA ${s.status} (${QA_STATUS_LABEL[s.status] || ''}) — technical ${s.technical}, fidelity ${s.fidelity}, MATCH 100%: ${report.match100 ? 'YES' : 'NO'}`);
      console.log(`Mode: ${report.mode}; issues: ${s.issues}, blockers: ${s.blockers}, warnings: ${s.warnings}, accepted exceptions: ${s.acceptedExceptions}`);
      console.log(`URL: ${report.url}`);
      console.log(`Report: ${path.join(outDir, 'qa-report.html')}`);
      console.log(`JSON:   ${path.join(outDir, 'qa-report.json')}`);
      for (const vp of s.viewports) {
        console.log(`  ${vp.name} ${vp.width}x${vp.height} [${vp.role}]: technical ${vp.technical}, fidelity ${vp.fidelity}, ${vp.issues} issue(s), ${vp.warnings} warning(s)`);
      }
      for (const blocker of report.fidelity.blockers.slice(0, 20)) {
        console.log(`  [BLOCKER][${blocker.viewport || 'global'}] ${blocker.code}: ${blocker.message}`);
      }
      for (const issue of report.issues.slice(0, 40)) {
        console.log(`  [ERROR][${issue.viewport || '-'}] [${issue.category || ''}] ${issue.code}: ${issue.message}`);
      }
      for (const warning of report.warnings.slice(0, 20)) {
        console.log(`  [WARN][${warning.viewport || '-'}] ${warning.code}: ${warning.message}`);
      }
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
    if (context.json) console.log(JSON.stringify(report, null, 2));
    else {
      const summary = report.summary || {};
      const issues = report.issues || [];
      const warnings = report.warnings || [];
      console.log(`QA ${summary.status || (report.ok ? 'PASS' : 'FAIL')} (${summary.statusLabel || ''}) — technical ${summary.technical || 'n/a'}, fidelity ${summary.fidelity || 'n/a'}, MATCH 100%: ${report.match100 ? 'YES' : 'NO'}`);
      console.log(`  ${summary.issues ?? issues.length} issue(s), ${summary.warnings ?? warnings.length} warning(s), ${summary.blockers ?? (report.fidelity?.blockers || []).length} blocker(s)`);
      for (const issue of issues) console.log(`  [ERROR][${issue.viewport || '-'}] ${issue.code}: ${issue.message}`);
      for (const warning of warnings) console.log(`  [WARN][${warning.viewport || '-'}] ${warning.code}: ${warning.message}`);
    }
    return reportExitCode(report);
  }

  throw new Error(`Unknown qa action "${action}". Use: qa run | qa report.`);
}
