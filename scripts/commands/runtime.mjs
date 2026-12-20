import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { deepDiff } from '../lib/diff.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { ensureDir, flagValue, nowIso, readJson, sha256, writeJson } from '../lib/util.mjs';

export function runtimeFingerprint(data) {
  const { generatedAt, snapshotHash, ...stable } = data || {};
  return sha256(JSON.stringify(stable));
}

export function fetchRuntime(config, options = {}) {
  const args = {};
  if (options.profile) args.profile = Number(options.profile);
  const data = runPhpBridge({ config, script: 'runtime.php', args }).data;
  data.snapshotHash = runtimeFingerprint(data);
  data.snapshotGeneratedLocallyAt = nowIso();
  return data;
}

export function summarizeRuntime(data) {
  const lines = [];
  lines.push(`PrestaShop ${data.prestashop?.version} | shop #${data.shop?.id} ${data.shop?.name} | theme ${data.theme?.name}`);
  lines.push(`URL: ${data.prestashop?.baseUrl}`);
  lines.push(`Default language: #${data.language?.defaultId}${data.language?.isDefault === false ? ` (selected: #${data.language?.selectedId} — not default)` : ''}`);
  lines.push(`Active profiles: desktop=${data.activeProfileIds?.desktop ?? 'none'}, tablet=${data.activeProfileIds?.tablet ?? 'none'}, mobile=${data.activeProfileIds?.mobile ?? 'none'}`);
  lines.push(`Selected profile: ${data.selectedProfileId ?? 'none'}`);
  const profile = (data.profiles || []).find((p) => p.id === data.selectedProfileId);
  if (profile) {
    lines.push(`Profile "${profile.name}" (${profile.profileKey}) hooks:`);
    for (const [hook, mapping] of Object.entries(profile.hooks || {})) {
      const content = (data.contents || []).find((c) => c.id === mapping.contentId);
      const sectionInfo = content ? `${content.sectionCount} sections, ${content.contentLength} chars, ${content.jsonValid ? 'valid JSON' : 'INVALID JSON'}` : 'content missing';
      lines.push(`  - ${hook}: ${mapping.contentKey} -> content #${mapping.contentId ?? '?'} (${sectionInfo})`);
    }
  }
  const modules = Object.entries(data.modules || {}).filter(([, info]) => info.active).map(([name, info]) => `${name}@${info.version}`);
  lines.push(`Active relevant modules: ${modules.join(', ') || 'none'}`);
  const widgetTypes = data.widgets?.types || [];
  lines.push(`Widgets registered: ${widgetTypes.length}${data.widgets?.error ? ` (registry error: ${data.widgets.error})` : ''}`);
  const templates = data.productListTemplates || [];
  lines.push(`Product List templates: ${templates.length}`);
  for (const tpl of templates) {
    const usage = tpl.usage?.length ?? 0;
    lines.push(`  - ${tpl.plistKey} "${tpl.name}" | theme .tpl: ${tpl.themeTemplate?.exists ? 'yes' : 'NO'} | shopActive: ${tpl.shopActive} | used: ${usage}`);
  }
  lines.push(`Home category option: ${data.homeCategory?.optionKey} (${data.homeCategory?.name || 'unknown'})`);
  lines.push(`Menu groups: ${(data.menuGroups || []).length} | Slideshow groups: ${(data.slideshowGroups || []).length} | Blog categories: ${(data.blog?.categories || []).length}`);
  return `${lines.join('\n')}\n`;
}

export function runtimeCommand(positionals, flags, context) {
  const action = positionals[0] || 'snapshot';
  const start = context.startDir || process.cwd();

  if (action === 'snapshot') {
    const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
    const data = fetchRuntime(config, { profile: flagValue(flags, 'profile') });
    let outPath = null;
    if (flagValue(flags, 'out')) {
      outPath = path.resolve(process.cwd(), flagValue(flags, 'out'));
      ensureDir(path.dirname(outPath));
      writeJson(outPath, data);
    } else if (flagValue(flags, 'run')) {
      const wp = workspacePaths(config, flagValue(flags, 'run'));
      ensureDir(wp.run);
      outPath = wp.runtime;
      writeJson(outPath, data);
    }
    const result = {
      action: 'runtime.snapshot',
      snapshotPath: outPath,
      snapshotHash: data.snapshotHash,
      generatedAt: data.generatedAt,
      summary: summarizeRuntime(data),
      data,
    };
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.summary);
      if (outPath) console.log(`Saved: ${outPath}`);
      console.log(`Snapshot hash: ${data.snapshotHash}`);
    }
    return 0;
  }

  if (action === 'verify') {
    const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
    let snapshotPath = flagValue(flags, 'snapshot') ? path.resolve(process.cwd(), flagValue(flags, 'snapshot')) : null;
    if (!snapshotPath && flagValue(flags, 'run')) snapshotPath = workspacePaths(config, flagValue(flags, 'run')).runtime;
    if (!snapshotPath) throw new Error('runtime verify requires --snapshot <path> or --run <run-id>.');
    const saved = readJson(snapshotPath);
    const fresh = fetchRuntime(config, { profile: flagValue(flags, 'profile') ?? saved.selectedProfileId });
    const diff = deepDiff(saved, fresh, {
      ignoreKeys: ['generatedAt', 'snapshotGeneratedLocallyAt', 'snapshotHash'],
      limit: Number(flagValue(flags, 'limit', 50)),
    });
    const result = {
      action: 'runtime.verify',
      snapshotPath,
      savedHash: saved.snapshotHash || runtimeFingerprint(saved),
      freshHash: fresh.snapshotHash,
      stale: !diff.same,
      changes: diff.changes,
      savedSummary: summarizeRuntime(saved),
      freshSummary: summarizeRuntime(fresh),
    };
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Snapshot ${result.stale ? 'is STALE' : 'matches current runtime'}.`);
      console.log(`saved=${result.savedHash}\nfresh=${result.freshHash}`);
      for (const change of result.changes) {
        console.log(`  - ${change.path}: ${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`);
      }
    }
    return result.stale ? 2 : 0;
  }

  throw new Error(`Unknown runtime action "${action}". Use: runtime snapshot | verify.`);
}
