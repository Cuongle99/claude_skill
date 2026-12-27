import fs from 'node:fs';
import path from 'node:path';
import {
  defaultBrowserCandidates,
  defaultPhpCandidates,
  ensureDir,
  findExecutable,
  isAbsolutePath,
  pathExists,
  readJson,
  resolveMaybeRelative,
  toPosix,
  writeJson,
} from './util.mjs';

export const CONFIG_FILENAME = '.leo-ui-kit.json';
export const WORKSPACE_DIRNAME = 'leo-ui-kit';

export function findConfigPath(start = process.cwd(), explicit = null) {
  if (explicit) return path.resolve(explicit);
  if (process.env.LEO_UI_KIT_CONFIG) return path.resolve(process.env.LEO_UI_KIT_CONFIG);
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, CONFIG_FILENAME);
    if (pathExists(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function findShopRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (pathExists(path.join(dir, 'config', 'config.inc.php')) && pathExists(path.join(dir, 'app', 'config', 'parameters.php'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function normalizeConfig(raw, configPath) {
  const root = path.resolve(path.dirname(configPath), raw.projectRoot || '.');
  const shopRoot = resolveMaybeRelative(root, raw.shopRoot || '.');
  const theme = raw.theme || 'vt_aceno';
  const scssEntry = raw.assets?.scssEntry ? resolveMaybeRelative(root, raw.assets.scssEntry) : null;
  const outputCss = raw.assets?.outputCss ? resolveMaybeRelative(root, raw.assets.outputCss) : null;
  const fontsScss = raw.assets?.fontsScss ? resolveMaybeRelative(root, raw.assets.fontsScss) : null;
  const baseVariablesScss = raw.assets?.baseVariablesScss ? resolveMaybeRelative(root, raw.assets.baseVariablesScss) : null;
  const themeScssEntry = raw.assets?.themeScssEntry ? resolveMaybeRelative(root, raw.assets.themeScssEntry) : null;
  const themeOutputCss = raw.assets?.themeOutputCss ? resolveMaybeRelative(root, raw.assets.themeOutputCss) : null;
  const paths = {
    root,
    configPath,
    shopRoot,
    themeDir: resolveMaybeRelative(root, raw.themeDir || `themes/${theme}`),
    docsDir: raw.docsDir ? resolveMaybeRelative(root, raw.docsDir) : null,
    workspaceDir: resolveMaybeRelative(root, raw.workspaceDir || `tmp/${WORKSPACE_DIRNAME}`),
    mediaStagingDir: resolveMaybeRelative(root, raw.media?.stagingDir || 'tmp/homepage-images'),
    scssEntry,
    outputCss,
    fontsScss,
    baseVariablesScss,
    themeScssEntry,
    themeOutputCss,
    profileScssEntry: raw.assets?.profileScssEntry
      ? resolveMaybeRelative(root, raw.assets.profileScssEntry)
      : scssEntry
        ? path.join(path.dirname(scssEntry), 'profiles', '{profileKey}.scss')
        : null,
    profileOutputCss: raw.assets?.profileOutputCss
      ? resolveMaybeRelative(root, raw.assets.profileOutputCss)
      : outputCss
        ? path.join(path.dirname(outputCss), 'profiles', '{profileKey}.css')
        : null,
    browserProfileDir: raw.tools?.browserProfileDir
      ? resolveMaybeRelative(root, raw.tools.browserProfileDir)
      : null,
  };
  const config = {
    ...raw,
    schemaVersion: raw.schemaVersion || 1,
    root,
    shopRootAbs: shopRoot,
    paths,
    projectRoot: toPosix(path.relative(root, root) || '.'),
    theme,
  };
  config.previewUrlTemplate = raw.previewUrlTemplate || '?id_leoelements_profiles={profileId}';
  config.policies = {
    singleSectionPerTurn: true,
    defaultLanguageOnly: true,
    preserveProfile: true,
    requireControlFirst: true,
    productSource: 'c',
    productCategory: 'home',
    productTemplateKey: 'source_pl',
    forbidProductTemplateDefault: true,
    themeScopedEdits: true,
    tplOverrideInThemeOnly: true,
    mediaProvider: raw.media?.provider || 'shopify-files',
    ...(raw.policies || {}),
  };
  return config;
}

export function loadConfig(options = {}) {
  const { required = true, configPath = null, start = process.cwd() } = options;
  const resolved = findConfigPath(start, configPath);
  if (!resolved) {
    if (!required) return null;
    throw new Error(
      `No ${CONFIG_FILENAME} found from ${start} upward. Run "node ${path.join('plugins', 'leo-ui-kit', 'scripts', 'leo.mjs')} setup detect" and then "setup init" first.`,
    );
  }
  const raw = readJson(resolved);
  return normalizeConfig(raw, resolved);
}

export function workspacePaths(config, runId = null) {
  const root = config.paths.workspaceDir;
  const base = {
    root,
    runs: path.join(root, 'runs'),
    media: path.join(root, 'media'),
    state: path.join(root, 'state.json'),
    backups: path.join(root, 'backups'),
  };
  if (!runId) return base;
  const run = path.join(base.runs, runId);
  return {
    ...base,
    run,
    reference: path.join(run, 'reference'),
    spec: path.join(run, 'spec.md'),
    runtime: path.join(run, 'runtime.json'),
    blueprint: path.join(run, 'blueprint.json'),
    handoff: path.join(run, 'handoff.md'),
    qa: path.join(run, 'qa'),
    backups: path.join(run, 'backups'),
  };
}

export function ensureWorkspace(config) {
  const wp = workspacePaths(config);
  ensureDir(wp.root);
  ensureDir(wp.runs);
  ensureDir(wp.media);
  ensureDir(wp.backups);
  return wp;
}

export function createRun(config, slug, runId = null) {
  const safeSlug = (slug || 'section').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const id = runId || `${stamp}-${safeSlug}`;
  const wp = workspacePaths(config, id);
  for (const dir of [wp.run, wp.reference, wp.qa, wp.backups]) ensureDir(dir);
  const meta = {
    runId: id,
    slug: safeSlug,
    createdAt: new Date().toISOString(),
    status: 'new',
    configPath: config.paths.configPath,
    paths: {
      run: wp.run,
      reference: wp.reference,
      spec: wp.spec,
      runtime: wp.runtime,
      blueprint: wp.blueprint,
      handoff: wp.handoff,
      qa: wp.qa,
      backups: wp.backups,
    },
  };
  writeJson(path.join(wp.run, 'run.json'), meta);
  return { ...wp, meta, runId: id, slug: safeSlug };
}

export function latestRunDir(config) {
  const wp = workspacePaths(config);
  if (!pathExists(wp.runs)) return null;
  const entries = fs.readdirSync(wp.runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, mtime: fs.statSync(path.join(wp.runs, entry.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return entries.length ? path.join(wp.runs, entries[0].name) : null;
}

export function loadState(config) {
  const wp = workspacePaths(config);
  return readJson(wp.state, {
    schemaVersion: 1,
    activeSection: null,
    approvedSections: [],
    updatedAt: null,
  });
}

export function saveState(config, state) {
  const wp = workspacePaths(config);
  ensureDir(wp.root);
  const next = { ...state, updatedAt: new Date().toISOString() };
  writeJson(wp.state, next);
  return next;
}

export function detectPhpBinary(preferred = null) {
  const candidates = [preferred, process.env.LEO_PHP_BIN, ...defaultPhpCandidates()].filter(Boolean);
  return findExecutable(candidates);
}

export function detectBrowserBinary(preferred = null) {
  const candidates = [preferred, ...defaultBrowserCandidates()].filter(Boolean);
  return findExecutable(candidates);
}

export function detectThemeName(root) {
  const yml = path.join(root, 'themes');
  if (!pathExists(yml)) return null;
  const env = process.env.LEO_THEME;
  if (env) return env;
  for (const candidate of fs.readdirSync(yml, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const themeYml = path.join(yml, candidate.name, 'config', 'theme.yml');
    if (!pathExists(themeYml)) continue;
    const text = fs.readFileSync(themeYml, 'utf8');
    const match = text.match(/^name:\s*([^\s#]+)/m);
    if (match) {
      const themeName = match[1].replace(/["']/g, '');
      if (themeName === candidate.name) return themeName;
    }
  }
  return null;
}

export function detectDocsDir(root) {
  for (const candidate of ['docs/ai-theme', 'docs']) {
    const docs = path.join(root, candidate);
    if (pathExists(path.join(docs, 'README.md'))) return candidate;
  }
  return null;
}

export function detectAssets(root, theme) {
  const themeRoot = path.join(root, 'themes', theme);
  const scssDir = path.join(themeRoot, '_dev', 'css', 'modules', 'leoelements', 'views', 'css');
  const outDir = path.join(themeRoot, 'assets', 'css', 'modules', 'leoelements', 'views', 'css');
  const scssRel = path.join(scssDir, 'front.scss');
  const outRel = path.join(outDir, 'front.css');
  const profileScssRel = path.join(scssDir, 'profiles', '{profileKey}.scss');
  const profileOutRel = path.join(outDir, 'profiles', '{profileKey}.css');
  const fontsScssRel = path.join(themeRoot, '_dev', 'css', 'partials', '_fonts.scss');
  const baseVariablesScssRel = path.join(themeRoot, '_dev', 'css', '_base_variables.scss');
  const themeScssRel = path.join(themeRoot, '_dev', 'css', 'theme.scss');
  const themeOutRel = path.join(themeRoot, 'assets', 'css', 'theme.css');
  const result = {
    scssEntry: pathExists(scssRel) ? toPosix(path.relative(root, scssRel)) : null,
    outputCss: pathExists(outRel) ? toPosix(path.relative(root, outRel)) : null,
    profileScssEntry: pathExists(path.join(scssDir, 'profiles')) ? toPosix(path.relative(root, profileScssRel)) : null,
    profileOutputCss: pathExists(path.join(outDir, 'profiles')) ? toPosix(path.relative(root, profileOutRel)) : null,
    fontsScss: pathExists(fontsScssRel) ? toPosix(path.relative(root, fontsScssRel)) : null,
    baseVariablesScss: pathExists(baseVariablesScssRel) ? toPosix(path.relative(root, baseVariablesScssRel)) : null,
    themeScssEntry: pathExists(themeScssRel) ? toPosix(path.relative(root, themeScssRel)) : null,
    themeOutputCss: pathExists(themeOutRel) ? toPosix(path.relative(root, themeOutRel)) : null,
    build: null,
  };
  if (result.scssEntry) {
    const preferred = process.env.LEO_ASSET_BUILD_COMMAND;
    if (preferred) {
      result.build = {
        cwd: '.',
        shell: true,
        command: preferred,
      };
    } else {
      result.build = {
        cwd: '.',
        command: 'npx',
        args: [
          '--yes',
          'sass@1.77.8',
          '--load-path=themes/' + theme + '/_dev/css',
          result.scssEntry,
          result.outputCss || path.join('themes', theme, 'assets', 'css', 'modules', 'leoelements', 'views', 'css', 'front.css').replace(/\\/g, '/'),
        ],
        note: 'Default sass command detected for front.scss. Run "assets build --verify" before relying on it in a project where the build pipeline differs.',
      };
    }
  }
  return result;
}

export function normalizeShopifyStoreDomain(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return null;
  const adminMatch = raw.match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/i);
  if (adminMatch) return `${adminMatch[1]}.myshopify.com`;
  let cleaned = raw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!cleaned) return null;
  if (!cleaned.includes('.') && /^[a-z0-9][a-z0-9-]*$/.test(cleaned)) {
    cleaned = `${cleaned}.myshopify.com`;
  }
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(cleaned)) {
    throw new Error(`Invalid Shopify store domain "${input}". Expected "<store>.myshopify.com", a store handle, or a Shopify admin URL.`);
  }
  return cleaned;
}

export function adminUrlFromStoreDomain(storeDomain) {
  const normalized = normalizeShopifyStoreDomain(storeDomain);
  if (!normalized) return null;
  const handle = normalized.replace(/\.myshopify\.com$/i, '');
  return `https://admin.shopify.com/store/${handle}/content/files`;
}

export function buildConfigTemplate(detection) {
  const mediaInput = detection.media || {};
  const rawAdminUrl = mediaInput.adminUrl ?? process.env.LEO_MEDIA_ADMIN_URL ?? null;
  const rawStore = mediaInput.storeDomain ?? process.env.LEO_SHOPIFY_STORE ?? null;
  const storeDomain = rawStore
    ? normalizeShopifyStoreDomain(rawStore)
    : (rawAdminUrl ? (() => { try { return normalizeShopifyStoreDomain(rawAdminUrl); } catch { return null; } })() : null);
  const adminUrl = rawAdminUrl || (storeDomain ? adminUrlFromStoreDomain(storeDomain) : null);
  return {
    schemaVersion: 1,
    projectRoot: '.',
    shopRoot: '.',
    shopId: detection.shopId || 1,
    theme: detection.theme,
    baseUrl: detection.baseUrl,
    previewUrlTemplate: '?id_leoelements_profiles={profileId}',
    docsDir: detection.docsDir,
    workspaceDir: `tmp/${WORKSPACE_DIRNAME}`,
    media: {
      provider: mediaInput.provider || process.env.LEO_MEDIA_PROVIDER || 'shopify-files',
      storeDomain,
      uploadMode: mediaInput.uploadMode || process.env.LEO_MEDIA_UPLOAD_MODE || 'auto',
      duplicateResolutionMode: mediaInput.duplicateResolutionMode || 'APPEND_UUID',
      stagingDir: 'tmp/homepage-images',
      adminUrl,
    },
    tools: {
      php: detection.tools.php,
      node: detection.tools.node,
      browser: detection.tools.browser,
      browserMode: process.env.LEO_BROWSER_MODE || 'headless',
      cdpPort: Number(process.env.LEO_CDP_PORT || 9335),
      browserProfileDir: `tmp/${WORKSPACE_DIRNAME}/browser-profile`,
    },
    assets: detection.assets,
    qa: {
      viewports: {
        desktop: { width: 1920, height: 1080 },
        tablet: { width: 768, height: 1024 },
        mobile: { width: 390, height: 844 },
      },
      tolerance: {
        layoutPx: 2,
        geometryPx: 2,
        fontSizePx: 1,
        color: 'exact',
      },
    },
  };
}

export function configSummary(config) {
  return {
    configPath: config.paths.configPath,
    root: config.root,
    shopRoot: config.paths.shopRoot,
    theme: config.theme,
    baseUrl: config.baseUrl,
    docsDir: config.paths.docsDir,
    workspaceDir: config.paths.workspaceDir,
    scssEntry: config.paths.scssEntry,
    outputCss: config.paths.outputCss,
    profileScssEntry: config.paths.profileScssEntry,
    profileOutputCss: config.paths.profileOutputCss,
    fontsScss: config.paths.fontsScss,
    baseVariablesScss: config.paths.baseVariablesScss,
    themeScssEntry: config.paths.themeScssEntry,
    themeOutputCss: config.paths.themeOutputCss,
    php: config.tools?.php,
    browser: config.tools?.browser,
    browserMode: config.tools?.browserMode,
    mediaStoreDomain: config.media?.storeDomain || null,
    mediaUploadMode: config.media?.uploadMode || 'auto',
    mediaAdminUrl: config.media?.adminUrl || null,
    shopId: config.shopId,
  };
}

export function hasOwnRelativePath(value) {
  return Boolean(value) && !isAbsolutePath(value);
}
