import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assetsCommand } from '../scripts/commands/assets.mjs';

function makeShop(scssEntry, outputCss) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-assets-'));
  fs.mkdirSync(path.join(dir, 'themes', 'demo_theme', '_dev'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'themes', 'demo_theme', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'modules', 'leoelements'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'themes', 'demo_theme', '_dev', 'front.scss'), '// theme entry\n');
  fs.writeFileSync(path.join(dir, 'themes', 'demo_theme', 'assets', 'front.css'), '/* built */\n');
  fs.writeFileSync(path.join(dir, 'modules', 'leoelements', 'front.scss'), '// module file\n');
  const raw = {
    schemaVersion: 1,
    theme: 'demo_theme',
    baseUrl: 'https://shop.example.test/',
    assets: {
      scssEntry,
      outputCss,
      build: { cwd: '.', command: process.execPath, args: ['-e', ''] },
    },
  };
  const configPath = path.join(dir, '.leo-ui-kit.json');
  fs.writeFileSync(configPath, JSON.stringify(raw));
  return { dir, configPath };
}

test('assets build dry-run accepts SCSS entry and output inside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
  );
  const code = await assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true });
  assert.equal(code, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build refuses an SCSS entry outside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'modules/leoelements/front.scss',
    'themes/demo_theme/assets/front.css',
  );
  await assert.rejects(
    () => assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true }),
    /outside the selected theme directory/,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build refuses a compiled CSS path outside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme_old/assets/front.css',
  );
  await assert.rejects(
    () => assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true }),
    /outside the selected theme directory/,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});
