import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { fetchRuntime } from './runtime.mjs';
import { validateBlueprint } from '../lib/validate.mjs';
import { fetchWidgetSchema } from './widgets.mjs';
import { ensureScssBaseline } from '../lib/scss-audit.mjs';
import { ensureDir, flagValue, isFlagOn, pathExists, readJson, writeJson } from '../lib/util.mjs';

function collectWidgetTypes(section) {
  const types = new Set(['section', 'column']);
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.elType === 'widget' && node.widgetType) types.add(node.widgetType);
    if (Array.isArray(node.elements)) node.elements.forEach(walk);
  };
  if (Array.isArray(section)) section.forEach(walk);
  else walk(section);
  return [...types];
}

export function evaluateBlueprint(config, blueprint, options = {}) {
  const profile = Number(blueprint?.target?.profileId);
  let runtime;
  let runtimeSource;
  if (options.runtimePath) {
    runtimeSource = options.runtimePath;
    runtime = readJson(options.runtimePath);
  } else if (options.runtimeData) {
    runtimeSource = 'provided runtime snapshot';
    runtime = options.runtimeData;
  } else {
    runtimeSource = 'fresh runtime snapshot';
    runtime = fetchRuntime(config, { profile: Number.isFinite(profile) && profile > 0 ? profile : undefined });
  }
  const section = Array.isArray(blueprint.section) ? blueprint.section[0] : blueprint.section;
  const types = collectWidgetTypes(section);
  const schema = fetchWidgetSchema(config, types);
  const result = validateBlueprint(blueprint, { runtime, schema, config, allowPlaceholderLinks: Boolean(options.allowPlaceholderLinks) });
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    runtimeSource,
    ...result,
  };
}

export function validateCommand(positionals, flags, context) {
  const start = context.startDir || process.cwd();
  const blueprintPath = flagValue(flags, 'blueprint') || positionals[0];
  if (!blueprintPath) throw new Error('validate requires a blueprint JSON path: validate --blueprint <file> [--runtime <file>] [--out <file>].');
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const absoluteBlueprint = path.resolve(process.cwd(), blueprintPath);
  const blueprint = readJson(absoluteBlueprint);
  if (blueprint?.runId && pathExists(workspacePaths(config, blueprint.runId).run)) {
    try {
      ensureScssBaseline(config, blueprint.runId);
    } catch {
      // Snapshot capture is best-effort here; assets build retries before compiling.
    }
  }
  const report = {
    blueprintPath: absoluteBlueprint,
    ...evaluateBlueprint(config, blueprint, {
      runtimePath: flagValue(flags, 'runtime') ? path.resolve(process.cwd(), flagValue(flags, 'runtime')) : null,
      allowPlaceholderLinks: isFlagOn(flags, 'allow-placeholder-links'),
    }),
  };
  if (flagValue(flags, 'out')) {
    const out = path.resolve(process.cwd(), flagValue(flags, 'out'));
    ensureDir(path.dirname(out));
    writeJson(out, report);
  }
  if (context.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Blueprint: ${report.blueprintPath}`);
    console.log(`Runtime: ${report.runtimeSource}`);
    if (report.ok) {
      console.log('VALID');
    } else {
      console.log(`INVALID — ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
    }
    for (const error of report.errors) {
      console.log(`  [ERROR] ${error.code} @ ${error.path}: ${error.message}`);
    }
    for (const warning of report.warnings) {
      console.log(`  [WARN]  ${warning.code} @ ${warning.path}: ${warning.message}`);
    }
    if (report.ok) {
      console.log(JSON.stringify(report.info, null, 2));
    }
  }
  return report.ok ? 0 : 1;
}
