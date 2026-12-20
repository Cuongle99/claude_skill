import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { ensureDir, flagList, flagValue, writeJson } from '../lib/util.mjs';

export function fetchWidgetSchema(config, types = [], options = {}) {
  const args = {};
  if (types.length) args.types = types.join(',');
  if (options.all) args.all = true;
  return runPhpBridge({ config, script: 'widgets.php', args }).data;
}

export function writeWidgetSchemaFile(config, schema, type) {
  const dir = path.join(config.paths.workspaceDir, 'cache', 'widgets');
  ensureDir(dir);
  const file = path.join(dir, `${String(type).replace(/[^A-Za-z0-9_.-]/g, '_')}.json`);
  writeJson(file, schema);
  return file;
}

export function widgetsCommand(positionals, flags, context) {
  const action = positionals[0] || 'schema';
  if (action !== 'schema') {
    throw new Error(`Unknown widgets action "${action}". Use: widgets schema --types <names> [--all] [--out <file>].`);
  }
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const types = flagList(flags, 'types');
  const all = Boolean(flags.all);
  if (!types.length && !all) {
    throw new Error('widgets schema requires --types=heading,image,section,column (comma-separated) or --all.');
  }
  const schema = fetchWidgetSchema(config, types, { all });
  let outPath = null;
  if (flagValue(flags, 'out')) {
    outPath = path.resolve(process.cwd(), flagValue(flags, 'out'));
    ensureDir(path.dirname(outPath));
    writeJson(outPath, schema);
  }
  if (context.json) {
    console.log(JSON.stringify({ action: 'widgets.schema', outPath, ...schema }, null, 2));
  } else {
    console.log(`Registered widgets: ${schema.registry.length}`);
    for (const [name, entry] of Object.entries(schema.schema)) {
      const count = entry.controlKeys?.length || 0;
      console.log(`  ${entry.registered ? 'OK' : '!!'} ${name} (${entry.kind}${entry.title ? `, ${entry.title}` : ''}): ${count} controls${entry.editable === false ? ', editable=false (license)' : ''}`);
    }
    if (outPath) console.log(`Saved: ${outPath}`);
  }
  return 0;
}
