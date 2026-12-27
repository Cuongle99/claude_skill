import fs from 'node:fs';
import path from 'node:path';
import {
  CONFIG_FILENAME,
  buildConfigTemplate,
  configSummary,
  detectAssets,
  detectBrowserBinary,
  detectDocsDir,
  detectPhpBinary,
  detectThemeName,
  findConfigPath,
  findShopRoot,
  loadConfig,
  normalizeConfig,
} from '../lib/config.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { findShopifyCli, resolveStoreDomain } from '../lib/shopify-files.mjs';
import {
  ensureDir,
  flagValue,
  isFlagOn,
  isPathInside,
  pathExists,
  readJson,
  runCommand,
  toPosix,
  writeJson,
} from '../lib/util.mjs';

function detectionReport(start, flags) {
  const shopRoot = flagValue(flags, 'root') ? path.resolve(flagValue(flags, 'root')) : findShopRoot(start);
  if (!shopRoot) {
    throw new Error(`Could not locate a PrestaShop root from ${start} (need config/config.inc.php and app/config/parameters.php).`);
  }
  const php = detectPhpBinary(flagValue(flags, 'php', null));
  if (!php) throw new Error('PHP CLI not found. Pass --php <path> or set LEO_PHP_BIN.');
  const probe = runPhpBridge({ root: shopRoot, script: 'probe_env.php', args: {} }).data;
  const runtimeTheme = probe.theme?.name || detectThemeName(shopRoot);
  const theme = flagValue(flags, 'theme', runtimeTheme);
  const docsDir = flagValue(flags, 'docs-dir', detectDocsDir(shopRoot));
  const assets = detectAssets(shopRoot, theme);
  const assetCommand = flagValue(flags, 'asset-command', null);
  if (assetCommand) {
    assets.build = { cwd: '.', shell: true, command: assetCommand };
  }
  const browser = detectBrowserBinary(flagValue(flags, 'browser', null));
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const baseUrl = flagValue(flags, 'base-url', probe.shop?.url || null);
  const media = {
    storeDomain: flagValue(flags, 'shopify-store', null),
    uploadMode: flagValue(flags, 'media-upload-mode', null),
    adminUrl: flagValue(flags, 'media-admin-url', null),
  };
  const tools = {
    php,
    node: process.execPath,
    browser,
  };
  const detection = {
    shopRoot,
    shopId: probe.shop?.id || Number(probe.config?.PS_SHOP_DEFAULT) || 1,
    theme,
    baseUrl,
    docsDir,
    tools,
    assets,
    media,
    probe,
  };
  const config = buildConfigTemplate(detection);
  if (!config.tools.browser) {
    delete config.tools.browser;
  }
  const checks = [
    { name: 'prestashop root', ok: true, detail: shopRoot },
    { name: 'PrestaShop version', ok: Boolean(probe.psVersion), detail: probe.psVersion },
    { name: 'leoelements enabled', ok: Boolean(probe.modules?.leoelementsEnabled), detail: String(probe.modules?.leoelementsEnabled) },
    { name: 'PHP CLI', ok: pathExists(php), detail: php },
    { name: 'Node >= 22', ok: nodeMajor >= 22, detail: process.versions.node },
    { name: 'browser executable', ok: Boolean(browser), detail: browser || 'not found (set tools.browser or LEO_BROWSER_BIN)' },
    { name: 'theme directory', ok: pathExists(path.join(shopRoot, 'themes', theme)), detail: `themes/${theme}` },
    { name: 'SCSS entry', ok: Boolean(assets.scssEntry), detail: assets.scssEntry || 'not found' },
    { name: 'compiled front.css', ok: Boolean(assets.outputCss), detail: assets.outputCss || 'not found' },
    { name: 'profile SCSS template', ok: Boolean(assets.profileScssEntry), detail: assets.profileScssEntry || 'not found (per-profile SCSS dir missing)' },
    { name: 'profile compiled CSS dir', ok: Boolean(assets.profileOutputCss), detail: assets.profileOutputCss || 'not found' },
    { name: 'theme _fonts.scss', ok: Boolean(assets.fontsScss), detail: assets.fontsScss || 'not found' },
    { name: 'theme _base_variables.scss', ok: Boolean(assets.baseVariablesScss), detail: assets.baseVariablesScss || 'not found' },
    { name: 'theme SCSS entry', ok: Boolean(assets.themeScssEntry), detail: assets.themeScssEntry || 'not found' },
    { name: 'theme compiled CSS', ok: Boolean(assets.themeOutputCss), detail: assets.themeOutputCss || 'not found' },
    { name: 'project docs', ok: Boolean(docsDir), detail: docsDir || 'none (generic references only)' },
    { name: 'Shopify store domain', ok: Boolean(config.media?.storeDomain), detail: config.media?.storeDomain || 'not set (pass --shopify-store <store>.myshopify.com)' },
    { name: 'Shopify CLI', ok: Boolean(findShopifyCli()), detail: findShopifyCli() || 'not found (install @shopify/cli for automated Shopify Files upload)' },
  ];
  return { detection, config, checks };
}

