import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { normalizeConfig, loadConfig } from '../scripts/lib/config.mjs';
import { isPathInside } from '../scripts/lib/util.mjs';
import { probeImageDimensions, sanitizeStagingName } from '../scripts/lib/media.mjs';

function pngHeader(width, height) {
  const buffer = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

test('normalizeConfig resolves project-relative paths and policies', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-config-'));
  const configFile = path.join(dir, '.leo-ui-kit.json');
  const raw = {
    schemaVersion: 1,
    theme: 'demo_theme',
    baseUrl: 'https://shop.example.test/',
    docsDir: 'docs/ai-theme',
    workspaceDir: 'tmp/work',
    tools: { php: '/usr/bin/php', browser: '/usr/bin/chromium' },
    assets: {
      scssEntry: 'themes/demo_theme/front.scss',
      outputCss: 'themes/demo_theme/front.css',
      fontsScss: 'themes/demo_theme/_dev/css/partials/_fonts.scss',
      baseVariablesScss: 'themes/demo_theme/_dev/css/_base_variables.scss',
      themeScssEntry: 'themes/demo_theme/_dev/css/theme.scss',
      themeOutputCss: 'themes/demo_theme/assets/css/theme.css',
    },
    media: { stagingDir: 'tmp/stage' },
  };
  fs.writeFileSync(configFile, JSON.stringify(raw));
  const config = normalizeConfig(raw, configFile);
  assert.equal(config.root, fs.realpathSync(dir) === dir ? dir : path.resolve(dir));
  assert.equal(config.paths.docsDir, path.join(dir, 'docs', 'ai-theme'));
  assert.equal(config.paths.workspaceDir, path.join(dir, 'tmp', 'work'));
  assert.equal(config.paths.mediaStagingDir, path.join(dir, 'tmp', 'stage'));
  assert.equal(config.paths.scssEntry, path.join(dir, 'themes', 'demo_theme', 'front.scss'));
  assert.equal(config.paths.profileScssEntry, path.join(dir, 'themes', 'demo_theme', 'profiles', '{profileKey}.scss'));
  assert.equal(config.paths.profileOutputCss, path.join(dir, 'themes', 'demo_theme', 'profiles', '{profileKey}.css'));
  assert.equal(config.paths.fontsScss, path.join(dir, 'themes', 'demo_theme', '_dev', 'css', 'partials', '_fonts.scss'));
  assert.equal(config.paths.baseVariablesScss, path.join(dir, 'themes', 'demo_theme', '_dev', 'css', '_base_variables.scss'));
  assert.equal(config.paths.themeScssEntry, path.join(dir, 'themes', 'demo_theme', '_dev', 'css', 'theme.scss'));
  assert.equal(config.paths.themeOutputCss, path.join(dir, 'themes', 'demo_theme', 'assets', 'css', 'theme.css'));
  assert.equal(config.policies.singleSectionPerTurn, true);
  assert.equal(config.policies.defaultLanguageOnly, true);
  assert.equal(config.policies.productSource, 'c');
  assert.equal(config.policies.forbidProductTemplateDefault, true);
  assert.equal(config.policies.themeScopedEdits, true);
  assert.equal(config.policies.tplOverrideInThemeOnly, true);
  const loaded = loadConfig({ configPath: configFile });
  assert.equal(loaded.theme, 'demo_theme');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('isPathInside keeps file edits inside the selected theme directory', () => {
  const themeDir = path.join('shop', 'themes', 'demo_theme');
  assert.equal(isPathInside(themeDir, path.join(themeDir, '_dev', 'front.scss')), true);
  assert.equal(isPathInside(themeDir, path.join(themeDir, 'modules', 'leoelements', 'views', 'templates', 'card.tpl')), true);
  assert.equal(isPathInside(themeDir, path.join(themeDir, '..', 'demo_theme_old', 'front.scss')), false);
  assert.equal(isPathInside(themeDir, path.join('shop', 'modules', 'leoelements', 'front.scss')), false);
  assert.equal(isPathInside(themeDir, path.join(themeDir, '..', '..', 'override', 'x.tpl')), false);
  assert.equal(isPathInside(themeDir, null), false);
  if (process.platform === 'win32') {
    assert.equal(isPathInside('C:\\Shop\\themes\\demo_theme', 'c:\\shop\\themes\\demo_theme\\_dev\\front.scss'), true);
  }
});

test('image dimension probe handles PNG headers and staging names are safe', () => {
  const dims = probeImageDimensions(pngHeader(640, 480));
  assert.deepEqual({ width: dims.width, height: dims.height, format: dims.format }, { width: 640, height: 480, format: 'png' });
  assert.equal(sanitizeStagingName('Home Hero (Desktop).WEBP'), 'home-hero-desktop.webp');
  assert.equal(probeImageDimensions(Buffer.from('not an image')).width, null);
});
