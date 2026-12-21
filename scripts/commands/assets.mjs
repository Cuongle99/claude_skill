import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { ensureDir, flagValue, isFlagOn, isPathInside, pathExists, runCommand, sha256, writeJson } from '../lib/util.mjs';

function assertThemeScopedAssets(config) {
  const themeDir = config.paths.themeDir;
  const targets = [
    ['assets.scssEntry (SCSS entry)', config.paths.scssEntry],
    ['assets.outputCss (compiled CSS)', config.paths.outputCss],
  ];
  for (const [label, target] of targets) {
    if (target && !isPathInside(themeDir, target)) {
      throw new Error(
        `${label} resolves outside the selected theme directory (${themeDir}): ${target}. Shop file edits must stay inside the selected theme (contract Gate 11). Point assets.scssEntry/assets.outputCss at files inside themes/<theme>/.`,
      );
    }
  }
}

function buildSpec(config) {
  const build = config.assets?.build;
  if (!build || (!build.command && !build.args)) throw new Error('assets.build is not configured in .leo-ui-kit.json.');
  const cwd = build.cwd ? path.resolve(config.root, build.cwd) : config.root;
  if (build.shell) {
    const command = typeof build.command === 'string' ? build.command : [build.command, ...(build.args || [])].join(' ');
    return { cwd, shell: true, command, args: [], display: command };
  }
  const command = build.command;
  const args = Array.isArray(build.args) ? build.args : [];
  return { cwd, shell: false, command, args, display: [command, ...args].join(' ') };
}

export async function assetsCommand(positionals, flags, context) {
  const action = positionals[0] || 'build';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  if (action !== 'build' && action !== 'verify') throw new Error(`Unknown assets action "${action}". Use: assets build [--verify] [--selector <css-selector>].`);
  assertThemeScopedAssets(config);
  const spec = buildSpec(config);
  const outputCss = config.paths.outputCss;
  const beforeHash = outputCss && pathExists(outputCss) ? sha256(fs.readFileSync(outputCss)) : null;
  const beforeMtime = outputCss && pathExists(outputCss) ? fs.statSync(outputCss).mtimeMs : null;
  if (isFlagOn(flags, 'dry-run')) {
    const out = { action: 'assets.build', dryRun: true, cwd: spec.cwd, command: spec.display, outputCss };
    if (context.json) console.log(JSON.stringify(out, null, 2));
    else {
      console.log(`Would run in ${spec.cwd}:`);
      console.log(`  ${spec.display}`);
      console.log(`Output: ${outputCss}`);
    }
    return 0;
  }
  console.log(`Building assets: ${spec.display}`);
  const result = runCommand(spec.command, spec.args, { cwd: spec.cwd, shell: spec.shell, timeout: 300000 });
  if (result.stdout.trim()) console.log(result.stdout.trim().slice(-4000));
  if (result.stderr.trim()) console.error(result.stderr.trim().slice(-4000));
  if (result.status !== 0) {
    throw new Error(`Asset build failed with exit ${result.status}.`);
  }
  if (!outputCss || !pathExists(outputCss)) {
    throw new Error(`Asset build completed but output CSS is missing: ${outputCss || '(not configured)'}`);
  }
  const afterHash = sha256(fs.readFileSync(outputCss));
  const afterMtime = fs.statSync(outputCss).mtimeMs;
  const selector = flagValue(flags, 'selector') || flagValue(flags, 'class') || null;
  let selectorPresent = null;
  if (selector) {
    const needle = String(selector).trim().replace(/^\./, '');
    if (!needle) throw new Error('--selector/--class must not be empty.');
    const cssText = fs.readFileSync(outputCss, 'utf8');
    // A simple, forgiving check for the class token in the compiled CSS.
    selectorPresent = cssText.includes(`.${needle}`);
  }
  const report = {
    action: 'assets.build',
    command: spec.display,
    cwd: spec.cwd,
    exitCode: result.status,
    outputCss,
    beforeHash,
    afterHash,
    beforeMtime,
    afterMtime,
    outputChanged: beforeHash !== afterHash,
    outputMtimeChanged: beforeMtime !== afterMtime,
    selector: selector || null,
    selectorPresent,
    builtAt: new Date().toISOString(),
  };
  if (flagValue(flags, 'run')) {
    const wp = workspacePaths(config, flagValue(flags, 'run'));
    ensureDir(wp.run);
    writeJson(path.join(wp.run, 'asset-build.json'), report);
  }
  if (flagValue(flags, 'out')) writeJson(path.resolve(process.cwd(), flagValue(flags, 'out')), report);
  if (context.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Output: ${outputCss}`);
    console.log(`Hash: ${beforeHash || '(none)'} -> ${afterHash}${report.outputChanged ? ' (changed)' : ' (unchanged)'}`);
    if (selector) console.log(`Selector ${selector} in compiled CSS: ${selectorPresent ? 'YES' : 'NO'}`);
    if (selector && !selectorPresent) throw new Error(`Selector "${selector}" was not found in compiled CSS ${outputCss}.`);
  }
  return selector && !selectorPresent ? 1 : 0;
}
