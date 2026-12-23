import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { compactTimestamp, ensureDir, flagValue, isFlagOn, readJson, runCommand, writeJson } from '../lib/util.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { evaluateBlueprint } from './validate.mjs';

function resolveBackupDir(config, flags, runId) {
  if (flagValue(flags, 'backup-dir')) return path.resolve(process.cwd(), flagValue(flags, 'backup-dir'));
  if (runId) {
    const wp = workspacePaths(config, runId);
    ensureDir(wp.backups);
    return wp.backups;
  }
  const dir = path.join(workspacePaths(config).backups, compactTimestamp());
  ensureDir(dir);
  return dir;
}

export function sectionCommand(positionals, flags, context) {
  const action = positionals[0] || 'apply';
  if (Object.prototype.hasOwnProperty.call(flags, 'no-validate')) {
    throw new Error('--no-validate is not supported: section apply always validates the blueprint before dry-run/apply. Fix the validation errors and re-run (use --allow-placeholder-links only for user-approved "#"/"#!" links).');
  }
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const apply = isFlagOn(flags, 'apply');
  const dryRun = isFlagOn(flags, 'dry-run') || !apply;
  const planFlag = flagValue(flags, 'plan') || positionals[1];

  if (action === 'apply') {
    if (!planFlag) throw new Error('section apply requires --plan <blueprint.json> [--apply].');
    const planPath = path.resolve(process.cwd(), planFlag);
    const blueprint = readJson(planPath);
    const runId = flagValue(flags, 'run') || blueprint.runId || null;
    const validation = evaluateBlueprint(config, blueprint, {
      allowPlaceholderLinks: isFlagOn(flags, 'allow-placeholder-links'),
    });
    if (!validation.ok) {
      const lines = validation.errors.map((e) => `${e.code} @ ${e.path}: ${e.message}`);
      throw new Error(`Blueprint failed validation; nothing was written.\n${lines.join('\n')}`);
    }
    const backupDir = resolveBackupDir(config, flags, runId);
    const targetShop = Number(blueprint?.target?.shopId ?? blueprint?.target?.idShop ?? config.shopId);
    const result = runPhpBridge({
      config,
      script: 'section.php',
      args: {
        action: 'apply',
        plan: planPath,
        apply: apply && !dryRun,
        'backup-dir': backupDir,
        shop: targetShop,
      },
    }).data;
    const output = {
      action: 'section.apply',
      mode: apply && !dryRun ? 'apply' : 'dry-run',
      validated: validation.ok,
      validationWarnings: validation?.warnings || [],
      result,
    };
    if (runId) {
      const wp = workspacePaths(config, runId);
      ensureDir(wp.run);
      writeJson(path.join(wp.run, result.dryRun ? 'apply-dry-run.json' : 'apply-result.json'), output);
    }
    if (flagValue(flags, 'out')) {
      const out = path.resolve(process.cwd(), flagValue(flags, 'out'));
      ensureDir(path.dirname(out));
      writeJson(out, output);
    }
    if (context.json) {
      console.log(JSON.stringify(output, null, 2));
    } else {
      const r = result;
      console.log(`${r.dryRun ? 'DRY RUN — nothing written' : 'APPLIED'}: ${r.mode} section "${r.sectionId}" in ${r.target.hook} / content #${r.target.contentId} (${r.target.contentKey}), profile "${r.target.profileName}"`);
      console.log(`Sections: ${r.beforeCount} -> ${r.afterCount}; changed indexes: ${r.changedIndexes.join(', ')}`);
      console.log(`Hash: ${r.beforeHash} -> ${r.afterHash}`);
      if (r.backupPath) console.log(`Backup: ${r.backupPath}`);
      if (r.revisionId) console.log(`Revision created: #${r.revisionId}`);
      if (r.dryRun) console.log('Run the same command with --apply to write this exact validated patch.');
      if (r.cache?.length) console.log(`Cache: ${r.cache.join('; ')}`);
    }
    return 0;
  }

  if (action === 'rollback') {
    const backupPath = flagValue(flags, 'backup') || positionals[1];
    if (!backupPath) throw new Error('section rollback requires --backup <backup.json> [--apply].');
    const absoluteBackup = path.resolve(process.cwd(), backupPath);
    const backupData = readJson(absoluteBackup);
    const runId = flagValue(flags, 'run') || null;
    const backupDir = resolveBackupDir(config, flags, runId);
    const result = runPhpBridge({
      config,
      script: 'section.php',
      args: {
        action: 'rollback',
        backup: absoluteBackup,
        apply: apply && !dryRun,
        'backup-dir': backupDir,
        shop: backupData.idShop || config.shopId,
      },
    }).data;
    const output = { action: 'section.rollback', mode: apply && !dryRun ? 'apply' : 'dry-run', result };
    if (context.json) {
      console.log(JSON.stringify(output, null, 2));
    } else {
      const r = result;
      console.log(`${r.dryRun ? 'DRY RUN — nothing written' : 'ROLLED BACK'}: content #${r.idPost} lang #${r.idLang} (${r.beforeCount} -> ${r.afterCount} sections)`);
      console.log(`Current hash: ${r.currentHash}; backup hash: ${r.backupHash}`);
      if (r.backupPath && !r.dryRun) console.log(`Safety backup of pre-rollback state: ${r.backupPath}`);
      if (r.dryRun) console.log('Run the same command with --apply to restore this backup.');
    }
    return 0;
  }

  throw new Error(`Unknown section action "${action}". Use: section apply | rollback.`);
}