export function runSetup(positionals, flags, context) {
  const action = positionals[0] || 'detect';
  const start = context.startDir || process.cwd();

  if (action === 'detect') {
    const { detection, config, checks } = detectionReport(start, flags);
    const existingConfigPath = findConfigPath(start, flagValue(flags, 'config', null));
    const result = {
      action: 'setup.detect',
      shopRoot: detection.shopRoot,
      existingConfig: existingConfigPath,
      proposedConfigPath: existingConfigPath || path.join(detection.shopRoot, CONFIG_FILENAME),
      checks,
      config,
      probe: context.json ? undefined : undefined,
    };
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }
    console.log(`PrestaShop root : ${detection.shopRoot}`);
    console.log(`Shop / theme    : #${detection.shopId} / ${detection.theme}`);
    console.log(`Base URL        : ${detection.baseUrl}`);
    console.log(`Docs            : ${detection.docsDir || 'none'}`);
    console.log(`Media           : ${config.media.provider} | store=${config.media.storeDomain || '(unset)'} | mode=${config.media.uploadMode}`);
    console.log(`Config          : ${existingConfigPath || '(not created yet)'}`);
    console.log('Checks:');
    for (const check of checks) {
      console.log(`  [${check.ok ? 'OK' : '!!'}] ${check.name}: ${check.detail || ''}`);
    }
    console.log('\nProposed config (not written):');
    console.log(JSON.stringify(config, null, 2));
    return checks.some((c) => !c.ok && ['prestashop root', 'PHP CLI', 'theme directory'].includes(c.name)) ? 1 : 0;
  }

  if (action === 'init') {
    const { detection, config } = detectionReport(start, flags);
    const targetPath = flagValue(flags, 'output', null) || path.join(detection.shopRoot, CONFIG_FILENAME);
    if (pathExists(targetPath) && !isFlagOn(flags, 'force')) {
      throw new Error(`${targetPath} already exists. Re-run with --force after confirming the overwrite.`);
    }
    writeJson(targetPath, config);
    const loaded = loadConfig({ configPath: targetPath });
    const result = {
      action: 'setup.init',
      written: targetPath,
      summary: configSummary(loaded),
      note: 'Configuration contains paths, URLs and commands only. Do not add credentials or tokens.',
    };
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Wrote ${targetPath}`);
      console.log(JSON.stringify(result.summary, null, 2));
      console.log('Next: run "setup doctor" and "runtime snapshot".');
    }
    return 0;
  }

  if (action === 'doctor') {
    const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
    const issues = [];
    const warnings = [];
    const checks = [];
    const add = (name, ok, detail, level = 'error') => {
      checks.push({ name, ok, detail });
      if (!ok) (level === 'warn' ? warnings : issues).push(`${name}: ${detail}`);
    };
    const nodeMajor = Number(process.versions.node.split('.')[0]);
    add('Node >= 22', nodeMajor >= 22, process.versions.node);
    add('config schemaVersion', Number(config.schemaVersion) === 1, String(config.schemaVersion));
    add('shop root', pathExists(path.join(config.shopRootAbs, 'config', 'config.inc.php')), config.shopRootAbs);
    add('theme directory', pathExists(config.paths.themeDir), config.paths.themeDir);
    add('PHP CLI', Boolean(config.tools?.php && pathExists(config.tools.php)), config.tools?.php || 'missing');
    add('browser executable', Boolean(config.tools?.browser && pathExists(config.tools.browser)), config.tools?.browser || 'missing', 'warn');
    add('docs directory', Boolean(config.paths.docsDir && pathExists(config.paths.docsDir)), config.paths.docsDir || 'not configured', 'warn');
    add('SCSS entry', Boolean(config.paths.scssEntry && pathExists(config.paths.scssEntry)), config.paths.scssEntry || 'not configured', 'warn');
    add('compiled front.css', Boolean(config.paths.outputCss && pathExists(config.paths.outputCss)), config.paths.outputCss || 'not configured', 'warn');
    add(
      'SCSS entry inside selected theme',
      !config.paths.scssEntry || isPathInside(config.paths.themeDir, config.paths.scssEntry),
      config.paths.scssEntry
        ? `${toPosix(config.paths.scssEntry)} (theme: ${toPosix(config.paths.themeDir)})`
        : 'not configured',
    );
    add(
      'compiled CSS inside selected theme',
      !config.paths.outputCss || isPathInside(config.paths.themeDir, config.paths.outputCss),
      config.paths.outputCss
        ? `${toPosix(config.paths.outputCss)} (theme: ${toPosix(config.paths.themeDir)})`
        : 'not configured',
    );
    add(
      'profile SCSS template inside selected theme',
      !config.paths.profileScssEntry || isPathInside(config.paths.themeDir, config.paths.profileScssEntry),
      config.paths.profileScssEntry
        ? `${toPosix(config.paths.profileScssEntry)} (theme: ${toPosix(config.paths.themeDir)})`
        : 'not configured',
    );
    add(
      'profile CSS template inside selected theme',
      !config.paths.profileOutputCss || isPathInside(config.paths.themeDir, config.paths.profileOutputCss),
      config.paths.profileOutputCss
        ? `${toPosix(config.paths.profileOutputCss)} (theme: ${toPosix(config.paths.themeDir)})`
        : 'not configured',
    );
    add(
      'profile SCSS directory',
      Boolean(config.paths.profileScssEntry && pathExists(path.dirname(config.paths.profileScssEntry))),
      config.paths.profileScssEntry ? toPosix(path.dirname(config.paths.profileScssEntry)) : 'not configured',
      'warn',
    );
    for (const [label, target] of [
      ['theme _fonts.scss', config.paths.fontsScss],
      ['theme _base_variables.scss', config.paths.baseVariablesScss],
      ['theme SCSS entry', config.paths.themeScssEntry],
      ['theme compiled CSS', config.paths.themeOutputCss],
    ]) {
      if (!target) continue;
      add(`${label} inside selected theme`, isPathInside(config.paths.themeDir, target), `${toPosix(target)} (theme: ${toPosix(config.paths.themeDir)})`);
      add(label, pathExists(target), toPosix(target), 'warn');
    }
    const buildCommand = config.assets?.build?.command
      ? [config.assets.build.command, ...(config.assets.build.args || [])].join(' ')
      : null;
    add('asset build command', Boolean(buildCommand || config.assets?.build?.shell), buildCommand || 'assets.build missing', 'warn');
    add('base URL', /^https?:\/\//.test(config.baseUrl || ''), config.baseUrl || 'missing');
    const storeDomain = (() => {
      try { return resolveStoreDomain(config); } catch (error) { return error; }
    })();
    if (storeDomain instanceof Error) {
      add('Shopify store domain', false, storeDomain.message, 'warn');
    } else {
      add('Shopify store domain', Boolean(storeDomain), storeDomain || 'not configured (set media.storeDomain or pass --shopify-store)', 'warn');
    }
    const uploadMode = config.media?.uploadMode || 'auto';
    if (uploadMode === 'auto' || uploadMode === 'shopify-cli') {
      const cli = findShopifyCli();
      add('Shopify CLI', Boolean(cli), cli || 'not found (install @shopify/cli or switch media.uploadMode)', 'warn');
    }
    let probe = null;
    try {
      probe = runPhpBridge({ config, script: 'probe_env.php', args: {} }).data;
      add('PrestaShop CLI bootstrap', true, probe.psVersion);
      add('leoelements module enabled', Boolean(probe.modules?.leoelementsEnabled), String(probe.modules?.leoelementsEnabled));
      if (probe.theme?.name && config.theme !== probe.theme.name) {
        add('theme matches runtime', false, `config=${config.theme}, runtime=${probe.theme.name}`);
      } else {
        add('theme matches runtime', true, config.theme);
      }
      const runtimeBase = String(probe.shop?.url || '').replace(/\/+$/, '/');
      const configBase = String(config.baseUrl || '').replace(/\/+$/, '/');
      if (runtimeBase && runtimeBase !== configBase) {
        add('base URL matches runtime', false, `config=${configBase}, runtime=${runtimeBase}`, 'warn');
      } else {
        add('base URL matches runtime', true, configBase);
      }
    } catch (error) {
      add('PrestaShop CLI bootstrap', false, error.message.split('\n')[0]);
    }
    const result = {
      action: 'setup.doctor',
      ok: issues.length === 0,
      issues,
      warnings,
      checks,
      summary: configSummary(config),
      runtime: probe ? { psVersion: probe.psVersion, shop: probe.shop, theme: probe.theme, language: probe.language?.defaultId } : null,
    };
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Config: ${config.paths.configPath}`);
      for (const check of checks) console.log(`  [${check.ok ? 'OK' : '!!'}] ${check.name}: ${check.detail}`);
      if (warnings.length) console.log(`Warnings: ${warnings.length}`);
      if (issues.length) console.log(`Issues: ${issues.length}`);
    }
    return issues.length === 0 ? 0 : 1;
  }

  throw new Error(`Unknown setup action "${action}". Use: setup detect | init | doctor.`);
}
