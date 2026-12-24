import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, workspacePaths } from '../lib/config.mjs';
import { ensureDir, flagValue, isFlagOn, isPathInside, pathExists, readJson, runCommand, sha256, toPosix, writeJson } from '../lib/util.mjs';
import { fetchRuntime } from './runtime.mjs';
import { ensureScssBaseline } from '../lib/scss-audit.mjs';

const PROFILE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const PROFILE_SCSS_SKELETON = '@import "theme_variables";\n';

export function renderProfileTemplate(templatePath, profileKey) {
  if (!templatePath) return null;
  return path.normalize(templatePath.replace(/\{profileKey\}/g, profileKey));
}

export function profileScssTargets(config, profileKey) {
  const key = String(profileKey || '').trim();
  if (!PROFILE_KEY_RE.test(key)) {
    throw new Error(`Invalid profile key "${profileKey}". Use the runtime profile_key, e.g. profile3898883444.`);
  }
  const scssTemplate = config.paths.profileScssEntry;
  const cssTemplate = config.paths.profileOutputCss;
  if (!scssTemplate || !cssTemplate) {
    throw new Error('Profile SCSS paths are not configured. Set assets.profileScssEntry/assets.profileOutputCss in .leo-ui-kit.json (e.g. themes/<theme>/_dev/css/modules/leoelements/views/css/profiles/{profileKey}.scss).');
  }
  return {
    scssEntry: renderProfileTemplate(scssTemplate, key),
    outputCss: renderProfileTemplate(cssTemplate, key),
  };
}

function assertThemeScopedTargets(config, targets) {
  const themeDir = config.paths.themeDir;
  const entries = [
    ['SCSS entry', targets.scssEntry],
    ['compiled CSS', targets.outputCss],
  ];
  for (const [label, target] of entries) {
    if (target && !isPathInside(themeDir, target)) {
      throw new Error(
        `${label} resolves outside the selected theme directory (${themeDir}): ${target}. Shop file edits must stay inside the selected theme (contract Gate 11). Point assets.scssEntry/assets.outputCss (and assets.profileScssEntry/assets.profileOutputCss) at files inside themes/<theme>/.`,
      );
    }
  }
}

function resolveProfileById(config, profileId) {
  const id = Number(profileId);
  if (!Number.isFinite(id) || id <= 0) throw new Error(`Invalid --profile "${profileId}". Pass a numeric profile id.`);
  const runtime = fetchRuntime(config, { profile: id });
  const profile = (runtime.profiles || []).find((p) => Number(p.id) === id);
  if (!profile || !profile.profileKey) throw new Error(`Profile #${id} was not found or has no profile_key.`);
  return { profileKey: profile.profileKey, profileId: id, profileName: profile.name || null, profileSource: 'runtime-profile-id' };
}

function resolveRunProfile(config, runId) {
  const wp = workspacePaths(config, runId);
  let blueprint = null;
  try {
    blueprint = readJson(wp.blueprint);
  } catch {
    blueprint = null;
  }
  const profileId = Number(blueprint?.target?.profileId);
  if (!blueprint || !Number.isFinite(profileId) || profileId <= 0) {
    throw new Error(
      `Cannot resolve the target profile for run "${runId}" from ${wp.blueprint} (missing target.profileId). Save the blueprint first, or pass --profile-key <profileKey>, --profile <id>, or --global.`,
    );
  }
  let runtime = null;
  try {
    runtime = readJson(wp.runtime);
  } catch {
    runtime = null;
  }
  let profile = (runtime?.profiles || []).find((p) => Number(p.id) === profileId);
  let profileSource = 'run-runtime-json';
  if (!profile || !profile.profileKey) {
    const fresh = fetchRuntime(config, { profile: profileId });
    profile = (fresh.profiles || []).find((p) => Number(p.id) === profileId);
    profileSource = 'fresh-runtime';
  }
  if (!profile || !profile.profileKey) throw new Error(`Target profile #${profileId} from ${wp.blueprint} was not found in runtime.`);
  return { profileKey: profile.profileKey, profileId, profileName: profile.name || null, profileSource };
}

