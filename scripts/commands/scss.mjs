import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { runScssAudit } from '../lib/scss-audit.mjs';
import { flagValue, isFlagOn, relativeTo } from '../lib/util.mjs';

export function scssCommand(positionals, flags, context) {
  const action = positionals[0] || 'audit';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  if (action !== 'audit') {
    throw new Error(`Unknown scss action "${action}". Use: scss audit --run <run-id> [--verbose] [--full].`);
  }
  const runId = flagValue(flags, 'run', null);
  if (!runId) throw new Error('scss audit requires --run <run-id>.');
  const widgetsSchemaFlag = flagValue(flags, 'widgets-schema', null);
  const report = runScssAudit(config, runId, {
    widgetsSchemaPath: widgetsSchemaFlag ? path.resolve(process.cwd(), widgetsSchemaFlag) : null,
  });
  const reportAbs = path.join(workspacePaths(config, runId).run, 'scss-audit.json');
  const full = isFlagOn(flags, 'full');
  const verbose = isFlagOn(flags, 'verbose');
  const fails = report.declarations.filter((d) => d.state === 'fail');
  if (context.json) {
    const payload = full
      ? { action: 'scss.audit', report }
      : {
        action: 'scss.audit',
        report: {
          ok: report.ok,
          status: report.status,
          runId: report.runId,
          summary: report.summary,
          errors: report.errors,
          unmapped: report.unmapped,
          warnings: report.warnings,
          fails,
          reportPath: relativeTo(config.root, reportAbs),
        },
      };
    console.log(JSON.stringify(payload, null, 2));
  } else {
    const s = report.summary;
    console.log(`SCSS audit ${report.status} — run ${runId}; changed: ${s.changedDeclarations} (added ${s.added}, modified ${s.modified}); pass ${s.pass}, warning ${s.warning}, fail ${s.fail}, unmapped ${s.unmapped}, errors ${s.errors}`);
    console.log(`Baseline: ${report.baseline.dir} | Schema: ${report.schemaSource || 'missing'}`);
    for (const error of report.errors.slice(0, 30)) {
      console.log(`  [ERROR] ${error.code} @ ${error.path || '-'}: ${error.message}`);
    }
    const shown = verbose ? report.declarations : report.declarations.filter((d) => d.state !== 'pass');
    for (const decl of shown.slice(0, 60)) {
      const label = decl.state === 'pass' ? 'PASS' : decl.state === 'warning' ? 'WARN' : decl.state === 'unmapped' ? 'UNMAPPED' : 'FAIL';
      const media = decl.media ? ` ${decl.media}` : '';
      const gap = decl.styleGap ? ` gap=.${decl.styleGap.class}@${decl.styleGap.target}` : '';
      const msg = decl.message ? `: ${decl.message}` : '';
      console.log(`  [${label}${decl.code ? `:${decl.code}` : ''}] [${decl.target}] ${decl.selector}${media} { ${decl.property}: ${decl.value} }${gap}${msg}`);
    }
    if (shown.length > 60) console.log(`  ... ${shown.length - 60} more non-pass declaration(s) in JSON.`);
    if (!verbose && s.pass > 0 && shown.length === 0) console.log(`  (${s.pass} passed declaration(s) hidden; pass --verbose to list them.)`);
    console.log(`Report: ${reportAbs} (${relativeTo(config.root, reportAbs)})`);
  }
  return report.ok ? 0 : 2;
}
