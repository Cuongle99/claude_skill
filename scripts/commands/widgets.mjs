import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { ensureDir, flagList, flagValue, isFlagOn, readJson, writeJson } from '../lib/util.mjs';

export function fetchWidgetSchema(config, types = [], options = {}) {
  const args = {};
  if (types.length) args.types = types.join(',');
  if (options.all) args.all = true;
  return runPhpBridge({ config, script: 'widgets.php', args }).data;
}

export function compactSchema(schemaObj) {
  const result = {};
  for (const [name, entry] of Object.entries(schemaObj || {})) {
    const controls = {};
    for (const [key, ctrl] of Object.entries(entry.controls || {})) {
      if (!ctrl || typeof ctrl !== 'object') continue;
      const item = { type: ctrl.type };
      if (ctrl.default !== undefined && ctrl.default !== '') item.default = ctrl.default;
      if (ctrl.options !== undefined) item.options = ctrl.options;
      if (ctrl.return_value !== undefined) item.return_value = ctrl.return_value;
      if (ctrl.selectors !== undefined) item.selectors = ctrl.selectors;
      controls[key] = item;
    }
    result[name] = {
      registered: entry.registered,
      editable: entry.editable,
      kind: entry.kind,
      controlKeys: entry.controlKeys || Object.keys(controls),
      controls,
    };
  }
  return result;
}

export function queryWidgetSchema(schemaData, { type, keys = [], search = null } = {}) {
  const root = schemaData?.schema || schemaData || {};
  const entry = root[type];
  if (!entry) {
    throw new Error(`Widget type "${type}" not found in schema. Available: ${Object.keys(root).join(', ')}`);
  }
  const keyFilter = new Set(keys.map((k) => String(k || '').trim()).filter(Boolean));
  const kw = search ? String(search).trim().toLowerCase() : null;
  const controls = entry.controls || {};
  const matches = {};
  for (const [key, ctrl] of Object.entries(controls)) {
    if (keyFilter.size && !keyFilter.has(key)) continue;
    if (kw && !key.toLowerCase().includes(kw) && !String(ctrl?.label || '').toLowerCase().includes(kw)) continue;
    const item = { type: ctrl?.type };
    if (ctrl?.default !== undefined && ctrl.default !== '') item.default = ctrl.default;
    if (ctrl?.options !== undefined) item.options = ctrl.options;
    if (ctrl?.return_value !== undefined) item.return_value = ctrl.return_value;
    if (ctrl?.selectors !== undefined) item.selectors = ctrl.selectors;
    matches[key] = item;
  }
  return {
    type,
    registered: entry.registered,
    editable: entry.editable,
    totalControls: (entry.controlKeys || Object.keys(controls)).length,
    matchedCount: Object.keys(matches).length,
    controls: matches,
  };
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
  if (action === 'query') {
    const schemaFile = flagValue(flags, 'schema', null);
    const type = flagValue(flags, 'type', null);
    if (!schemaFile || !type) {
      throw new Error('widgets query requires --schema <widgets-schema.json> --type <widget> [--keys a,b] [--search <kw>].');
    }
    const raw = readJson(path.resolve(process.cwd(), schemaFile));
    const result = queryWidgetSchema(raw, {
      type,
      keys: flagList(flags, 'keys'),
      search: flagValue(flags, 'search', null),
    });
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`${result.type}: ${result.matchedCount}/${result.totalControls} controls (registered=${result.registered}, editable=${result.editable})`);
      for (const [key, item] of Object.entries(result.controls)) {
        const opts = item.options && typeof item.options === 'object' ? ` options=[${Object.keys(item.options).slice(0, 12).join(',')}]` : '';
        const def = item.default !== undefined ? ` default=${JSON.stringify(item.default)}` : '';
        console.log(`  ${key} (${item.type || '?'})${def}${opts}`);
      }
    }
    return 0;
  }
  if (action !== 'schema') {
    throw new Error(`Unknown widgets action "${action}". Use: widgets schema --types <names> [--all] [--compact] [--out <file>] | widgets query --schema <file> --type <name>.`);
  }
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const types = flagList(flags, 'types');
  const all = Boolean(flags.all);
  if (!types.length && !all) {
    throw new Error('widgets schema requires --types=heading,image,section,column (comma-separated) or --all.');
  }
  const rawSchema = fetchWidgetSchema(config, types, { all });
  const compact = isFlagOn(flags, 'compact');
  const schema = compact ? { ...rawSchema, schema: compactSchema(rawSchema.schema) } : rawSchema;
  let outPath = null;
  if (flagValue(flags, 'out')) {
    outPath = path.resolve(process.cwd(), flagValue(flags, 'out'));
    ensureDir(path.dirname(outPath));
    writeJson(outPath, schema);
  }
  if (context.json) {
    console.log(JSON.stringify({ action: 'widgets.schema', outPath, compact, ...schema }, null, 2));
  } else {
    console.log(`Registered widgets: ${schema.registry.length}`);
    for (const [name, entry] of Object.entries(schema.schema)) {
      const count = entry.controlKeys?.length || 0;
      console.log(`  ${entry.registered ? 'OK' : '!!'} ${name} (${entry.kind}${entry.title ? `, ${entry.title}` : ''}): ${count} controls${entry.editable === false ? ', editable=false (license)' : ''}`);
    }
    if (outPath) console.log(`Saved: ${outPath}${compact ? ' (compact)' : ''}`);
  }
  return 0;
}