function applyTokens(text, pairs) {
  let out = String(text);
  for (const [from, to] of pairs) out = out.split(from).join(to);
  return out;
}

function pathSubstitutions(config, targets) {
  const pairs = [];
  const add = (from, to) => {
    if (from && to && from !== to) pairs.push([from, to]);
  };
  add(toPosix(config.paths.scssEntry), toPosix(targets.scssEntry));
  add(toPosix(config.paths.outputCss), toPosix(targets.outputCss));
  add(toPosix(path.relative(config.root, config.paths.scssEntry)), toPosix(path.relative(config.root, targets.scssEntry)));
  add(toPosix(path.relative(config.root, config.paths.outputCss)), toPosix(path.relative(config.root, targets.outputCss)));
  return pairs.sort((a, b) => b[0].length - a[0].length);
}

function buildSpec(config, targets) {
  const profileBuild = targets.profileKey ? config.assets?.profileBuild : null;
  const build = profileBuild && (profileBuild.command || profileBuild.args) ? profileBuild : config.assets?.build;
  if (!build || (!build.command && !build.args)) throw new Error('assets.build is not configured in .leo-ui-kit.json.');
  const cwd = build.cwd ? path.resolve(config.root, build.cwd) : config.root;
  const pairs = targets.profileKey || targets.isTheme ? pathSubstitutions(config, targets) : [];
  if (targets.profileKey) {
    pairs.push(['{profileKey}', targets.profileKey]);
    pairs.push(['{scss}', toPosix(path.relative(config.root, targets.scssEntry))]);
    pairs.push(['{css}', toPosix(path.relative(config.root, targets.outputCss))]);
  }
  const convert = (value) => applyTokens(value, pairs);
  if (build.shell) {
    const raw = typeof build.command === 'string' ? build.command : [build.command, ...(build.args || [])].join(' ');
    const command = convert(raw);
    return { cwd, shell: true, command, args: [], display: command, usedProfileBuild: Boolean(profileBuild && build === profileBuild) };
  }
  const command = convert(build.command);
  const args = (Array.isArray(build.args) ? build.args : []).map((arg) => convert(arg));
  return { cwd, shell: false, command, args, display: [command, ...args].join(' '), usedProfileBuild: Boolean(profileBuild && build === profileBuild) };
}

