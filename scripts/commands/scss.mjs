import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { runScssAudit } from '../lib/scss-audit.mjs';
import { flagValue, relativeTo } from '../lib/util.mjs';

function regionText(region) {
  if (!region) return '';
  return `${region.x},${region.y} ${region.width}x${region.height}`;
}

export function scssCommand(positionals, flags, context) {
  const action = positionals[0] || 'audit';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  if (action !== 'audit') {
    throw new Error(`Unknown scss action "${action}". Use: scss audit --run <run-id>.`);
  }
  const runId = flagValue(flags, 'run', null);
  if (!runId) throw new Error('scss audit requires --run <run-id>.');
  const widgetsSchemaFlag = flagValue(flags, 'widgets-schema', null);
  const report = runScssAudit(config, runId, {
    widgetsSchemaPath: widgetsSchemaFlag ? path.resolve(process.cwd(), widgetsSchemaFlag) : null,
  });
  if (context.json) {
    console.log(JSON.stringify({ action: 'scss.audit', report }, null, 2));
  } else {
    const s = report.summary;
    console.log(`SCSS audit ${report.status} — run ${runId}; declarations changed: ${s.changedDeclarations} (added ${s.added}, modified ${s.modified}); pass ${s.pass}, warning ${s.warning}, fail ${s.fail}, unmapped ${s.unmapped}, errors ${s.errors}`);
    console.log(`Baseline: ${report.baseline.dir} (created ${report.baseline.createdAt || 'missing'})`);
    console.log(`Widget schema: ${report.schemaSource || 'missing'}`);
    for (const error of report.errors.slice(0, 30)) {
      console.log(`  [ERROR] ${error.code} @ ${error.path || '-'}: ${error.message}`);
    }
    for (const decl of report.declarations.slice(0, 80)) {
      const label = decl.state === 'pass' ? 'PASS' : decl.state === 'warning' ? 'WARN' : decl.state === 'unmapped' ? 'UNMAPPED' : 'FAIL';
      const media = decl.media ? ` ${decl.media}` : '';
      const gap = decl.styleGap ? ` gap=.${decl.styleGap.class}@${decl.styleGap.target}` : '';
      console.log(`  [${label}${decl.code ? `:${decl.code}` : ''}] [${decl.target}] ${decl.selector}${media} { ${decl.property}: ${decl.value} } (${decl.change})${gap}: ${decl.message}`);
    }
    for (const warning of report.warnings) {
      console.log(`  [WARN][handoff] ${warning.selector} { ${warning.property} }: ${warning.controls.map((c) => `${c.control}: ${c.reason}`).join('; ')} (gap .${warning.styleGap?.class}@${warning.styleGap?.target}) — needs user approval`);
    }
    for (const item of report.unmapped) {
      console.log(`  [UNMAPPED] [${item.target}] ${item.selector} { ${item.property} }: property is not in the mapping table — not treated as passed`);
    }
    if (report.declarations.length > 80) console.log(`  ... ${report.declarations.length - 80} more declaration(s) in the JSON report.`);
    console.log(`Report: ${path.join(workspacePaths(config, runId).run, 'scss-audit.json')} (${relativeTo(config.root, path.join(workspacePaths(config, runId).run, 'scss-audit.json'))})`);
  }
  return report.ok ? 0 : 2;
}