export async function assetsCommand(positionals, flags, context) {
  const action = positionals[0] || 'build';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  if (action !== 'build' && action !== 'verify') throw new Error(`Unknown assets action "${action}". Use: assets build [--verify] [--selector <css-selector>].`);

  const themeFlag = isFlagOn(flags, 'theme');
  let profileInfo = null;
  if (!isFlagOn(flags, 'global') && !themeFlag) {
    const profileKeyFlag = flagValue(flags, 'profile-key', null) || flagValue(flags, 'profileKey', null);
    const profileIdFlag = flagValue(flags, 'profile', null);
    const runFlag = flagValue(flags, 'run', null);
    if (profileKeyFlag) {
      const key = String(profileKeyFlag).trim();
      if (!PROFILE_KEY_RE.test(key)) throw new Error(`Invalid --profile-key "${key}". Use the runtime profile_key, e.g. profile3898883444.`);
      profileInfo = { profileKey: key, profileId: null, profileName: null, profileSource: 'flag' };
    } else if (profileIdFlag) {
      profileInfo = resolveProfileById(config, profileIdFlag);
    } else if (runFlag) {
      profileInfo = resolveRunProfile(config, runFlag);
    }
  }

  let targets = {
    scssEntry: config.paths.scssEntry,
    outputCss: config.paths.outputCss,
    profileKey: null,
    isTheme: false,
  };
  if (themeFlag) {
    if (!config.paths.themeScssEntry || !config.paths.themeOutputCss) {
      throw new Error('Theme SCSS paths are not configured. Set assets.themeScssEntry/assets.themeOutputCss in .leo-ui-kit.json (e.g. themes/<theme>/_dev/css/theme.scss).');
    }
    targets = {
      scssEntry: config.paths.themeScssEntry,
      outputCss: config.paths.themeOutputCss,
      profileKey: null,
      isTheme: true,
    };
  } else if (profileInfo) {
    const profileTargets = profileScssTargets(config, profileInfo.profileKey);
    targets = { scssEntry: profileTargets.scssEntry, outputCss: profileTargets.outputCss, profileKey: profileInfo.profileKey, isTheme: false };
  }
  assertThemeScopedTargets(config, targets);
  const spec = buildSpec(config, targets);
  const outputCss = targets.outputCss;
  const scssEntry = targets.scssEntry;
  const profileScoped = Boolean(targets.profileKey);
  const profileScssMissing = Boolean(scssEntry) && !pathExists(scssEntry);
  const beforeHash = outputCss && pathExists(outputCss) ? sha256(fs.readFileSync(outputCss)) : null;
  const beforeMtime = outputCss && pathExists(outputCss) ? fs.statSync(outputCss).mtimeMs : null;
  const profileFields = {
    profileScoped,
    profileKey: targets.profileKey,
    profileId: profileInfo?.profileId ?? null,
    profileName: profileInfo?.profileName ?? null,
    profileSource: profileInfo?.profileSource ?? null,
    scssEntry,
    outputCss,
  };

  if (isFlagOn(flags, 'dry-run')) {
    const out = {
      action: 'assets.build',
      dryRun: true,
      ...profileFields,
      cwd: spec.cwd,
      command: spec.display,
      usedProfileBuild: spec.usedProfileBuild,
      profileScssExists: !profileScssMissing,
      willCreateScss: profileScoped && profileScssMissing,
    };
    if (context.json) console.log(JSON.stringify(out, null, 2));
    else {
      console.log(`Would run in ${spec.cwd}:`);
      console.log(`  ${spec.display}`);
      if (profileScoped) console.log(`Profile: ${targets.profileKey}${profileInfo?.profileName ? ` (${profileInfo.profileName})` : ''}`);
      console.log(`SCSS entry: ${scssEntry || '(not configured)'}${profileScoped && profileScssMissing ? ' (will be created from theme skeleton)' : ''}`);
      console.log(`Output: ${outputCss}`);
    }
    return 0;
  }

  let createdScss = false;
  const buildRunId = flagValue(flags, 'run');
  if (buildRunId) {
    ensureScssBaseline(config, buildRunId, {
      profile: profileScoped
        ? { profileKey: targets.profileKey, scssEntry: targets.scssEntry, outputCss: targets.outputCss }
        : null,
    });
  }
  if (profileScoped && profileScssMissing) {
    ensureDir(path.dirname(scssEntry));
    fs.writeFileSync(scssEntry, PROFILE_SCSS_SKELETON, 'utf8');
    createdScss = true;
    console.log(`Created profile SCSS from theme skeleton: ${scssEntry}`);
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
    ...profileFields,
    command: spec.display,
    cwd: spec.cwd,
    usedProfileBuild: spec.usedProfileBuild,
    createdScss,
    exitCode: result.status,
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
    if (profileScoped) console.log(`Profile: ${targets.profileKey}${profileInfo?.profileName ? ` (${profileInfo.profileName})` : ''}`);
    console.log(`SCSS entry: ${scssEntry}`);
    console.log(`Output: ${outputCss}`);
    console.log(`Hash: ${beforeHash || '(none)'} -> ${afterHash}${report.outputChanged ? ' (changed)' : ' (unchanged)'}`);
    if (selector) console.log(`Selector ${selector} in compiled CSS: ${selectorPresent ? 'YES' : 'NO'}`);
    if (selector && !selectorPresent) throw new Error(`Selector "${selector}" was not found in compiled CSS ${outputCss}.`);
  }
  return selector && !selectorPresent ? 1 : 0;
}
